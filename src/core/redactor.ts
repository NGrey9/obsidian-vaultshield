import {
  ProFeatureRequiredError,
  type LicenseValidationResult,
  isFeatureUnlocked,
} from './polar-license.js';
import {
  BUILTIN_RULE_CATALOG,
  scanMarkdown,
  type FindingCategory,
  type FindingSeverity,
  type ScanFinding,
  type ScanOptions,
  type ScanResult,
  type ScanStats,
} from './scanner.js';

export type RedactionMode = 'redact' | 'pseudonymize';

export interface PseudonymEntry {
  token: string;
  category: FindingCategory;
  ruleId: string;
  maskedOriginal: string;
  occurrences: number;
}

export class PseudonymSession {
  private readonly valueToToken = new Map<string, string>();
  private readonly categoryCounters = new Map<string, number>();
  private readonly entries = new Map<string, PseudonymEntry>();

  getOrCreateToken(finding: ScanFinding): string {
    const key = `${finding.placeholderTag}::${finding.match}`;
    const existing = this.valueToToken.get(key);
    if (existing) {
      const entry = this.entries.get(existing);
      if (entry) {
        entry.occurrences++;
      }
      return existing;
    }

    const nextIdx = (this.categoryCounters.get(finding.placeholderTag) ?? 0) + 1;
    this.categoryCounters.set(finding.placeholderTag, nextIdx);
    const token = `[${finding.placeholderTag}_${nextIdx}]`;
    this.valueToToken.set(key, token);
    this.entries.set(token, {
      token,
      category: finding.category,
      ruleId: finding.ruleId,
      maskedOriginal: finding.maskedMatch,
      occurrences: 1,
    });
    return token;
  }

  getMap(): PseudonymEntry[] {
    return [...this.entries.values()];
  }
}

export interface RedactOptions extends ScanOptions {
  mode?: RedactionMode;
  licenseStatus?: LicenseValidationResult | null;
  session?: PseudonymSession;
  includeAiBanner?: boolean;
}

export interface RedactionResult {
  originalChanged: boolean;
  redactedText: string;
  mode: RedactionMode;
  findings: ScanFinding[];
  stats: ScanStats;
  pseudonymMap: PseudonymEntry[];
}

/**
 * Mode 1: Non-destructive copy-for-AI redaction (100% Free Core).
 * Never mutates files; returns sanitized Markdown ready to paste into LLMs.
 */
export function redactForAi(
  content: string,
  options: Omit<RedactOptions, 'mode'> = {},
): RedactionResult {
  const result = redactMarkdown(content, {
    ...options,
    mode: 'redact',
  });

  if (options.includeAiBanner && result.findings.length > 0) {
    const banner = `<!-- VaultShield: ${result.findings.length} sensitive item(s) redacted locally before AI sharing -->\n`;
    return {
      ...result,
      redactedText: banner + result.redactedText,
    };
  }

  return result;
}

/**
 * Mode 2: Deterministic single-note redaction (Free Core) or
 * deterministic pseudonymization (Pro, fail-closed).
 */
export function redactMarkdown(
  content: string,
  options: RedactOptions = {},
): RedactionResult {
  const mode: RedactionMode = options.mode ?? 'redact';
  const proUnlocked =
    options.proUnlocked === true ||
    isFeatureUnlocked('deterministic_pseudonym_map', options.licenseStatus);

  if (mode === 'pseudonymize' && !proUnlocked) {
    throw new ProFeatureRequiredError('deterministic_pseudonym_map');
  }

  const customRulesAllowed =
    options.proUnlocked === true ||
    isFeatureUnlocked('custom_regex_ruleset', options.licenseStatus);

  const scan = scanMarkdown(content, {
    ...options,
    proUnlocked: customRulesAllowed,
  });

  if (scan.findings.length === 0) {
    return {
      originalChanged: false,
      redactedText: content,
      mode,
      findings: [],
      stats: scan.stats,
      pseudonymMap: [],
    };
  }

  const session = options.session ?? new PseudonymSession();
  const ordered = [...scan.findings].sort((a, b) => a.start - b.start);

  const parts: string[] = [];
  let cursor = 0;

  for (const finding of ordered) {
    if (finding.start < cursor) {
      continue;
    }
    parts.push(content.slice(cursor, finding.start));
    const replacement =
      mode === 'pseudonymize'
        ? session.getOrCreateToken(finding)
        : `[REDACTED:${finding.placeholderTag}]`;
    parts.push(replacement);
    cursor = finding.end;
  }
  parts.push(content.slice(cursor));

  const redactedText = parts.join('');
  return {
    originalChanged: redactedText !== content,
    redactedText,
    mode,
    findings: ordered,
    stats: scan.stats,
    pseudonymMap: mode === 'pseudonymize' ? session.getMap() : [],
  };
}

