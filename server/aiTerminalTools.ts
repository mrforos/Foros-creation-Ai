import fs from 'fs';
import path from 'path';
import {
  assessCommandServer,
  ensureUserSandbox,
  getRuntimeBackendInfo,
  listSandboxDirectory,
  resolveSandboxPath,
  runSandboxedCommand,
  stopActiveProcess,
} from './terminalRuntime.ts';

export const AI_TERMINAL_TOOL_DECLARATIONS = [
  {
    type: 'function' as const,
    name: 'terminal_execute',
    description: 'Execute a single Linux command inside the user isolated sandbox workspace.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Single command without chaining (e.g., "ls -la", "python3 main.py").' },
        cwd: { type: 'string', description: 'Optional relative working directory inside the user sandbox.' },
      },
      required: ['command'],
    },
  },
  {
    type: 'function' as const,
    name: 'create_file',
    description: 'Create a new file with UTF-8 content inside the user sandbox.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative file path inside sandbox (e.g., "projects/demo/main.py").' },
        content: { type: 'string', description: 'Full file contents.' },
      },
      required: ['path', 'content'],
    },
  },
  {
    type: 'function' as const,
    name: 'read_file',
    description: 'Read a UTF-8 file inside the user sandbox.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative file path.' },
      },
      required: ['path'],
    },
  },
  {
    type: 'function' as const,
    name: 'edit_file',
    description: 'Replace or update an existing file inside the user sandbox.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative file path.' },
        content: { type: 'string', description: 'Updated full content.' },
      },
      required: ['path', 'content'],
    },
  },
  {
    type: 'function' as const,
    name: 'delete_file',
    description: 'Delete a file or directory inside the user sandbox (always requires user confirmation).',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path to delete.' },
      },
      required: ['path'],
    },
  },
  {
    type: 'function' as const,
    name: 'create_directory',
    description: 'Create a directory inside the user sandbox.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative directory path.' },
      },
      required: ['path'],
    },
  },
  {
    type: 'function' as const,
    name: 'list_directory',
    description: 'List files and directories inside the user sandbox.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Optional relative directory path (empty for sandbox root).' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'install_package',
    description: 'Request installing a package in the isolated runtime (always requires user confirmation).',
    parameters: {
      type: 'object',
      properties: {
        ecosystem: { type: 'string', enum: ['python', 'node', 'java', 'apt'] },
        packageName: { type: 'string', description: 'Package name (e.g., requests, express).' },
      },
      required: ['ecosystem', 'packageName'],
    },
  },
  {
    type: 'function' as const,
    name: 'run_python',
    description: 'Execute a Python 3 script file inside the user sandbox.',
    parameters: {
      type: 'object',
      properties: {
        scriptPath: { type: 'string', description: 'Relative path to .py file.' },
        args: { type: 'array', items: { type: 'string' }, description: 'Optional CLI arguments.' },
      },
      required: ['scriptPath'],
    },
  },
  {
    type: 'function' as const,
    name: 'run_javascript',
    description: 'Execute a Node.js JavaScript file inside the user sandbox.',
    parameters: {
      type: 'object',
      properties: {
        scriptPath: { type: 'string', description: 'Relative path to .js file.' },
        args: { type: 'array', items: { type: 'string' }, description: 'Optional CLI arguments.' },
      },
      required: ['scriptPath'],
    },
  },
  {
    type: 'function' as const,
    name: 'run_java',
    description: 'Compile and execute a Java source file (requires OpenJDK in Docker FastAPI backend).',
    parameters: {
      type: 'object',
      properties: {
        scriptPath: { type: 'string', description: 'Relative path to .java file.' },
      },
      required: ['scriptPath'],
    },
  },
  {
    type: 'function' as const,
    name: 'git_operation',
    description: 'Run a Git subcommand inside the user sandbox.',
    parameters: {
      type: 'object',
      properties: {
        args: { type: 'array', items: { type: 'string' }, description: 'Git args, e.g. ["status"] or ["init"].' },
        cwd: { type: 'string', description: 'Optional relative repository path.' },
      },
      required: ['args'],
    },
  },
  {
    type: 'function' as const,
    name: 'upload_to_drive',
    description: 'Save a sandbox file into the user Foros-Creation-AI Google Drive workspace.',
    parameters: {
      type: 'object',
      properties: {
        sandboxPath: { type: 'string', description: 'Relative path of the file in sandbox.' },
        targetFolder: {
          type: 'string',
          enum: ['projects', 'sourceCode', 'applications', 'packagesPython', 'packagesNode', 'packagesJava', 'outputs', 'backups', 'configuration'],
        },
      },
      required: ['sandboxPath', 'targetFolder'],
    },
  },
  {
    type: 'function' as const,
    name: 'download_from_drive',
    description: 'Request pulling a file from Google Drive into the user sandbox workspace.',
    parameters: {
      type: 'object',
      properties: {
        fileName: { type: 'string', description: 'File name in Google Drive.' },
        destinationPath: { type: 'string', description: 'Relative path in sandbox.' },
      },
      required: ['fileName', 'destinationPath'],
    },
  },
  {
    type: 'function' as const,
    name: 'create_project',
    description: 'Create a structured starter project folder with files inside the user sandbox.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Short project slug name.' },
        runtime: { type: 'string', enum: ['python', 'node', 'java', 'cpp'] },
      },
      required: ['name', 'runtime'],
    },
  },
  {
    type: 'function' as const,
    name: 'backup_workspace',
    description: 'Trigger a backup snapshot of the current workspace into Google Drive Backups/.',
    parameters: {
      type: 'object',
      properties: {
        note: { type: 'string', description: 'Short backup label or description.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'terminal_status',
    description: 'Check current sandbox terminal status, working directory, and available execution mode.',
    parameters: {
      type: 'object',
      properties: {
        sessionId: { type: 'string', description: 'Optional terminal session identifier.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'terminal_stop',
    description: 'Stop any actively running command in the current terminal session.',
    parameters: {
      type: 'object',
      properties: {
        sessionId: { type: 'string', description: 'Optional terminal session identifier.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'restore_workspace',
    description: 'Queue restoring a saved workspace backup snapshot from Google Drive Backups/.',
    parameters: {
      type: 'object',
      properties: {
        backupName: { type: 'string', description: 'Backup filename or snapshot label to restore.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'check_runtime',
    description: 'Inspect available language runtimes and versions (Python, Node.js, Java, GCC, Git, etc.).',
    parameters: {
      type: 'object',
      properties: {
        runtime: { type: 'string', description: 'Optional runtime filter such as python, node, java, or git.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'check_backend_health',
    description: 'Check live backend health, sandbox mode, AI configuration, and deployment status.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
];

export interface ExecutedToolLog {
  toolName: string;
  args: Record<string, unknown>;
  status: 'ok' | 'error' | 'blocked' | 'pending_confirm' | 'client_drive_action';
  output: string;
}

export interface PendingConfirmationItem {
  toolName: string;
  args: Record<string, unknown>;
  reason: string;
  riskLevel: 'confirm' | 'blocked';
  commandPreview?: string;
}

export interface DriveActionRequest {
  toolName: 'upload_to_drive' | 'download_from_drive' | 'backup_workspace' | 'restore_workspace';
  args: Record<string, unknown>;
  sandboxContent?: string;
  fileName?: string;
}

export async function executeServerToolCall(
  userKey: string,
  sessionId: string,
  cwdRel: string,
  name: string,
  rawArgs: Record<string, unknown>,
): Promise<{
  log: ExecutedToolLog;
  pending?: PendingConfirmationItem;
  driveAction?: DriveActionRequest;
  resultForModel: Record<string, unknown>;
}> {
  const userRoot = ensureUserSandbox(userKey);

  try {
    if (name === 'list_directory') {
      const target = typeof rawArgs.path === 'string' ? rawArgs.path : cwdRel;
      const items = listSandboxDirectory(userRoot, target);
      return {
        log: { toolName: name, args: rawArgs, status: 'ok', output: `Listed ${items.length} item(s).` },
        resultForModel: { ok: true, path: target || '/', items },
      };
    }

    if (name === 'create_directory') {
      const target = String(rawArgs.path || '');
      const resolved = resolveSandboxPath(userRoot, target);
      fs.mkdirSync(resolved.absPath, { recursive: true });
      return {
        log: { toolName: name, args: rawArgs, status: 'ok', output: `Created directory ${resolved.normalizedRel}` },
        resultForModel: { ok: true, created: resolved.normalizedRel },
      };
    }

    if (name === 'create_file' || name === 'edit_file') {
      const target = String(rawArgs.path || '');
      const content = String(rawArgs.content ?? '');
      if (content.length > 500_000) {
        throw new Error('File content exceeds 500 KB limit.');
      }
      const resolved = resolveSandboxPath(userRoot, target);
      fs.mkdirSync(path.dirname(resolved.absPath), { recursive: true });
      fs.writeFileSync(resolved.absPath, content, 'utf8');
      return {
        log: { toolName: name, args: { path: target }, status: 'ok', output: `Wrote ${content.length} chars to ${resolved.normalizedRel}` },
        resultForModel: { ok: true, path: resolved.normalizedRel, bytes: Buffer.byteLength(content, 'utf8') },
      };
    }

    if (name === 'read_file') {
      const target = String(rawArgs.path || '');
      const resolved = resolveSandboxPath(userRoot, target);
      if (!fs.existsSync(resolved.absPath) || fs.statSync(resolved.absPath).isDirectory()) {
        throw new Error(`File not found: ${target}`);
      }
      const content = fs.readFileSync(resolved.absPath, 'utf8').slice(0, 64_000);
      return {
        log: { toolName: name, args: rawArgs, status: 'ok', output: `Read ${content.length} chars from ${resolved.normalizedRel}` },
        resultForModel: { ok: true, path: resolved.normalizedRel, content },
      };
    }

    if (name === 'delete_file') {
      const target = String(rawArgs.path || '');
      resolveSandboxPath(userRoot, target); // Validate before prompting
      return {
        log: { toolName: name, args: rawArgs, status: 'pending_confirm', output: `Awaiting confirmation to delete ${target}` },
        pending: {
          toolName: name,
          args: rawArgs,
          reason: `Deleting "${target}" permanently removes it from your sandbox workspace.`,
          riskLevel: 'confirm',
          commandPreview: `rm -rf ${target}`,
        },
        resultForModel: { ok: false, status: 'awaiting_user_confirmation', reason: 'Destructive action paused for user approval.' },
      };
    }

    if (name === 'install_package') {
      const ecosystem = String(rawArgs.ecosystem || 'python');
      const pkg = String(rawArgs.packageName || '').trim();
      const cmdPreview =
        ecosystem === 'python'
          ? `pip3 install ${pkg}`
          : ecosystem === 'node'
            ? `npm install ${pkg}`
            : ecosystem === 'apt'
              ? `apt-get install -y ${pkg}`
              : `java package ${pkg}`;
      return {
        log: { toolName: name, args: rawArgs, status: 'pending_confirm', output: `Awaiting confirmation for ${cmdPreview}` },
        pending: {
          toolName: name,
          args: rawArgs,
          reason:
            ecosystem === 'apt'
              ? 'OS packages (apt) can only be installed inside the isolated Docker FastAPI execution backend, never on the main server.'
              : `Installing "${pkg}" (${ecosystem}) requires your approval and isolated container support.`,
          riskLevel: ecosystem === 'apt' ? 'blocked' : 'confirm',
          commandPreview: cmdPreview,
        },
        resultForModel: {
          ok: false,
          status: ecosystem === 'apt' ? 'blocked_on_main_server' : 'awaiting_user_confirmation',
          note: 'Packages are never installed directly on the main server. Store package specs in Google Drive Packages/ and run installs inside the Docker FastAPI backend.',
        },
      };
    }

    if (name === 'create_project') {
      const rawName = String(rawArgs.name || 'foros-app')
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'foros-app';
      const runtime = String(rawArgs.runtime || 'python');
      const projRel = `projects/${rawName}`;
      const resolved = resolveSandboxPath(userRoot, projRel);
      fs.mkdirSync(resolved.absPath, { recursive: true });
      const entry =
        runtime === 'node'
          ? { file: 'index.js', code: `console.log("Hello from ${rawName} (Node.js)!");\n` }
          : runtime === 'java'
            ? { file: 'Main.java', code: `public class Main {\n  public static void main(String[] args) {\n    System.out.println("Hello from ${rawName} (Java)!");\n  }\n}\n` }
            : runtime === 'cpp'
              ? { file: 'main.cpp', code: `#include <iostream>\nint main(){ std::cout << "Hello from ${rawName} (C++)!" << std::endl; return 0; }\n` }
              : { file: 'main.py', code: `print("Hello from ${rawName} (Python)!")\n` };
      fs.writeFileSync(path.join(resolved.absPath, entry.file), entry.code, 'utf8');
      return {
        log: { toolName: name, args: rawArgs, status: 'ok', output: `Created project ${projRel}/${entry.file}` },
        resultForModel: { ok: true, projectDir: projRel, entryFile: `${projRel}/${entry.file}`, runtime },
      };
    }

    if (name === 'terminal_execute' || name === 'run_python' || name === 'run_javascript' || name === 'git_operation') {
      let command = '';
      if (name === 'terminal_execute') {
        command = String(rawArgs.command || '');
      } else if (name === 'run_python') {
        const script = String(rawArgs.scriptPath || '');
        const extra = Array.isArray(rawArgs.args) ? rawArgs.args.map((a) => JSON.stringify(String(a))).join(' ') : '';
        command = `python3 ${script}${extra ? ' ' + extra : ''}`;
      } else if (name === 'run_javascript') {
        const script = String(rawArgs.scriptPath || '');
        const extra = Array.isArray(rawArgs.args) ? rawArgs.args.map((a) => JSON.stringify(String(a))).join(' ') : '';
        command = `node ${script}${extra ? ' ' + extra : ''}`;
      } else {
        const gitArgs = Array.isArray(rawArgs.args) ? rawArgs.args.map(String).join(' ') : 'status';
        command = `git ${gitArgs}`;
      }

      const assessment = assessCommandServer(command);
      if (assessment.level === 'blocked') {
        return {
          log: { toolName: name, args: rawArgs, status: 'blocked', output: assessment.reason },
          pending: { toolName: name, args: rawArgs, reason: assessment.reason, riskLevel: 'blocked', commandPreview: command },
          resultForModel: { ok: false, blocked: true, reason: assessment.reason },
        };
      }
      if (assessment.level === 'confirm') {
        return {
          log: { toolName: name, args: rawArgs, status: 'pending_confirm', output: `Awaiting confirmation: ${command}` },
          pending: { toolName: name, args: rawArgs, reason: assessment.reason, riskLevel: 'confirm', commandPreview: command },
          resultForModel: { ok: false, status: 'awaiting_user_confirmation', command, reason: assessment.reason },
        };
      }

      const runRes = await runSandboxedCommand({
        userKey,
        sessionId,
        command,
        cwdRel: typeof rawArgs.cwd === 'string' ? rawArgs.cwd : cwdRel,
        confirmed: false,
      });
      const out = `${runRes.stdout}${runRes.stderr ? `\n${runRes.stderr}` : ''}`.trim() || '(no output)';
      return {
        log: {
          toolName: name,
          args: { command },
          status: runRes.exitCode === 0 ? 'ok' : 'error',
          output: out.slice(0, 2000),
        },
        resultForModel: {
          ok: runRes.exitCode === 0,
          command,
          exitCode: runRes.exitCode,
          stdout: runRes.stdout.slice(0, 8000),
          stderr: runRes.stderr.slice(0, 4000),
          durationMs: runRes.durationMs,
        },
      };
    }

    if (name === 'run_java') {
      const msg = 'Java / OpenJDK is not installed in this preview container. Deploy /execution-backend (Docker FastAPI) for isolated OpenJDK, Maven, and Gradle execution.';
      return {
        log: { toolName: name, args: rawArgs, status: 'blocked', output: msg },
        resultForModel: { ok: false, reason: msg },
      };
    }

    if (name === 'upload_to_drive') {
      const sandboxPath = String(rawArgs.sandboxPath || '');
      const resolved = resolveSandboxPath(userRoot, sandboxPath);
      if (!fs.existsSync(resolved.absPath) || fs.statSync(resolved.absPath).isDirectory()) {
        throw new Error(`Sandbox file not found: ${sandboxPath}`);
      }
      const content = fs.readFileSync(resolved.absPath, 'utf8').slice(0, 500_000);
      const fileName = path.basename(resolved.absPath);
      return {
        log: { toolName: name, args: rawArgs, status: 'client_drive_action', output: `Queued Drive upload: ${fileName}` },
        driveAction: { toolName: 'upload_to_drive', args: rawArgs, sandboxContent: content, fileName },
        resultForModel: { ok: true, queuedDriveUpload: true, fileName, targetFolder: rawArgs.targetFolder },
      };
    }

    if (name === 'download_from_drive' || name === 'backup_workspace' || name === 'restore_workspace') {
      return {
        log: { toolName: name, args: rawArgs, status: 'client_drive_action', output: `Queued Drive action: ${name}` },
        driveAction: { toolName: name, args: rawArgs },
        resultForModel: { ok: true, queuedDriveAction: name },
      };
    }

    if (name === 'terminal_status') {
      const runtimeInfo = getRuntimeBackendInfo();
      return {
        log: {
          toolName: name,
          args: rawArgs,
          status: 'ok',
          output: `Terminal ready (mode: ${runtimeInfo.mode}, cwd: ${cwdRel || '/'})`,
        },
        resultForModel: {
          ok: true,
          sessionId: typeof rawArgs.sessionId === 'string' ? rawArgs.sessionId : sessionId,
          cwd: cwdRel || '/',
          mode: runtimeInfo.mode,
          externalConfigured: runtimeInfo.externalConfigured,
          limits: runtimeInfo.sandboxLimits,
        },
      };
    }

    if (name === 'terminal_stop') {
      const targetSid = typeof rawArgs.sessionId === 'string' && rawArgs.sessionId.trim() ? rawArgs.sessionId.trim() : sessionId;
      const stopped = stopActiveProcess(userKey, targetSid);
      return {
        log: {
          toolName: name,
          args: rawArgs,
          status: 'ok',
          output: stopped ? `Stopped active process in session ${targetSid}.` : `No active process running in session ${targetSid}.`,
        },
        resultForModel: { ok: true, sessionId: targetSid, stopped },
      };
    }

    if (name === 'check_runtime') {
      const info = getRuntimeBackendInfo();
      const filter = typeof rawArgs.runtime === 'string' ? rawArgs.runtime.trim().toLowerCase() : '';
      const matched = filter
        ? info.runtimes.filter((r) => r.id.includes(filter) || r.label.toLowerCase().includes(filter))
        : info.runtimes;
      return {
        log: {
          toolName: name,
          args: rawArgs,
          status: 'ok',
          output: `Checked ${matched.length} runtime(s).`,
        },
        resultForModel: { ok: true, mode: info.mode, runtimes: matched },
      };
    }

    if (name === 'check_backend_health') {
      const info = getRuntimeBackendInfo();
      return {
        log: {
          toolName: name,
          args: rawArgs,
          status: 'ok',
          output: `Backend online (${info.mode}), AI configured: ${Boolean(process.env.GEMINI_API_KEY)}`,
        },
        resultForModel: {
          ok: true,
          status: 'online',
          application: 'Foros Creation AI',
          backend: 'ready',
          mode: info.mode,
          geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
          githubConfigured: Boolean((process.env.GITHUB_TOKEN ?? '').trim()),
          externalSandboxConfigured: info.externalConfigured,
          isHuggingFaceSpace: Boolean(process.env.SPACE_ID || process.env.SPACE_HOST),
        },
      };
    }

    throw new Error(`Unknown tool: ${name}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Tool execution error.';
    return {
      log: { toolName: name, args: rawArgs, status: 'error', output: message },
      resultForModel: { ok: false, error: message },
    };
  }
}
