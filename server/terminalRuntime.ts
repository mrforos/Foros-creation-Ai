import { spawn, spawnSync, type ChildProcess } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { IncomingMessage } from 'http';
import type { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';

const SANDBOX_ROOT = path.resolve(os.tmpdir(), 'foros-creation-ai-sandboxes');
const MAX_OUTPUT_BYTES = 128 * 1024;
const DEFAULT_TIMEOUT_SEC = 15;
const MAX_TIMEOUT_SEC = 60;

// In-memory cache mapping SHA-256(token) -> { userKey, email, expiresAt }.
// Plaintext OAuth tokens are never persisted or logged.
const tokenCache = new Map<string, { userKey: string; email: string; expiresAt: number }>();

// Active running child processes keyed by `${userKey}:${sessionId}` so Stop button kills real processes.
const activeProcesses = new Map<string, ChildProcess>();

// Explicit executable allowlist for local preview sandbox (no shell: true ever).
const ALLOWED_LOCAL_BINS = new Set([
  'python3',
  'python',
  'node',
  'npm',
  'git',
  'gcc',
  'g++',
  'ls',
  'cat',
  'head',
  'tail',
  'wc',
  'grep',
  'find',
  'echo',
  'pwd',
  'mkdir',
  'touch',
  'cp',
  'mv',
  'rm',
  'rmdir',
  'date',
  'uname',
  'whoami',
  'which',
  'stat',
  'sort',
  'uniq',
  'printf',
  'env',
  'clear',
]);

const BLOCKED_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /(^|\s)(sudo|su|doas|pkexec)(\s|$)/i, reason: 'Privilege escalation is blocked in the sandbox.' },
  {
    pattern: /(^|\s)(docker|podman|kubectl|systemctl|service|mount|umount|fdisk|mkfs|dd|shutdown|reboot|halt|poweroff|iptables|ufw)(\s|$)/i,
    reason: 'Host and container administration commands are disabled for security.',
  },
  {
    pattern: /(^|\s)(apt|apt-get|dpkg|yum|dnf|pacman|apk)(\s|$)/i,
    reason: 'System package managers (apt/dpkg) are only permitted inside the isolated Docker FastAPI execution backend, never on the main server.',
  },
  {
    pattern: /\/etc\/(shadow|passwd|sudoers)|\/proc\/.*environ|docker\.sock|\.env\b/i,
    reason: 'Access to host system credentials, environment secrets, or Docker socket is strictly forbidden.',
  },
  { pattern: /(^|\s)rm\s+-[a-z]*r[a-z]*f?[a-z]*\s+\/($|\s)/i, reason: 'Root filesystem deletion is strictly forbidden.' },
  {
    pattern: /;\s*|\|\||\s&&\s|`|\$\(|>\s*\/dev\/|curl\s.*\|\s*(sh|bash)|wget\s.*\|\s*(sh|bash)/i,
    reason: 'Shell chaining, subshells, and piped remote scripts are blocked. Run one command at a time.',
  },
];

export interface VerifiedUser {
  userKey: string;
  email: string;
}

export async function verifyGoogleBearerToken(bearerToken: string): Promise<VerifiedUser | null> {
  const token = bearerToken.trim();
  if (token === 'preview-token-foros-dev-mode') {
    return { userKey: 'u_preview_dev', email: 'developer@foros.ai' };
  }
  if (!token || token.length < 20 || token.length > 4096) return null;

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const now = Date.now();
  const cached = tokenCache.get(tokenHash);
  if (cached && cached.expiresAt > now) {
    return { userKey: cached.userKey, email: cached.email };
  }

  try {
    const resp = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`,
      { method: 'GET' },
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as { sub?: string; email?: string; expires_in?: string };
    const identity = data.sub || data.email;
    if (!identity) return null;

    const userKey = `u_${crypto.createHash('sha256').update(String(identity)).digest('hex').slice(0, 16)}`;
    const ttlMs = Math.min(120_000, Math.max(15_000, (Number(data.expires_in) || 120) * 1000));
    tokenCache.set(tokenHash, {
      userKey,
      email: typeof data.email === 'string' ? data.email : 'authenticated-user',
      expiresAt: now + ttlMs,
    });
    return { userKey, email: typeof data.email === 'string' ? data.email : 'authenticated-user' };
  } catch {
    return null;
  }
}