export interface VaultDocumentInput {
  filePath: string;
  content: string;
}

export interface VaultAuditSummary {
  generatedAt: string;
  toolVersion: string;
  totalFilesScanned: number;
  filesSkipped: number;
  filesWithFindings: number;
  totalFindings: number;
  bySeverity: Record<FindingSeverity, number>;
  byCategory: Partial<Record<FindingCategory, number>>;
}

export interface VaultAuditReport {
  schemaVersion: '1.0.0';
  summary: VaultAuditSummary;
  files: ScanResult[];
}

/**
 * Mode 3: Vault-Wide Pre-Sync / Pre-Publish Audit Engine.
 */
export function auditVaultDocuments(
  documents: readonly VaultDocumentInput[],
  options: ScanOptions = {},
  toolVersion = '1.0.0',
): VaultAuditReport {
  const files: ScanResult[] = [];
  const bySeverity: Record<FindingSeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
  };
  const byCategory: Partial<Record<FindingCategory, number>> = {};

  let filesSkipped = 0;
  let filesWithFindings = 0;
  let totalFindings = 0;

  const sortedDocs = [...documents].sort((a, b) =>
    a.filePath.localeCompare(b.filePath),
  );

  for (const doc of sortedDocs) {
    const res = scanMarkdown(doc.content, {
      ...options,
      filePath: doc.filePath,
    });
    files.push(res);

    if (res.skippedReason) {
      filesSkipped++;
      continue;
    }

    if (res.findings.length > 0) {
      filesWithFindings++;
      totalFindings += res.findings.length;
      for (const sev of ['critical', 'high', 'medium', 'low'] as const) {
        bySeverity[sev] += res.stats.bySeverity[sev];
      }
      for (const [cat, count] of Object.entries(res.stats.byCategory)) {
        const c = cat as FindingCategory;
        byCategory[c] = (byCategory[c] ?? 0) + (count ?? 0);
      }
    }
  }

  return {
    schemaVersion: '1.0.0',
    summary: {
      generatedAt: new Date().toISOString(),
      toolVersion,
      totalFilesScanned: sortedDocs.length - filesSkipped,
      filesSkipped,
      filesWithFindings,
      totalFindings,
      bySeverity,
      byCategory,
    },
    files,
  };
}

function escapeMarkdownCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function formatMarkdownReport(report: VaultAuditReport): string {
  const { summary } = report;
  const lines: string[] = [
    '# VaultShield Pre-Sync / Pre-Publish Audit Report',
    '',
    `- **Generated:** ${summary.generatedAt}`,
    `- **Engine:** VaultShield v${summary.toolVersion}`,
    `- **Files scanned:** ${summary.totalFilesScanned} (${summary.filesSkipped} skipped via allowlist/limits)`,
    `- **Files with findings:** ${summary.filesWithFindings}`,
    `- **Total findings:** ${summary.totalFindings} (Critical: ${summary.bySeverity.critical}, High: ${summary.bySeverity.high}, Medium: ${summary.bySeverity.medium}, Low: ${summary.bySeverity.low})`,
    '',
  ];

  if (summary.totalFindings === 0) {
    lines.push('> Clean audit: zero unignored secrets or PII detected.');
    return lines.join('\n') + '\n';
  }

  lines.push(
    '| File | Line:Col | Severity | Context | Rule | Masked Preview |',
    '| --- | --- | --- | --- | --- | --- |',
  );

  for (const file of report.files) {
    for (const f of file.findings) {
      const ctxLabel = f.contextDetail
        ? `${f.context} (${f.contextDetail})`
        : f.context;
      lines.push(
        `| \`${escapeMarkdownCell(file.filePath)}\` | ${f.line}:${f.column} | **${f.severity.toUpperCase()}** | ${escapeMarkdownCell(ctxLabel)} | \`${escapeMarkdownCell(f.ruleId)}\` ${escapeMarkdownCell(f.label)} | \`${escapeMarkdownCell(f.maskedMatch)}\` |`,
      );
    }
  }

  return lines.join('\n') + '\n';
}

export function formatJsonReport(report: VaultAuditReport): string {
  // Never emit raw unmasked secret values in exported audit JSON
  const sanitized = {
    schemaVersion: report.schemaVersion,
    summary: report.summary,
    files: report.files
      .filter((f) => f.findings.length > 0 || f.skippedReason)
      .map((f) => ({
        filePath: f.filePath,
        skippedReason: f.skippedReason,
        ignoredLines: f.ignoredLines,
        findings: f.findings.map((item) => ({
          ruleId: item.ruleId,
          category: item.category,
          severity: item.severity,
          label: item.label,
          placeholderTag: item.placeholderTag,
          maskedMatch: item.maskedMatch,
          line: item.line,
          column: item.column,
          endLine: item.endLine,
          endColumn: item.endColumn,
          context: item.context,
          contextDetail: item.contextDetail,
          confidence: item.confidence,
        })),
      })),
  };
  return JSON.stringify(sanitized, null, 2) + '\n';
}

