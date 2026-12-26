import { App, MarkdownView, Modal, Notice, TFile } from 'obsidian';
import {
  exportVaultAuditReportPro,
  type PseudonymEntry,
  type VaultAuditReport,
} from '../core/redactor.js';
import {
  isFeatureUnlocked,
  ProFeatureRequiredError,
  type LicenseValidationResult,
} from '../core/polar-license.js';
import type { ScanFinding } from '../core/scanner.js';

export interface AuditModalOptions {
  title: string;
  report: VaultAuditReport;
  licenseStatus: LicenseValidationResult | null;
  exportFolder: string;
  pseudonymMap?: PseudonymEntry[];
  onExportSuccess?: (exportedPath: string) => void;
}

export class VaultShieldAuditModal extends Modal {
  private readonly options: AuditModalOptions;

  constructor(app: App, options: AuditModalOptions) {
    super(app);
    this.options = options;
  }

  override onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass('vaultshield-modal');

    contentEl.createEl('h2', {
      cls: 'vaultshield-modal-title',
      text: this.options.title,
    });

    const { summary } = this.options.report;
    const statsGrid = contentEl.createDiv({ cls: 'vaultshield-stats-grid' });
    this.addStatCard(statsGrid, 'Files scanned', String(summary.totalFilesScanned));
    this.addStatCard(statsGrid, 'Total findings', String(summary.totalFindings));
    this.addStatCard(
      statsGrid,
      'Critical / High',
      `${summary.bySeverity.critical} / ${summary.bySeverity.high}`,
    );
    this.addStatCard(
      statsGrid,
      'Medium / Low',
      `${summary.bySeverity.medium} / ${summary.bySeverity.low}`,
    );

    // Export actions (Pro fail-closed)
    const exportUnlocked = isFeatureUnlocked(
      'vault_audit_export',
      this.options.licenseStatus,
    );
    const actionsRow = contentEl.createDiv({ cls: 'vaultshield-export-row' });
    const exportLabel = actionsRow.createSpan({
      cls: 'vaultshield-export-label',
      text: exportUnlocked
        ? 'Export vault audit report (Pro active):'
        : 'Export vault audit report (Pro license required):',
    });
    exportLabel.setAttribute('aria-live', 'polite');

    const formats: Array<{ id: 'md' | 'json' | 'sarif'; label: string }> = [
      { id: 'md', label: 'Export Markdown' },
      { id: 'json', label: 'Export JSON' },
      { id: 'sarif', label: 'Export SARIF 2.1.0' },
    ];
    for (const fmt of formats) {
      const btn = actionsRow.createEl('button', {
        cls: exportUnlocked
          ? 'vaultshield-btn vaultshield-btn-primary'
          : 'vaultshield-btn vaultshield-btn-locked',
        text: fmt.label,
      });
      btn.addEventListener('click', () => {
        void this.handleExport(fmt.id);
      });
    }

    // Pseudonym map section (if opened after Pro pseudonymization)
    if (this.options.pseudonymMap && this.options.pseudonymMap.length > 0) {
      contentEl.createEl('h3', {
        cls: 'vaultshield-section-heading',
        text: 'Session pseudonym map (in-memory only)',
      });
      const mapTable = contentEl.createEl('table', {
        cls: 'vaultshield-findings-table',
      });
      const thead = mapTable.createEl('thead');
      const headerRow = thead.createEl('tr');
      for (const col of ['Token', 'Category', 'Masked original', 'Occurrences']) {
        headerRow.createEl('th', { text: col });
      }
      const tbody = mapTable.createEl('tbody');
      for (const entry of this.options.pseudonymMap) {
        const row = tbody.createEl('tr');
        row.createEl('td').createEl('code', { text: entry.token });
        row.createEl('td', { text: entry.category });
        row.createEl('td').createEl('code', { text: entry.maskedOriginal });
        row.createEl('td', { text: String(entry.occurrences) });
      }
    }

    if (summary.totalFindings === 0) {
      const cleanBox = contentEl.createDiv({ cls: 'vaultshield-clean-banner' });
      cleanBox.createEl('p', {
        text: 'Zero unignored secrets or PII detected. Safe to sync or share.',
      });
      return;
    }

    const tableWrap = contentEl.createDiv({ cls: 'vaultshield-table-wrap' });
    const table = tableWrap.createEl('table', {
      cls: 'vaultshield-findings-table',
    });
    const thead = table.createEl('thead');
    const hrow = thead.createEl('tr');
    for (const heading of [
      'Location',
      'Severity',
      'Context',
      'Rule',
      'Masked preview',
      'Action',
    ]) {
      hrow.createEl('th', { text: heading });
    }

