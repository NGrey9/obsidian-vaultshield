#!/usr/bin/env node
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import {
  auditVaultDocuments,
  formatJsonReport,
  formatMarkdownReport,
  formatSarifReport,
  type VaultDocumentInput,
} from './core/redactor.js';
import type { FindingSeverity } from './core/scanner.js';

const CLI_VERSION = '1.0.0';

const DEFAULT_IGNORED_DIRS = new Set([
  '.git',
  '.obsidian',
  '.trash',
  'node_modules',
  '.venv',
  'dist',
]);

const SEVERITY_RANK: Readonly<Record<FindingSeverity, number>> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export interface CliParsedArgs {
  command: 'scan' | 'help' | 'version';
  targetDir?: string;
  format: 'md' | 'json' | 'sarif';
  outputPath?: string;
  allowlistPaths: string[];
  suppressHarmlessExamples: boolean;
  failOn: FindingSeverity;
}

export function parseCliArgs(argv: readonly string[]): CliParsedArgs {
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
    return {
      command: 'help',
      format: 'md',
      allowlistPaths: [],
      suppressHarmlessExamples: true,
      failOn: 'low',
    };
  }
  if (argv.includes('--version') || argv.includes('-v')) {
    return {
      command: 'version',
      format: 'md',
      allowlistPaths: [],
      suppressHarmlessExamples: true,
      failOn: 'low',
    };
  }

  const command = argv[0];
  if (command !== 'scan') {
    throw new Error(`Unknown command "${command}". Expected "scan".`);
  }

  let targetDir: string | undefined;
  let format: 'md' | 'json' | 'sarif' = 'md';
  let outputPath: string | undefined;
  const allowlistPaths: string[] = [];
  let suppressHarmlessExamples = true;
  let failOn: FindingSeverity = 'low';

  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--format' || arg === '-f') {
      const next = argv[++i];
      if (next !== 'md' && next !== 'json' && next !== 'sarif') {
        throw new Error(
          `Invalid --format "${next ?? ''}". Allowed values: sarif, json, md.`,
        );
      }
      format = next;
    } else if (arg.startsWith('--format=')) {
      const val = arg.slice('--format='.length);
      if (val !== 'md' && val !== 'json' && val !== 'sarif') {
        throw new Error(
          `Invalid --format "${val}". Allowed values: sarif, json, md.`,
        );
      }
      format = val;
    } else if (arg === '--output' || arg === '-o') {
      const next = argv[++i];
      if (!next) {
        throw new Error('Missing file path after --output.');
      }
      outputPath = next;
    } else if (arg === '--allowlist') {
      const next = argv[++i];
      if (!next) {
        throw new Error('Missing glob pattern after --allowlist.');
      }
      allowlistPaths.push(next);
    } else if (arg === '--strict-examples') {
      suppressHarmlessExamples = false;
    } else if (arg === '--fail-on') {
      const next = argv[++i];
      if (
        next !== 'low' &&
        next !== 'medium' &&
        next !== 'high' &&
        next !== 'critical'
      ) {
        throw new Error(
          `Invalid --fail-on "${next ?? ''}". Allowed values: low, medium, high, critical.`,
        );
      }
      failOn = next;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option "${arg}".`);
    } else if (!targetDir) {
      targetDir = arg;
    } else {
      throw new Error(`Unexpected extra positional argument "${arg}".`);
    }
  }

  if (!targetDir) {
    throw new Error('Missing <vault-dir> argument. Usage: vaultshield scan <vault-dir> [--format sarif|json|md]');
  }

  return {
    command: 'scan',
    targetDir,
    format,
    outputPath,
    allowlistPaths,
    suppressHarmlessExamples,
    failOn,
  };
}

function loadVaultIgnoreFile(rootDir: string): string[] {
  const ignoreFile = join(rootDir, '.vaultshieldignore');
  if (!existsSync(ignoreFile)) {
    return [];
  }
  try {
    return readFileSync(ignoreFile, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'));
  } catch {
    return [];
  }
}

function collectMarkdownFiles(
  rootDir: string,
  currentDir: string,
  out: VaultDocumentInput[],
): void {
  const entries = readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (DEFAULT_IGNORED_DIRS.has(entry.name)) {
        continue;
      }
      collectMarkdownFiles(rootDir, join(currentDir, entry.name), out);
    } else if (entry.isFile() && /\.(?:md|markdown)$/i.test(entry.name)) {
      const absPath = join(currentDir, entry.name);
      const relPath = relative(rootDir, absPath).replace(/\\/g, '/');
      const content = readFileSync(absPath, 'utf8');
      out.push({ filePath: relPath, content });
    }
  }
}

export function runCli(
  argv: readonly string[],
  io: {
    stdout: (chunk: string) => void;
    stderr: (chunk: string) => void;
  } = {
    stdout: (c) => process.stdout.write(c),
    stderr: (c) => process.stderr.write(c),
  },
): number {
  let parsed: CliParsedArgs;
  try {
    parsed = parseCliArgs(argv);
  } catch (err) {
    io.stderr(
      `VaultShield CLI error: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    return 1;
  }

  if (parsed.command === 'help') {
    io.stdout(
      [
        `VaultShield CLI v${CLI_VERSION} — Local-first Obsidian vault secret & PII scanner`,
        '',
        'Usage:',
        '  vaultshield scan <vault-dir> [--format sarif|json|md] [--output <file>] [--allowlist <glob>] [--fail-on low|medium|high|critical] [--strict-examples]',
        '',
        'Exit codes:',
        '  0  Clean (no findings at or above --fail-on threshold)',
        '  2  Findings detected (blocks obsidian-git pre-commit hook)',
        '  1  Invalid arguments or unreadable target path',
        '',
      ].join('\n'),
    );
    return 0;
  }

  if (parsed.command === 'version') {
    io.stdout(`vaultshield ${CLI_VERSION}\n`);
    return 0;
  }

  const resolvedTarget = resolve(parsed.targetDir!);
  if (!existsSync(resolvedTarget)) {
    io.stderr(`VaultShield CLI error: Directory not found: ${parsed.targetDir}\n`);
    return 1;
  }

  const stat = statSync(resolvedTarget);
  const documents: VaultDocumentInput[] = [];
  let ignoreGlobs: string[] = [...parsed.allowlistPaths];

  if (stat.isFile()) {
    const rel = relative(dirname(resolvedTarget), resolvedTarget).replace(
      /\\/g,
      '/',
    );
    documents.push({
      filePath: rel,
      content: readFileSync(resolvedTarget, 'utf8'),
    });
  } else if (stat.isDirectory()) {
    ignoreGlobs = [...loadVaultIgnoreFile(resolvedTarget), ...ignoreGlobs];
    collectMarkdownFiles(resolvedTarget, resolvedTarget, documents);
  } else {
    io.stderr(`VaultShield CLI error: Unsupported path type: ${parsed.targetDir}\n`);
    return 1;
  }

  const report = auditVaultDocuments(
    documents,
    {
      allowlistPaths: ignoreGlobs,
      suppressHarmlessExamples: parsed.suppressHarmlessExamples,
    },
    CLI_VERSION,
  );

  let rendered: string;
  switch (parsed.format) {
    case 'sarif':
      rendered = formatSarifReport(report);
      break;
    case 'json':
      rendered = formatJsonReport(report);
      break;
    case 'md':
      rendered = formatMarkdownReport(report);
      break;
  }

  if (parsed.outputPath) {
    writeFileSync(resolve(parsed.outputPath), rendered, 'utf8');
  } else {
    io.stdout(rendered);
  }

  const minRank = SEVERITY_RANK[parsed.failOn];
  const hasBlockingFinding = report.files.some((file) =>
    file.findings.some((f) => SEVERITY_RANK[f.severity] >= minRank),
  );

  return hasBlockingFinding ? 2 : 0;
}

// Execute only when invoked directly as a CLI entrypoint
const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  resolve(process.argv[1]).endsWith('cli.js');

if (isDirectExecution) {
  const exitCode = runCli(process.argv.slice(2));
  process.exitCode = exitCode;
}