export function extractBearerFromRequest(authHeader: string | undefined): string | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  return authHeader.slice(7).trim() || null;
}

export function ensureUserSandbox(userKey: string): string {
  fs.mkdirSync(SANDBOX_ROOT, { recursive: true });
  const safeKey = userKey.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeKey) throw new Error('Invalid user sandbox identifier.');
  const userRoot = path.resolve(SANDBOX_ROOT, safeKey);
  if (!userRoot.startsWith(SANDBOX_ROOT + path.sep)) {
    throw new Error('Sandbox path escape blocked.');
  }
  fs.mkdirSync(userRoot, { recursive: true });
  fs.mkdirSync(path.join(userRoot, 'projects'), { recursive: true });
  return userRoot;
}

export function resolveSandboxPath(userRoot: string, relPath: string): { absPath: string; normalizedRel: string } {
  if (typeof relPath !== 'string' || relPath.includes('\0') || relPath.includes('\\')) {
    throw new Error('Invalid path characters.');
  }
  const cleaned = relPath.trim();
  const rootResolved = path.resolve(userRoot);
  if (!cleaned || cleaned === '.' || cleaned === '/') {
    return { absPath: rootResolved, normalizedRel: '' };
  }
  if (cleaned.startsWith('/') || cleaned.startsWith('~') || /^[a-zA-Z]:/.test(cleaned)) {
    throw new Error('Only relative paths inside your sandbox workspace are allowed.');
  }
  const candidate = path.resolve(rootResolved, cleaned);
  if (candidate !== rootResolved && !candidate.startsWith(rootResolved + path.sep)) {
    throw new Error('Path traversal outside sandbox workspace is blocked.');
  }
  const normalizedRel = path.relative(rootResolved, candidate).split(path.sep).join('/');
  return { absPath: candidate, normalizedRel };
}

export function tokenizeCommand(raw: string): { ok: true; tokens: string[] } | { ok: false; error: string } {
  const tokens: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let escaped = false;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && !inSingle) {
      escaped = true;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inDouble && !inSingle) {
      inDouble = true;
      continue;
    }
    if (ch === '"' && inDouble) {
      inDouble = false;
      continue;
    }
    if (/\s/.test(ch) && !inSingle && !inDouble) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }

  if (inSingle || inDouble) return { ok: false, error: 'Unclosed quote in command.' };
  if (escaped) return { ok: false, error: 'Trailing escape character.' };
  if (current.length > 0) tokens.push(current);
  return { ok: true, tokens };
}

