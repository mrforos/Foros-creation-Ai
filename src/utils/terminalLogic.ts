import type { DriveFolderKey, ExecutionAuditEntry, ProjectRuntime } from '../types/foros';

export interface DriveFolderDefinition {
  key: DriveFolderKey;
  name: string;
  parent: DriveFolderKey | null;
  pathLabel: string;
}

/**
 * Exact Google Drive workspace hierarchy requested for Foros Creation AI.
 */
export const DRIVE_FOLDER_TREE: DriveFolderDefinition[] = [
  { key: 'root', name: 'Foros-Creation-AI', parent: null, pathLabel: 'Foros-Creation-AI' },
  { key: 'workspace', name: 'Workspace', parent: 'root', pathLabel: 'Foros-Creation-AI/Workspace' },
  { key: 'projects', name: 'Projects', parent: 'workspace', pathLabel: 'Foros-Creation-AI/Workspace/Projects' },
  { key: 'sourceCode', name: 'Source-Code', parent: 'workspace', pathLabel: 'Foros-Creation-AI/Workspace/Source-Code' },
  { key: 'applications', name: 'Applications', parent: 'workspace', pathLabel: 'Foros-Creation-AI/Workspace/Applications' },
  { key: 'packages', name: 'Packages', parent: 'root', pathLabel: 'Foros-Creation-AI/Packages' },
  { key: 'packagesPython', name: 'Python', parent: 'packages', pathLabel: 'Foros-Creation-AI/Packages/Python' },
  { key: 'packagesNode', name: 'NodeJS', parent: 'packages', pathLabel: 'Foros-Creation-AI/Packages/NodeJS' },
  { key: 'packagesJava', name: 'Java', parent: 'packages', pathLabel: 'Foros-Creation-AI/Packages/Java' },
  { key: 'terminal', name: 'Terminal', parent: 'root', pathLabel: 'Foros-Creation-AI/Terminal' },
  { key: 'commandHistory', name: 'Command-History', parent: 'terminal', pathLabel: 'Foros-Creation-AI/Terminal/Command-History' },
  { key: 'executionLogs', name: 'Execution-Logs', parent: 'terminal', pathLabel: 'Foros-Creation-AI/Terminal/Execution-Logs' },
  { key: 'outputs', name: 'Outputs', parent: 'root', pathLabel: 'Foros-Creation-AI/Outputs' },
  { key: 'photoOriginals', name: 'Photo-Originals', parent: 'outputs', pathLabel: 'Foros-Creation-AI/Outputs/Photo-Originals' },
  { key: 'photoEdits', name: 'Photo-Edits', parent: 'outputs', pathLabel: 'Foros-Creation-AI/Outputs/Photo-Edits' },
  { key: 'backups', name: 'Backups', parent: 'root', pathLabel: 'Foros-Creation-AI/Backups' },
  { key: 'configuration', name: 'Configuration', parent: 'root', pathLabel: 'Foros-Creation-AI/Configuration' },
];

export const AI_TERMINAL_TOOL_NAMES = [
  'terminal_execute',
  'terminal_status',
  'terminal_stop',
  'create_file',
  'read_file',
  'edit_file',
  'delete_file',
  'create_directory',
  'list_directory',
  'install_package',
  'run_python',
  'run_javascript',
  'run_java',
  'git_operation',
  'upload_to_drive',
  'download_from_drive',
  'create_project',
  'backup_workspace',
  'restore_workspace',
  'check_runtime',
  'check_backend_health',
] as const;

export type AiTerminalToolName = (typeof AI_TERMINAL_TOOL_NAMES)[number];

export interface CommandRiskAssessment {
  level: 'safe' | 'confirm' | 'blocked';
  reason: string;
}

/**
 * Safely splits a command line into argv tokens without invoking a shell.
 */
export function tokenizeShellCommand(raw: string): { ok: true; tokens: string[] } | { ok: false; error: string } {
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
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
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

  if (inSingle || inDouble) {
    return { ok: false, error: 'Unclosed quote in command.' };
  }
  if (escaped) {
    return { ok: false, error: 'Trailing escape character in command.' };
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return { ok: true, tokens };
}

/**
 * Strict path confinement helper for relative sandbox paths.
 */
export function isPathWithinSandbox(rawPath: string): boolean {
  if (typeof rawPath !== 'string') return false;
  if (rawPath.includes('\0') || rawPath.includes('\\')) return false;
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed === '.') return true;
  if (trimmed.startsWith('/') || trimmed.startsWith('~') || /^[a-zA-Z]:/.test(trimmed)) {
    return false;
  }
  const parts = trimmed.split('/').filter(Boolean);
  let depth = 0;
  for (const part of parts) {
    if (part === '.') continue;
    if (part === '..') {
      depth -= 1;
      if (depth < 0) return false;
      continue;
    }
    depth += 1;
  }
  return true;
}

