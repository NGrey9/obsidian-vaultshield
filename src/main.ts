import {
  Editor,
  MarkdownView,
  Notice,
  Platform,
  Plugin,
  requestUrl,
} from 'obsidian';
import {
  isFeatureUnlocked,
  PolarLicenseGate,
  ProFeatureRequiredError,
  type HttpPostAdapter,
  type LicenseValidationResult,
} from './core/polar-license.js';
import {
  auditVaultDocuments,
  PseudonymSession,
  redactForAi,
  redactMarkdown,
  type VaultDocumentInput,
} from './core/redactor.js';
import { scanMarkdown, type ScanOptions } from './core/scanner.js';
import {
  DEFAULT_SETTINGS,
  mergeSettings,
  VaultShieldSettingTab,
  type VaultShieldPluginHost,
  type VaultShieldSettings,
} from './settings.js';
import {
  ConfirmInPlaceRedactionModal,
  VaultShieldAuditModal,
} from './ui/audit-modal.js';

function createObsidianHttpPostAdapter(): HttpPostAdapter {
  return async (url, body) => {
    const response = await requestUrl({
      url,
      method: 'POST',
      contentType: 'application/json',
      headers: {
        accept: 'application/json',
      },
      body: JSON.stringify(body),
      throw: false,
    });
    return {
      status: response.status,
      ok: response.status >= 200 && response.status < 300,
      json: async () => response.json,
    };
  };
}