function severityToSarifLevel(
  severity: FindingSeverity,
): 'error' | 'warning' | 'note' {
  switch (severity) {
    case 'critical':
    case 'high':
      return 'error';
    case 'medium':
      return 'warning';
    case 'low':
      return 'note';
  }
}

function severityToSecurityScore(severity: FindingSeverity): string {
  switch (severity) {
    case 'critical':
      return '9.5';
    case 'high':
      return '8.0';
    case 'medium':
      return '5.5';
    case 'low':
      return '3.0';
  }
}

export interface SarifLog {
  $schema: string;
  version: '2.1.0';
  runs: Array<{
    tool: {
      driver: {
        name: string;
        version: string;
        informationUri: string;
        rules: Array<{
          id: string;
          name: string;
          shortDescription: { text: string };
          defaultConfiguration: { level: 'error' | 'warning' | 'note' };
          properties: {
            tags: string[];
            'security-severity': string;
          };
        }>;
      };
    };
    results: Array<{
      ruleId: string;
      level: 'error' | 'warning' | 'note';
      message: { text: string };
      locations: Array<{
        physicalLocation: {
          artifactLocation: { uri: string };
          region: {
            startLine: number;
            startColumn: number;
            endLine: number;
            endColumn: number;
          };
        };
      }>;
      properties: {
        category: FindingCategory;
        severity: FindingSeverity;
        context: string;
        maskedPreview: string;
      };
    }>;
  }>;
}

export function buildSarifObject(report: VaultAuditReport): SarifLog {
  const ruleMap = new Map<
    string,
    {
      id: string;
      name: string;
      shortDescription: { text: string };
      defaultConfiguration: { level: 'error' | 'warning' | 'note' };
      properties: { tags: string[]; 'security-severity': string };
    }
  >();

  for (const meta of BUILTIN_RULE_CATALOG) {
    ruleMap.set(meta.id, {
      id: meta.id,
      name: meta.label,
      shortDescription: { text: meta.description },
      defaultConfiguration: { level: severityToSarifLevel(meta.severity) },
      properties: {
        tags: ['security', 'secret-detection', meta.category],
        'security-severity': severityToSecurityScore(meta.severity),
      },
    });
  }

  const results: SarifLog['runs'][number]['results'] = [];

  for (const file of report.files) {
    for (const f of file.findings) {
      if (!ruleMap.has(f.ruleId)) {
        ruleMap.set(f.ruleId, {
          id: f.ruleId,
          name: f.label,
          shortDescription: { text: `Custom VaultShield rule: ${f.label}` },
          defaultConfiguration: { level: severityToSarifLevel(f.severity) },
          properties: {
            tags: ['security', 'custom-rule', f.category],
            'security-severity': severityToSecurityScore(f.severity),
          },
        });
      }

      const ctxDesc = f.contextDetail
        ? `${f.context} (${f.contextDetail})`
        : f.context;

      results.push({
        ruleId: f.ruleId,
        level: severityToSarifLevel(f.severity),
        message: {
          text: `${f.label} detected in ${ctxDesc} [${f.maskedMatch}]. Redact before syncing or sharing with AI.`,
        },
        locations: [
          {
            physicalLocation: {
              artifactLocation: {
                uri: file.filePath.replace(/\\/g, '/'),
              },
              region: {
                startLine: Math.max(1, f.line),
                startColumn: Math.max(1, f.column),
                endLine: Math.max(1, f.endLine),
                endColumn: Math.max(1, f.endColumn),
              },
            },
          },
        ],
        properties: {
          category: f.category,
          severity: f.severity,
          context: ctxDesc,
          maskedPreview: f.maskedMatch,
        },
      });
    }
  }

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'VaultShield',
            version: report.summary.toolVersion,
            informationUri: 'https://ngrey9.github.io/obsidian-vaultshield/',
            rules: [...ruleMap.values()],
          },
        },
        results,
      },
    ],
  };
}

export function formatSarifReport(report: VaultAuditReport): string {
  return JSON.stringify(buildSarifObject(report), null, 2) + '\n';
}

/**
 * Plugin-level Pro export guard (fail-closed for Vault-Wide Audit Export).
 */
export function exportVaultAuditReportPro(
  report: VaultAuditReport,
  format: 'md' | 'json' | 'sarif',
  licenseStatus: LicenseValidationResult | null | undefined,
): string {
  if (!isFeatureUnlocked('vault_audit_export', licenseStatus)) {
    throw new ProFeatureRequiredError('vault_audit_export');
  }
  switch (format) {
    case 'md':
      return formatMarkdownReport(report);
    case 'json':
      return formatJsonReport(report);
    case 'sarif':
      return formatSarifReport(report);
  }
}