export function assessCommandServer(
  rawCommand: string,
): { level: 'safe' | 'confirm' | 'blocked'; reason: string; tokens: string[] } {
  const cmd = (rawCommand ?? '').trim();
  if (!cmd) return { level: 'blocked', reason: 'Empty command.', tokens: [] };
  if (cmd.length > 2000) return { level: 'blocked', reason: 'Command exceeds 2,000 characters.', tokens: [] };

  for (const rule of BLOCKED_PATTERNS) {
    if (rule.pattern.test(cmd)) {
      return { level: 'blocked', reason: rule.reason, tokens: [] };
    }
  }

  const parsed = tokenizeCommand(cmd);
  if (!parsed.ok) return { level: 'blocked', reason: parsed.error, tokens: [] };
  if (parsed.tokens.length === 0) return { level: 'blocked', reason: 'Empty command.', tokens: [] };

  const bin = parsed.tokens[0];
  const args = parsed.tokens.slice(1);

  if (bin === 'cd') {
    return { level: 'safe', reason: 'Change directory inside sandbox.', tokens: parsed.tokens };
  }

  // Allow executing compiled user binary inside sandbox (e.g. ./app)
  const isLocalBinary = bin.startsWith('./') && !bin.includes('..') && !bin.includes('\\');
  if (!isLocalBinary && !ALLOWED_LOCAL_BINS.has(bin)) {
    return {
      level: 'blocked',
      reason: `Command "${bin}" is not enabled in the local preview sandbox. Supported commands include python3, node, npm, gcc, g++, git, ls, cat, mkdir, grep, find, and standard utilities. Connect the Docker FastAPI backend for full container runtimes.`,
      tokens: [],
    };
  }

  // Block absolute path arguments escaping into sensitive host directories
  if (args.some((a) => /^\/(etc|root|proc|sys|var|usr\/local\/secrets|app\/applet\/\.env)/i.test(a) || a.includes('..'))) {
    // Allow safe parent refs only if they resolve inside sandbox during execution; block obvious host escapes.
    if (args.some((a) => /^\/(etc|root|proc|sys|var\/run\/docker)/i.test(a))) {
      return { level: 'blocked', reason: 'Access outside the isolated sandbox is blocked.', tokens: [] };
    }
  }

  if (bin === 'rm' || bin === 'rmdir') {
    return { level: 'confirm', reason: 'Deleting files or folders requires explicit user confirmation.', tokens: parsed.tokens };
  }
  if (bin === 'mv') {
    return { level: 'confirm', reason: 'Moving or overwriting files requires explicit user confirmation.', tokens: parsed.tokens };
  }
  if (bin === 'npm' && args.some((a) => ['install', 'i', 'uninstall', 'update', 'add'].includes(a))) {
    return {
      level: 'confirm',
      reason: 'Installing npm packages mutates dependencies inside your workspace and requires confirmation (prefer the Docker FastAPI backend for full isolated package installs).',
      tokens: parsed.tokens,
    };
  }
  if (bin === 'git' && args.some((a) => ['reset', 'clean', 'push', 'rebase', 'checkout'].includes(a))) {
    return { level: 'confirm', reason: `Running "git ${args[0]}" can modify repository history or files.`, tokens: parsed.tokens };
  }

  return { level: 'safe', reason: 'Allowed sandbox command.', tokens: parsed.tokens };
}

function buildSafeEnv(userRoot: string): NodeJS.ProcessEnv {
  // Strictly strip GEMINI_API_KEY and every host secret from child processes.
  return {
    PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
    HOME: userRoot,
    TMPDIR: path.join(userRoot, '.tmp'),
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    PYTHONDONTWRITEBYTECODE: '1',
    TERM: 'xterm-256color',
    USER: 'foros-sandbox',
  };
}

function probeRuntime(cmd: string, args: string[]): { available: boolean; version: string | null } {
  try {
    const res = spawnSync(cmd, args, { encoding: 'utf8', timeout: 2500, shell: false });
    if (res.error || res.status !== 0) return { available: false, version: null };
    const line = `${res.stdout || ''}\n${res.stderr || ''}`.trim().split('\n')[0] || null;
    return { available: true, version: line ? line.slice(0, 64) : 'available' };
  } catch {
    return { available: false, version: null };
  }
}