export default class VaultShieldPlugin
  extends Plugin
  implements VaultShieldPluginHost
{
  public settings: VaultShieldSettings = { ...DEFAULT_SETTINGS };
  public licenseStatus: LicenseValidationResult | null = null;

  private licenseGate = new PolarLicenseGate({
    httpPost: createObsidianHttpPostAdapter(),
  });
  private statusBarEl: HTMLElement | null = null;

  override async onload(): Promise<void> {
    await this.loadSettings();

    // Ribbon icon for 1-click active note scan
    this.addRibbonIcon(
      'shield-alert',
      'Scan active note for secrets and PII',
      () => {
        this.runScanActiveNote();
      },
    );

    // Desktop-only status bar indicator (safe on Obsidian Mobile where isDesktopOnly is false)
    if (typeof Platform === 'undefined' || Platform.isDesktop) {
      this.statusBarEl = this.addStatusBarItem();
      this.statusBarEl.addClass('vaultshield-status-bar');
      this.statusBarEl.setText('VaultShield: Ready');
    }

    // Command 1: Mode 1 — Copy redacted active note for AI (Free Core, non-destructive)
    this.addCommand({
      id: 'copy-redacted-note-for-ai',
      name: 'Copy redacted note for AI (non-destructive)',
      editorCallback: (editor: Editor, view: MarkdownView) => {
        void this.copyRedactedTextForAi(
          editor.getValue(),
          view.file?.path ?? 'active-note.md',
          'note',
        );
      },
    });

    // Command 2: Mode 1 — Copy redacted selection for AI (Free Core, non-destructive)
    this.addCommand({
      id: 'copy-redacted-selection-for-ai',
      name: 'Copy redacted selection for AI (non-destructive)',
      editorCallback: (editor: Editor, view: MarkdownView) => {
        const selection = editor.getSelection();
        if (!selection || selection.trim().length === 0) {
          new Notice('VaultShield: Select text first, or use Copy redacted note for AI.');
          return;
        }
        void this.copyRedactedTextForAi(
          selection,
          view.file?.path ?? 'selection.md',
          'selection',
        );
      },
    });

    // Command 3: Scan active note (Free Core)
    this.addCommand({
      id: 'scan-active-note',
      name: 'Scan active note for secrets and PII',
      callback: () => {
        this.runScanActiveNote();
      },
    });

    // Command 4: Mode 2 — In-place deterministic redact (Free Core)
    this.addCommand({
      id: 'redact-active-note-in-place',
      name: 'Redact active note in place',
      editorCallback: (editor: Editor, view: MarkdownView) => {
        this.runInPlaceRedaction(editor, view.file?.path ?? 'active-note.md', 'redact');
      },
    });

    // Command 5: Mode 2 — In-place deterministic pseudonymize (Pro, fail-closed)
    this.addCommand({
      id: 'pseudonymize-active-note-pro',
      name: 'Pseudonymize active note deterministically (Pro)',
      editorCallback: (editor: Editor, view: MarkdownView) => {
        void this.runProPseudonymize(editor, view.file?.path ?? 'active-note.md');
      },
    });

    // Command 6: Mode 3 — Vault-wide pre-sync / pre-publish audit
    this.addCommand({
      id: 'audit-vault-pre-sync',
      name: 'Audit entire vault before Git sync or Publish',
      callback: () => {
        void this.runVaultWideAudit();
      },
    });

    this.addSettingTab(new VaultShieldSettingTab(this.app, this));

    // Refresh status bar passively on active leaf change (zero network calls)
    this.registerEvent(
      this.app.workspace.on('active-leaf-change', () => {
        this.refreshActiveStatusBar();
      }),
    );
  }

  override onunload(): void {
    this.licenseGate.clearCache();
    this.statusBarEl = null;
  }

  async loadSettings(): Promise<void> {
    const loaded = await this.loadData();
    this.settings = mergeSettings(loaded);
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    this.refreshActiveStatusBar();
  }

  async validateStoredLicense(
    showNotice = false,
  ): Promise<LicenseValidationResult> {
    const result = await this.licenseGate.validate(
      this.settings.polarLicenseKey,
      this.settings.polarActivationId || undefined,
    );
    this.licenseStatus = result;
    if (showNotice) {
      if (result.valid) {
        new Notice(
          `VaultShield Pro (${result.tier.toUpperCase()}) activated cleanly.`,
        );
      } else if (result.reason === 'missing_key') {
        new Notice('VaultShield: Enter a Polar.sh license key first.');
      } else {
        new Notice(
          `VaultShield: License validation failed (${result.reason ?? 'rejected'}). Free Core remains active.`,
        );
      }
    }
    return result;
  }

  async clearStoredLicense(): Promise<void> {
    this.settings.polarLicenseKey = '';
    this.settings.polarActivationId = '';
    this.licenseStatus = null;
    this.licenseGate.clearCache();
    await this.saveSettings();
    new Notice('VaultShield: Cleared license key. Free Core remains active.');
  }

  private buildScanOptions(filePath?: string): ScanOptions {
    const proCustom = isFeatureUnlocked(
      'custom_regex_ruleset',
      this.licenseStatus,
    );
    return {
      filePath,
      enabledCategories: this.settings.enabledCategories,
      customRules: proCustom ? this.settings.customRules : [],
      proUnlocked: proCustom,
      allowlistPaths: this.settings.allowlistPaths,
      allowlistLiterals: this.settings.allowlistLiterals,
      suppressHarmlessExamples: this.settings.suppressHarmlessExamples,
    };
  }

  private async copyRedactedTextForAi(
    content: string,
    filePath: string,
    scopeLabel: 'note' | 'selection',
  ): Promise<void> {
    const result = redactForAi(content, {
      ...this.buildScanOptions(filePath),
      includeAiBanner: this.settings.includeAiBanner,
      licenseStatus: this.licenseStatus,
    });

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(result.redactedText);
      new Notice(
        result.findings.length > 0
          ? `VaultShield: Copied clean ${scopeLabel} for AI (${result.findings.length} item(s) redacted; original file untouched).`
          : `VaultShield: Copied ${scopeLabel} for AI (0 secrets detected).`,
      );
    } else {
      new Notice('VaultShield: Clipboard API unavailable in this environment.');
    }
  }

  private runScanActiveNote(): void {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) {
      new Notice('VaultShield: Open a Markdown note to scan.');
      return;
    }
    const filePath = view.file?.path ?? 'active-note.md';
    const content = view.editor.getValue();
    const report = auditVaultDocuments(
      [{ filePath, content }],
      this.buildScanOptions(filePath),
      this.manifest.version,
    );
    this.updateStatusBarCount(report.summary.totalFindings);
    new VaultShieldAuditModal(this.app, {
      title: `Active note scan: ${filePath}`,
      report,
      licenseStatus: this.licenseStatus,
      exportFolder: this.settings.reportExportFolder,
    }).open();
  }

  private runInPlaceRedaction(
    editor: Editor,
    filePath: string,
    mode: 'redact' | 'pseudonymize',
  ): void {
    const content = editor.getValue();
    const preview = scanMarkdown(content, this.buildScanOptions(filePath));
    if (preview.findings.length === 0) {
      new Notice('VaultShield: No unignored secrets or PII found in active note.');
      return;
    }

    const modeLabel = mode === 'pseudonymize' ? 'pseudonymization' : 'redaction';
    new ConfirmInPlaceRedactionModal(
      this.app,
      preview.findings.length,
      modeLabel,
      () => {
        try {
          const session = new PseudonymSession();
          const result = redactMarkdown(content, {
            ...this.buildScanOptions(filePath),
            mode,
            licenseStatus: this.licenseStatus,
            session,
          });
          editor.setValue(result.redactedText);
          this.updateStatusBarCount(0);
          new Notice(
            `VaultShield: Applied in-place ${modeLabel} to ${result.findings.length} item(s).`,
          );

          if (mode === 'pseudonymize' && result.pseudonymMap.length > 0) {
            const report = auditVaultDocuments(
              [{ filePath, content }],
              this.buildScanOptions(filePath),
              this.manifest.version,
            );
            new VaultShieldAuditModal(this.app, {
              title: `Pseudonymization summary: ${filePath}`,
              report,
              licenseStatus: this.licenseStatus,
              exportFolder: this.settings.reportExportFolder,
              pseudonymMap: result.pseudonymMap,
            }).open();
          }
        } catch (err) {
          if (err instanceof ProFeatureRequiredError) {
            new Notice(
              'VaultShield Pro required for deterministic pseudonymization. Validate a Polar.sh key in Settings.',
              6000,
            );
          } else {
            new Notice('VaultShield: Redaction failed unexpectedly.');
          }
        }
      },
    ).open();
  }

  private async runProPseudonymize(
    editor: Editor,
    filePath: string,
  ): Promise<void> {
    if (
      !isFeatureUnlocked('deterministic_pseudonym_map', this.licenseStatus) &&
      this.settings.polarLicenseKey.trim().length > 0
    ) {
      await this.validateStoredLicense(false);
    }

    if (!isFeatureUnlocked('deterministic_pseudonym_map', this.licenseStatus)) {
      new Notice(
        'VaultShield Pro required: Deterministic pseudonymization needs an active Polar.sh license key in Settings.',
        6000,
      );
      return;
    }

    this.runInPlaceRedaction(editor, filePath, 'pseudonymize');
  }

  private async runVaultWideAudit(): Promise<void> {
    if (
      !this.licenseStatus &&
      this.settings.polarLicenseKey.trim().length > 0
    ) {
      await this.validateStoredLicense(false);
    }

    const mdFiles = this.app.vault.getMarkdownFiles();
    const docs: VaultDocumentInput[] = [];
    for (const file of mdFiles) {
      const content = await this.app.vault.cachedRead(file);
      docs.push({ filePath: file.path, content });
    }

    const report = auditVaultDocuments(
      docs,
      this.buildScanOptions(),
      this.manifest.version,
    );

    new VaultShieldAuditModal(this.app, {
      title: 'Vault-wide pre-sync / pre-publish audit',
      report,
      licenseStatus: this.licenseStatus,
      exportFolder: this.settings.reportExportFolder,
    }).open();
  }

  private refreshActiveStatusBar(): void {
    if (!this.statusBarEl) {
      return;
    }
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) {
      this.statusBarEl.setText('VaultShield: Ready');
      return;
    }
    const content = view.editor.getValue();
    const res = scanMarkdown(
      content,
      this.buildScanOptions(view.file?.path ?? 'active-note.md'),
    );
    this.updateStatusBarCount(res.stats.totalFindings);
  }

  private updateStatusBarCount(count: number): void {
    if (!this.statusBarEl) {
      return;
    }
    this.statusBarEl.setText(
      count === 0 ? 'VaultShield: Clean' : `VaultShield: ${count} alert(s)`,
    );
  }
}