    const tbody = table.createEl('tbody');
    for (const file of this.options.report.files) {
      for (const finding of file.findings) {
        this.renderFindingRow(tbody, file.filePath, finding);
      }
    }
  }

  override onClose(): void {
    this.contentEl.empty();
  }

  private addStatCard(parent: HTMLElement, label: string, value: string): void {
    const card = parent.createDiv({ cls: 'vaultshield-stat-card' });
    card.createDiv({ cls: 'vaultshield-stat-label', text: label });
    card.createDiv({ cls: 'vaultshield-stat-value', text: value });
  }

  private renderFindingRow(
    tbody: HTMLElement,
    filePath: string,
    finding: ScanFinding,
  ): void {
    const tr = tbody.createEl('tr');
    const locCell = tr.createEl('td');
    locCell.createEl('code', {
      text: `${filePath}:${finding.line}:${finding.column}`,
    });

    const sevCell = tr.createEl('td');
    sevCell.createSpan({
      cls: `vaultshield-sev vaultshield-sev-${finding.severity}`,
      text: finding.severity.toUpperCase(),
    });

    const ctxText = finding.contextDetail
      ? `${finding.context} (${finding.contextDetail})`
      : finding.context;
    tr.createEl('td', { text: ctxText });

    const ruleCell = tr.createEl('td');
    ruleCell.createEl('strong', { text: finding.ruleId });
    ruleCell.createSpan({ text: ` ${finding.label}` });

    const previewCell = tr.createEl('td');
    previewCell.createEl('code', { text: finding.maskedMatch });

    const actionCell = tr.createEl('td');
    const jumpBtn = actionCell.createEl('button', {
      cls: 'vaultshield-btn vaultshield-btn-small',
      text: 'Open',
    });
    jumpBtn.addEventListener('click', () => {
      void this.jumpToFinding(filePath, finding.line, finding.column);
    });
  }

  private async jumpToFinding(
    filePath: string,
    line: number,
    column: number,
  ): Promise<void> {
    const abstractFile = this.app.vault.getAbstractFileByPath(filePath);
    if (!abstractFile || !(abstractFile instanceof TFile)) {
      new Notice(`VaultShield: Unable to locate "${filePath}" in vault.`);
      return;
    }
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.openFile(abstractFile);
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (view) {
      const targetPos = {
        line: Math.max(0, line - 1),
        ch: Math.max(0, column - 1),
      };
      view.editor.setCursor(targetPos);
      view.editor.scrollIntoView({ from: targetPos, to: targetPos }, true);
    }
    this.close();
  }

  private async handleExport(format: 'md' | 'json' | 'sarif'): Promise<void> {
    let serialized: string;
    try {
      serialized = exportVaultAuditReportPro(
        this.options.report,
        format,
        this.options.licenseStatus,
      );
    } catch (err) {
      if (err instanceof ProFeatureRequiredError) {
        new Notice(
          'VaultShield Pro required: Validate a Polar.sh license key in Settings to export vault-wide reports.',
          6000,
        );
        return;
      }
      new Notice('VaultShield: Failed to generate audit report.');
      return;
    }

    const safeStamp = new Date()
      .toISOString()
      .replace(/[:.]/g, '-')
      .slice(0, 19);
    const ext = format === 'sarif' ? 'sarif.json' : format;
    const folder = this.options.exportFolder.replace(/^\/+|\/+$/g, '');
    const targetPath = folder
      ? `${folder}/vaultshield-audit-${safeStamp}.${ext}`
      : `vaultshield-audit-${safeStamp}.${ext}`;

    try {
      const existing = this.app.vault.getAbstractFileByPath(targetPath);
      if (existing && existing instanceof TFile) {
        await this.app.vault.modify(existing, serialized);
      } else {
        await this.app.vault.create(targetPath, serialized);
      }
      new Notice(`VaultShield: Exported audit report to ${targetPath}`);
      this.options.onExportSuccess?.(targetPath);
    } catch {
      // Fallback: copy serialized report to clipboard if folder does not exist yet
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(serialized);
        new Notice(
          `VaultShield: Could not write ${targetPath}; copied ${format.toUpperCase()} report to clipboard instead.`,
        );
      } else {
        new Notice(`VaultShield: Unable to save report to ${targetPath}.`);
      }
    }
  }
}

export class ConfirmInPlaceRedactionModal extends Modal {
  private readonly findingCount: number;
  private readonly modeLabel: string;
  private readonly onConfirm: () => void;

  constructor(
    app: App,
    findingCount: number,
    modeLabel: string,
    onConfirm: () => void,
  ) {
    super(app);
    this.findingCount = findingCount;
    this.modeLabel = modeLabel;
    this.onConfirm = onConfirm;
  }

  override onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass('vaultshield-modal');

    contentEl.createEl('h2', {
      cls: 'vaultshield-modal-title',
      text: `Confirm in-place ${this.modeLabel}`,
    });
    contentEl.createEl('p', {
      text: `VaultShield detected ${this.findingCount} unignored secret or PII item(s) in the active note. Applying in-place ${this.modeLabel} will replace them inside the editor (you can still press Ctrl/Cmd+Z to undo).`,
    });

    const btnRow = contentEl.createDiv({ cls: 'vaultshield-confirm-row' });
    const cancelBtn = btnRow.createEl('button', {
      cls: 'vaultshield-btn',
      text: 'Cancel',
    });
    cancelBtn.addEventListener('click', () => this.close());

    const confirmBtn = btnRow.createEl('button', {
      cls: 'vaultshield-btn vaultshield-btn-danger',
      text: `Apply ${this.modeLabel}`,
    });
    confirmBtn.addEventListener('click', () => {
      this.close();
      this.onConfirm();
    });
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