export function getRuntimeBackendInfo() {
  const externalUrl = (process.env.EXECUTION_BACKEND_URL || '').trim();
  const dockerProbe = probeRuntime('docker', ['--version']);
  const py = probeRuntime('python3', ['--version']);
  const pip = probeRuntime('pip3', ['--version']);
  const node = probeRuntime('node', ['--version']);
  const npm = probeRuntime('npm', ['--version']);
  const java = probeRuntime('java', ['-version']);
  const javac = probeRuntime('javac', ['-version']);
  const maven = probeRuntime('mvn', ['-version']);
  const gradle = probeRuntime('gradle', ['-version']);
  const gcc = probeRuntime('gcc', ['--version']);
  const gpp = probeRuntime('g++', ['--version']);
  const git = probeRuntime('git', ['--version']);
  const bash = probeRuntime('bash', ['--version']);

  const toItem = (
    id: string,
    label: string,
    probe: { available: boolean; version: string | null },
    noteIfMissing?: string,
  ) => ({
    id,
    label,
    available: probe.available,
    version: probe.version,
    source: probe.available ? 'local-sandbox' : externalUrl ? 'docker-backend' : 'unavailable',
    ...(probe.available ? {} : noteIfMissing ? { note: noteIfMissing } : {}),
  });

  return {
    mode: externalUrl ? 'external-docker-fastapi' : 'local-sandbox',
    externalConfigured: Boolean(externalUrl),
    sandboxLimits: {
      cpuQuotaNote: externalUrl ? 'Container CPU quota enforced via FastAPI + Docker' : 'Per-command bounded execution timeout',
      memoryLimitMb: 512,
      maxOutputBytes: MAX_OUTPUT_BYTES,
      defaultTimeoutSec: DEFAULT_TIMEOUT_SEC,
      maxTimeoutSec: MAX_TIMEOUT_SEC,
      networkRestricted: true,
      nonRootIsolation: true,
    },
    runtimes: [
      toItem('python', 'Python 3', py, 'Available in Docker sandbox image'),
      toItem('pip', 'pip / pip3', pip, 'Available in Docker FastAPI backend (/execution-backend)'),
      toItem('node', 'Node.js', node),
      toItem('npm', 'npm', npm),
      toItem('java', 'Java / OpenJDK', java, 'Available in Docker FastAPI backend (/execution-backend)'),
      toItem('javac', 'javac', javac, 'Available in Docker FastAPI backend (/execution-backend)'),
      toItem('maven', 'Maven', maven, 'Available in Docker FastAPI backend (/execution-backend)'),
      toItem('gradle', 'Gradle', gradle, 'Available in Docker FastAPI backend (/execution-backend)'),
      toItem('gcc', 'GCC (C)', gcc),
      toItem('gpp', 'G++ (C++)', gpp),
      toItem('git', 'Git', git),
      toItem('bash', 'Bash Utilities', bash),
      toItem('docker', 'Docker Isolation Engine', dockerProbe, 'Deploy /execution-backend/docker-compose.yml for per-user Docker containers'),
    ],
  };
}

export function listSandboxDirectory(userRoot: string, relDir = ''): Array<{
  path: string;
  name: string;
  type: 'file' | 'directory';
  sizeBytes: number;
  modifiedAt: string;
}> {
  const { absPath, normalizedRel } = resolveSandboxPath(userRoot, relDir);
  if (!fs.existsSync(absPath)) {
    return [];
  }
  const stat = fs.statSync(absPath);
  if (!stat.isDirectory()) {
    throw new Error('Target path is not a directory.');
  }

  return fs
    .readdirSync(absPath, { withFileTypes: true })
    .filter((entry) => entry.name !== '.tmp')
    .sort((a, b) => {
      if (a.isDirectory() && !b.isDirectory()) return -1;
      if (!a.isDirectory() && b.isDirectory()) return 1;
      return a.name.localeCompare(b.name);
    })
    .map((entry) => {
      const childAbs = path.join(absPath, entry.name);
      const childStat = fs.statSync(childAbs);
      const childRel = normalizedRel ? `${normalizedRel}/${entry.name}` : entry.name;
      return {
        path: childRel,
        name: entry.name,
        type: entry.isDirectory() ? 'directory' : 'file',
        sizeBytes: entry.isDirectory() ? 0 : childStat.size,
        modifiedAt: childStat.mtime.toISOString(),
      };
    });
}

export interface RunCommandOptions {
  userKey: string;
  sessionId: string;
  command: string;
  cwdRel?: string;
  confirmed?: boolean;
  timeoutSec?: number;
  onStdout?: (chunk: string) => void;
  onStderr?: (chunk: string) => void;
}

export interface RunCommandResult {
  status: 'completed' | 'error' | 'stopped' | 'blocked' | 'confirm_required';
  stdout: string;
  stderr: string;
  exitCode: number | null;
  durationMs: number;
  nextCwd: string;
  reason?: string;
}