export function sanitizeProjectName(raw: string): string {
  const cleaned = (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'foros-project';
}

const BLOCKED_COMMAND_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /(^|\s)(sudo|su|doas|pkexec)(\s|$)/i, reason: 'Privilege escalation is blocked in the sandbox.' },
  { pattern: /(^|\s)(docker|podman|kubectl|systemctl|service|mount|umount|fdisk|mkfs|dd|shutdown|reboot|halt|poweroff|iptables|ufw)(\s|$)/i, reason: 'Host and container administration commands are disabled for security.' },
  { pattern: /(^|\s)(apt|apt-get|dpkg|yum|dnf|pacman|apk)(\s|$)/i, reason: 'System package managers (apt/dpkg) are only allowed inside the isolated Docker FastAPI execution backend, never on the main server.' },
  { pattern: /\/etc\/(shadow|passwd|sudoers)|\/proc\/.*environ|docker\.sock|\.env\b/i, reason: 'Access to host system credentials, environment secrets, or Docker socket is strictly forbidden.' },
  { pattern: /(^|\s)rm\s+-[a-z]*r[a-z]*f?[a-z]*\s+\/($|\s)/i, reason: 'Root filesystem deletion is strictly forbidden.' },
  { pattern: /;\s*|\|\||\s&&\s|`|\$\(|>\s*\/dev\/|curl\s.*\|\s*(sh|bash)|wget\s.*\|\s*(sh|bash)/i, reason: 'Shell chaining, subshells, and piped remote scripts are blocked in direct mode. Run one explicit command at a time.' },
  { pattern: /:\(\)\s*\{\s*:\|:\s*&\s*\};:/, reason: 'Fork-bomb pattern blocked.' },
];

const CONFIRM_EXECUTABLES = new Set(['rm', 'rmdir', 'mv', 'chmod', 'chown', 'kill', 'pkill', 'pip', 'pip3', 'npm']);

/**
 * Classifies a command into safe, requires-confirmation, or blocked.
 */
export function classifyCommandRisk(rawCommand: string): CommandRiskAssessment {
  const command = (rawCommand ?? '').trim();
  if (!command) {
    return { level: 'blocked', reason: 'Empty command.' };
  }
  if (command.length > 2000) {
    return { level: 'blocked', reason: 'Command exceeds 2,000 character safety limit.' };
  }

  for (const rule of BLOCKED_COMMAND_PATTERNS) {
    if (rule.pattern.test(command)) {
      return { level: 'blocked', reason: rule.reason };
    }
  }

  const parsed = tokenizeShellCommand(command);
  if (!parsed.ok) {
    return { level: 'blocked', reason: parsed.error };
  }
  if (parsed.tokens.length === 0) {
    return { level: 'blocked', reason: 'Empty command.' };
  }

  const bin = parsed.tokens[0];
  const args = parsed.tokens.slice(1);

  if (args.some((arg) => arg.startsWith('/etc/') || arg.startsWith('/root') || arg.startsWith('/var/run/docker'))) {
    return { level: 'blocked', reason: 'Access outside the user sandbox is blocked.' };
  }

  if (bin === 'rm' || bin === 'rmdir') {
    return { level: 'confirm', reason: 'Deleting files or folders requires your explicit confirmation.' };
  }
  if (bin === 'mv') {
    return { level: 'confirm', reason: 'Moving or overwriting files requires your explicit confirmation.' };
  }
  if (bin === 'npm' && args.some((a) => ['install', 'i', 'uninstall', 'update', 'add'].includes(a))) {
    return { level: 'confirm', reason: 'Installing or modifying npm packages requires your explicit confirmation.' };
  }
  if ((bin === 'pip' || bin === 'pip3') && args.includes('install')) {
    return { level: 'confirm', reason: 'Installing Python packages requires your explicit confirmation.' };
  }
  if (bin === 'git' && args.some((a) => ['reset', 'clean', 'push', 'rebase', 'checkout'].includes(a))) {
    return { level: 'confirm', reason: `Running "git ${args[0]}" can modify history or files and requires confirmation.` };
  }
  if (CONFIRM_EXECUTABLES.has(bin) && bin !== 'npm' && bin !== 'pip' && bin !== 'pip3') {
    return { level: 'confirm', reason: `Command "${bin}" modifies files or processes and requires confirmation.` };
  }

  return { level: 'safe', reason: 'Allowed sandbox command.' };
}

export interface ProjectTemplateFile {
  path: string;
  content: string;
}

export function buildProjectTemplate(
  runtime: ProjectRuntime,
  rawName: string,
): { name: string; entryFile: string; description: string; files: ProjectTemplateFile[] } {
  const name = sanitizeProjectName(rawName);
  if (runtime === 'python') {
    return {
      name,
      entryFile: 'main.py',
      description: 'Python starter application ready to run inside the isolated sandbox.',
      files: [
        {
          path: 'main.py',
          content: `#!/usr/bin/env python3\nimport datetime\nimport platform\n\ndef main():\n    print("Hello from Foros Creation AI — Python App!")\n    print(f"Project: ${name}")\n    print(f"Python: {platform.python_version()}")\n    print(f"Timestamp: {datetime.datetime.utcnow().isoformat()}Z")\n    total = sum(range(1, 11))\n    print(f"Sample calculation (sum 1..10): {total}")\n\nif __name__ == "__main__":\n    main()\n`,
        },
        {
          path: 'requirements.txt',
          content: '# Add Python packages here (saved to Google Drive Packages/Python/)\n',
        },
        {
          path: 'README.md',
          content: `# ${name}\n\nCreated in **Foros Creation AI**.\n\nRun:\n\`\`\`bash\npython3 main.py\n\`\`\`\n`,
        },
      ],
    };
  }

  if (runtime === 'node') {
    return {
      name,
      entryFile: 'index.js',
      description: 'Node.js starter application with package.json saved to Drive.',
      files: [
        {
          path: 'index.js',
          content: `console.log("Hello from Foros Creation AI — Node.js App!");\nconsole.log("Project: ${name}");\nconsole.log("Node version:", process.version);\nconst items = [40, 35, 5, 10, 10];\nconst sum = items.reduce((a, b) => a + b, 0);\nconsole.log("100 GB blueprint sum check:", sum, "GB");\n`,
        },
        {
          path: 'package.json',
          content: JSON.stringify(
            {
              name,
              version: '1.0.0',
              private: true,
              main: 'index.js',
              scripts: { start: 'node index.js' },
            },
            null,
            2,
          ),
        },
        {
          path: 'README.md',
          content: `# ${name}\n\nCreated in **Foros Creation AI**.\n\nRun:\n\`\`\`bash\nnode index.js\n\`\`\`\n`,
        },
      ],
    };
  }

  if (runtime === 'java') {
    return {
      name,
      entryFile: 'Main.java',
      description: 'Java / OpenJDK starter project (runs on the Docker FastAPI execution backend).',
      files: [
        {
          path: 'Main.java',
          content: `public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello from Foros Creation AI — Java App!");\n        System.out.println("Project: ${name}");\n    }\n}\n`,
        },
        {
          path: 'pom.xml',
          content: `<project xmlns="http://maven.apache.org/POM/4.0.0">\n  <modelVersion>4.0.0</modelVersion>\n  <groupId>ai.foros</groupId>\n  <artifactId>${name}</artifactId>\n  <version>1.0.0</version>\n  <properties>\n    <maven.compiler.source>21</maven.compiler.source>\n    <maven.compiler.target>21</maven.compiler.target>\n  </properties>\n</project>\n`,
        },
      ],
    };
  }

  return {
    name,
    entryFile: 'main.cpp',
    description: 'C/C++ starter project compiled with GCC/G++ inside the isolated sandbox.',
    files: [
      {
        path: 'main.cpp',
        content: `#include <iostream>\n#include <vector>\n#include <numeric>\n\nint main() {\n    std::vector<int> gb = {40, 35, 5, 10, 10};\n    int total = std::accumulate(gb.begin(), gb.end(), 0);\n    std::cout << "Hello from Foros Creation AI — C++ App!" << std::endl;\n    std::cout << "Project: ${name}" << std::endl;\n    std::cout << "100 GB Blueprint Total: " << total << " GB" << std::endl;\n    return 0;\n}\n`,
      },
      {
        path: 'README.md',
        content: `# ${name}\n\nCompile & run:\n\`\`\`bash\ng++ main.cpp -o app\n./app\n\`\`\`\n`,
      },
    ],
  };
}

export function formatExecutionHistoryMarkdown(entries: ExecutionAuditEntry[]): string {
  const header = [
    '# Foros Creation AI — Execution Audit Log',
    `Generated: ${new Date().toISOString()}`,
    `Total Entries: ${entries.length}`,
    '',
    '| Timestamp | Mode | Source | Status | Exit | Duration | Command / Action |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];

  const rows = entries.map((e) => {
    const cleanCmd = e.commandOrAction.replace(/\|/g, '\\|').replace(/\n/g, ' ').slice(0, 120);
    return `| ${e.timestamp} | ${e.mode} | ${e.source} | ${e.status} | ${e.exitCode ?? '—'} | ${e.durationMs}ms | \`${cleanCmd}\` |`;
  });

  return [...header, ...rows, ''].join('\n');
}