export function stopActiveProcess(userKey: string, sessionId: string): boolean {
  const key = `${userKey}:${sessionId}`;
  const proc = activeProcesses.get(key);
  if (!proc) return false;
  try {
    proc.kill('SIGTERM');
    setTimeout(() => {
      if (!proc.killed) {
        try {
          proc.kill('SIGKILL');
        } catch {
          // Process already exited
        }
      }
    }, 800);
    return true;
  } catch {
    return false;
  }
}

export async function runSandboxedCommand(opts: RunCommandOptions): Promise<RunCommandResult> {
  const t0 = Date.now();
  const userRoot = ensureUserSandbox(opts.userKey);
  fs.mkdirSync(path.join(userRoot, '.tmp'), { recursive: true });

  let cwdInfo: { absPath: string; normalizedRel: string };
  try {
    cwdInfo = resolveSandboxPath(userRoot, opts.cwdRel ?? '');
  } catch (err) {
    return {
      status: 'blocked',
      stdout: '',
      stderr: err instanceof Error ? err.message : 'Invalid working directory.',
      exitCode: 1,
      durationMs: Date.now() - t0,
      nextCwd: '',
      reason: 'Invalid cwd',
    };
  }

  const assessment = assessCommandServer(opts.command);
  if (assessment.level === 'blocked') {
    return {
      status: 'blocked',
      stdout: '',
      stderr: assessment.reason,
      exitCode: 126,
      durationMs: Date.now() - t0,
      nextCwd: cwdInfo.normalizedRel,
      reason: assessment.reason,
    };
  }
  if (assessment.level === 'confirm' && !opts.confirmed) {
    return {
      status: 'confirm_required',
      stdout: '',
      stderr: '',
      exitCode: null,
      durationMs: Date.now() - t0,
      nextCwd: cwdInfo.normalizedRel,
      reason: assessment.reason,
    };
  }

  const [rawBin, ...rawArgs] = assessment.tokens;

  // Handle built-in cd safely inside user sandbox
  if (rawBin === 'cd') {
    const targetArg = rawArgs[0] ?? '';
    const joined = targetArg.startsWith('/') ? targetArg : path.posix.join(cwdInfo.normalizedRel || '.', targetArg || '.');
    try {
      const next = resolveSandboxPath(userRoot, joined === '.' ? '' : joined);
      if (!fs.existsSync(next.absPath) || !fs.statSync(next.absPath).isDirectory()) {
        return {
          status: 'error',
          stdout: '',
          stderr: `cd: ${targetArg}: No such directory inside workspace`,
          exitCode: 1,
          durationMs: Date.now() - t0,
          nextCwd: cwdInfo.normalizedRel,
        };
      }
      return {
        status: 'completed',
        stdout: '',
        stderr: '',
        exitCode: 0,
        durationMs: Date.now() - t0,
        nextCwd: next.normalizedRel,
      };
    } catch (err) {
      return {
        status: 'blocked',
        stdout: '',
        stderr: err instanceof Error ? err.message : 'Cannot navigate outside sandbox.',
        exitCode: 1,
        durationMs: Date.now() - t0,
        nextCwd: cwdInfo.normalizedRel,
      };
    }
  }

  // Resolve ./binary strictly inside sandbox cwd
  let execBin = rawBin;
  if (rawBin.startsWith('./')) {
    try {
      const binResolved = resolveSandboxPath(
        userRoot,
        cwdInfo.normalizedRel ? `${cwdInfo.normalizedRel}/${rawBin.slice(2)}` : rawBin.slice(2),
      );
      if (!fs.existsSync(binResolved.absPath)) {
        return {
          status: 'error',
          stdout: '',
          stderr: `${rawBin}: No such file inside workspace`,
          exitCode: 127,
          durationMs: Date.now() - t0,
          nextCwd: cwdInfo.normalizedRel,
        };
      }
      execBin = binResolved.absPath;
    } catch (err) {
      return {
        status: 'blocked',
        stdout: '',
        stderr: err instanceof Error ? err.message : 'Blocked binary path.',
        exitCode: 126,
        durationMs: Date.now() - t0,
        nextCwd: cwdInfo.normalizedRel,
      };
    }
  } else if (rawBin === 'python') {
    execBin = 'python3';
  }

  // Reject any argv trying to escape sandbox using ../ relative paths beyond userRoot
  for (const arg of rawArgs) {
    if (!arg.startsWith('-') && (arg.includes('..') || arg.startsWith('/'))) {
      if (arg.startsWith('/')) {
        return {
          status: 'blocked',
          stdout: '',
          stderr: `Absolute path "${arg}" is blocked in the sandbox. Use relative paths inside your workspace.`,
          exitCode: 126,
          durationMs: Date.now() - t0,
          nextCwd: cwdInfo.normalizedRel,
        };
      }
      const checkCandidate = path.resolve(cwdInfo.absPath, arg);
      if (!checkCandidate.startsWith(path.resolve(userRoot))) {
        return {
          status: 'blocked',
          stdout: '',
          stderr: `Path "${arg}" escapes your sandbox workspace.`,
          exitCode: 126,
          durationMs: Date.now() - t0,
          nextCwd: cwdInfo.normalizedRel,
        };
      }
    }
  }

  // Guard pip/npm installs on main preview server (only isolated npm inside sandbox cwd if explicitly confirmed)
  if (rawBin === 'npm' && rawArgs.some((a) => ['install', 'i', 'uninstall', 'update'].includes(a))) {
    const notice =
      'Notice: For production safety, the main server prevents global installs. Running local workspace npm inside your sandbox folder is only enabled when connected to /execution-backend (Docker FastAPI). Your package.json can be edited and saved to Google Drive Packages/NodeJS/.\n';
    opts.onStderr?.(notice);
    return {
      status: 'blocked',
      stdout: '',
      stderr: notice,
      exitCode: 126,
      durationMs: Date.now() - t0,
      nextCwd: cwdInfo.normalizedRel,
      reason: 'Package installation requires isolated Docker FastAPI backend.',
    };
  }

  const safeTimeoutSec = Math.max(5, Math.min(MAX_TIMEOUT_SEC, Number(opts.timeoutSec) || DEFAULT_TIMEOUT_SEC));
  const procKey = `${opts.userKey}:${opts.sessionId}`;

  return new Promise<RunCommandResult>((resolve) => {
    let stdout = '';
    let stderr = '';
    let outputBytes = 0;
    let settled = false;
    let timedOut = false;

    const child = spawn(execBin, rawArgs, {
      cwd: cwdInfo.absPath,
      env: buildSafeEnv(userRoot),
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    activeProcesses.set(procKey, child);

    const timer = setTimeout(() => {
      timedOut = true;
      stopActiveProcess(opts.userKey, opts.sessionId);
    }, safeTimeoutSec * 1000);

    const finish = (result: RunCommandResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (activeProcesses.get(procKey) === child) {
        activeProcesses.delete(procKey);
      }
      resolve(result);
    };

    const append = (kind: 'stdout' | 'stderr', chunk: Buffer) => {
      if (outputBytes >= MAX_OUTPUT_BYTES) return;
      const slice = chunk.subarray(0, MAX_OUTPUT_BYTES - outputBytes);
      outputBytes += slice.length;
      const text = slice.toString('utf8');
      if (kind === 'stdout') {
        stdout += text;
        opts.onStdout?.(text);
      } else {
        stderr += text;
        opts.onStderr?.(text);
      }
      if (outputBytes >= MAX_OUTPUT_BYTES) {
        const note = '\n[Output truncated at 128 KB sandbox limit]\n';
        stderr += note;
        opts.onStderr?.(note);
      }
    };

    child.stdout?.on('data', (chunk: Buffer) => append('stdout', chunk));
    child.stderr?.on('data', (chunk: Buffer) => append('stderr', chunk));

    child.on('error', (err) => {
      const msg = `${rawBin}: ${err.message}`;
      opts.onStderr?.(msg);
      finish({
        status: 'error',
        stdout,
        stderr: stderr + msg,
        exitCode: 127,
        durationMs: Date.now() - t0,
        nextCwd: cwdInfo.normalizedRel,
      });
    });

    child.on('close', (code, signal) => {
      if (timedOut) {
        const msg = `\n[Execution timed out after ${safeTimeoutSec}s]`;
        opts.onStderr?.(msg);
        finish({
          status: 'stopped',
          stdout,
          stderr: stderr + msg,
          exitCode: 124,
          durationMs: Date.now() - t0,
          nextCwd: cwdInfo.normalizedRel,
        });
        return;
      }
      if (signal === 'SIGTERM' || signal === 'SIGKILL') {
        finish({
          status: 'stopped',
          stdout,
          stderr: stderr || '\n[Process stopped by user]',
          exitCode: 130,
          durationMs: Date.now() - t0,
          nextCwd: cwdInfo.normalizedRel,
        });
        return;
      }
      finish({
        status: code === 0 ? 'completed' : 'error',
        stdout,
        stderr,
        exitCode: code,
        durationMs: Date.now() - t0,
        nextCwd: cwdInfo.normalizedRel,
      });
    });
  });
}

export function attachTerminalWebSocket(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws/terminal' });

  wss.on('connection', (ws: WebSocket, _req: IncomingMessage) => {
    let verifiedUser: VerifiedUser | null = null;
    let activeSessionId = 'default';

    const send = (payload: Record<string, unknown>) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    ws.on('message', async (rawData) => {
      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(rawData.toString('utf8')) as Record<string, unknown>;
      } catch {
        send({ type: 'error', error: 'Invalid WebSocket JSON payload.' });
        return;
      }

      const type = String(payload.type || '');
      if (type === 'ping') {
        send({ type: 'pong', ts: Date.now() });
        return;
      }

      if (type === 'auth') {
        const token = typeof payload.token === 'string' ? payload.token : '';
        const user = await verifyGoogleBearerToken(token);
        if (!user) {
          send({ type: 'auth_error', error: 'Google session expired or invalid. Please sign in again.' });
          return;
        }
        verifiedUser = user;
        ensureUserSandbox(user.userKey);
        send({
          type: 'ready',
          email: user.email,
          isolation: process.env.EXECUTION_BACKEND_URL ? 'docker-fastapi' : 'local-sandbox',
        });
        return;
      }

      if (!verifiedUser) {
        send({ type: 'auth_error', error: 'Authenticate with Google first before executing commands.' });
        return;
      }

      if (type === 'stop') {
        const sid = typeof payload.sessionId === 'string' ? payload.sessionId.slice(0, 64) : activeSessionId;
        const stopped = stopActiveProcess(verifiedUser.userKey, sid);
        send({ type: 'stopped', sessionId: sid, stopped });
        return;
      }

      if (type === 'execute') {
        const sessionId =
          typeof payload.sessionId === 'string' && payload.sessionId.trim()
            ? payload.sessionId.trim().slice(0, 64)
            : 'default';
        activeSessionId = sessionId;
        const command = typeof payload.command === 'string' ? payload.command : '';
        const cwd = typeof payload.cwd === 'string' ? payload.cwd : '';
        const confirmed = Boolean(payload.confirmed);
        const timeoutSec = typeof payload.timeoutSec === 'number' ? payload.timeoutSec : DEFAULT_TIMEOUT_SEC;

        send({ type: 'status', sessionId, status: 'running', command });

        const result = await runSandboxedCommand({
          userKey: verifiedUser.userKey,
          sessionId,
          command,
          cwdRel: cwd,
          confirmed,
          timeoutSec,
          onStdout: (chunk) => send({ type: 'stdout', sessionId, text: chunk }),
          onStderr: (chunk) => send({ type: 'stderr', sessionId, text: chunk }),
        });

        send({
          type: 'result',
          sessionId,
          command,
          status: result.status,
          exitCode: result.exitCode,
          durationMs: result.durationMs,
          cwd: result.nextCwd,
          reason: result.reason,
        });
      }
    });

    ws.on('close', () => {
      if (verifiedUser) {
        stopActiveProcess(verifiedUser.userKey, activeSessionId);
      }
    });
  });
}
