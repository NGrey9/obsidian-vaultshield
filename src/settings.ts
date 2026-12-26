import { App, Notice, Plugin, PluginSettingTab, Setting } from 'obsidian';
import {
  ALL_FINDING_CATEGORIES,
  type CustomRule,
  type FindingCategory,
  type FindingSeverity,
} from './core/scanner.js';
import {
  isFeatureUnlocked,
  type LicenseValidationResult,
} from './core/polar-license.js';
import { isSafeCustomRegex } from './core/validators.js';

export const VERISTACK_CONTACT_URL =
  'https://ngrey9.github.io/veristack-studio/#contact' as const;

export interface VaultShieldSettings {
  enabledCategories: FindingCategory[];
  suppressHarmlessExamples: boolean;
  includeAiBanner: boolean;
  allowlistPaths: string[];
  allowlistLiterals: string[];
  polarLicenseKey: string;
  polarActivationId: string;
  customRules: CustomRule[];
  reportExportFolder: string;
}

export const DEFAULT_SETTINGS: VaultShieldSettings = {
  enabledCategories: ALL_FINDING_CATEGORIES.filter((c) => c !== 'custom'),
  suppressHarmlessExamples: true,
  includeAiBanner: true,
  allowlistPaths: ['templates/**', 'archive/public/**'],
  allowlistLiterals: [],
  polarLicenseKey: '',
  polarActivationId: '',
  customRules: [],
  reportExportFolder: 'VaultShield Reports',
};

export interface VaultShieldPluginHost extends Plugin {
  settings: VaultShieldSettings;
  licenseStatus: LicenseValidationResult | null;
  saveSettings(): Promise<void>;
  validateStoredLicense(showNotice?: boolean): Promise<LicenseValidationResult>;
  clearStoredLicense(): Promise<void>;
}

const CATEGORY_LABELS: Readonly<
  Record<Exclude<FindingCategory, 'custom'>, { name: string; desc: string }>
> = {
  api_key: {
    name: 'Provider API keys',
    desc: 'OpenAI, Anthropic, AWS, GitHub, Stripe, Slack, Google, Polar, HuggingFace, Groq, npm, and PyPI tokens.',
  },
  private_key: {
    name: 'PEM private keys',
    desc: 'RSA, EC, DSA, OpenSSH, and PGP private key blocks.',
  },
  db_uri: {
    name: 'Database connection URIs',
    desc: 'PostgreSQL, MySQL, MongoDB, Redis, AMQP, and MSSQL URLs with embedded passwords.',
  },
  jwt: {
    name: 'JSON Web Tokens (JWT)',
    desc: 'Structurally verified three-part JWT tokens.',
  },
  auth_header: {
    name: 'HTTP Authorization headers',
    desc: 'Bearer tokens and Base64-decoded HTTP Basic credentials.',
  },
  url_secret: {
    name: 'Sensitive URL query parameters',
    desc: 'Secrets inside query parameters such as api_key, token, auth, or signature.',
  },
  credit_card: {
    name: 'Payment card numbers (Luhn verified)',
    desc: 'Card numbers matching known BIN prefixes and passing Luhn checksum verification.',
  },
  iban: {
    name: 'IBAN bank accounts (MOD-97 verified)',
    desc: 'International bank account numbers verified by ISO 13616 length and MOD-97.',
  },
  generic_secret: {
    name: 'Frontmatter and .env secret assignments',
    desc: 'High-entropy values assigned to sensitive YAML frontmatter keys or .env variables.',
  },
  email: {
    name: 'Email addresses',
    desc: 'Personal and customer email addresses (excludes image @2x suffixes).',
  },
  phone: {
    name: 'Phone numbers',
    desc: 'Formatted international and local phone numbers (rejects dates, UUIDs, and versions).',
  },
};

export function mergeSettings(raw: unknown): VaultShieldSettings {
  if (typeof raw !== 'object' || raw === null) {
    return {
      ...DEFAULT_SETTINGS,
      enabledCategories: [...DEFAULT_SETTINGS.enabledCategories],
      allowlistPaths: [...DEFAULT_SETTINGS.allowlistPaths],
      allowlistLiterals: [...DEFAULT_SETTINGS.allowlistLiterals],
      customRules: [],
    };
  }
  const input = raw as Partial<VaultShieldSettings>;
  const validCategories = Array.isArray(input.enabledCategories)
    ? input.enabledCategories.filter((c): c is FindingCategory =>
        (ALL_FINDING_CATEGORIES as readonly string[]).includes(c),
      )
    : [...DEFAULT_SETTINGS.enabledCategories];

  const validAllowPaths = Array.isArray(input.allowlistPaths)
    ? input.allowlistPaths.filter((p): p is string => typeof p === 'string')
    : [...DEFAULT_SETTINGS.allowlistPaths];

  const validAllowLiterals = Array.isArray(input.allowlistLiterals)
    ? input.allowlistLiterals.filter((p): p is string => typeof p === 'string')
    : [];

  const validCustomRules = Array.isArray(input.customRules)
    ? input.customRules.filter(
        (r): r is CustomRule =>
          typeof r === 'object' &&
          r !== null &&
          typeof r.id === 'string' &&
          typeof r.name === 'string' &&
          typeof r.pattern === 'string',
      )
    : [];

  return {
    enabledCategories: validCategories,
    suppressHarmlessExamples:
      typeof input.suppressHarmlessExamples === 'boolean'
        ? input.suppressHarmlessExamples
        : DEFAULT_SETTINGS.suppressHarmlessExamples,
    includeAiBanner:
      typeof input.includeAiBanner === 'boolean'
        ? input.includeAiBanner
        : DEFAULT_SETTINGS.includeAiBanner,
    allowlistPaths: validAllowPaths,
    allowlistLiterals: validAllowLiterals,
    polarLicenseKey:
      typeof input.polarLicenseKey === 'string' ? input.polarLicenseKey : '',
    polarActivationId:
      typeof input.polarActivationId === 'string'
        ? input.polarActivationId
        : '',
    customRules: validCustomRules,
    reportExportFolder:
      typeof input.reportExportFolder === 'string' &&
      input.reportExportFolder.trim().length > 0
        ? input.reportExportFolder.trim()
        : DEFAULT_SETTINGS.reportExportFolder,
  };
}

export class VaultShieldSettingTab extends PluginSettingTab {
  private readonly plugin: VaultShieldPluginHost;

  constructor(app: App, plugin: VaultShieldPluginHost) {
    super(app, plugin);
    this.plugin = plugin;
  }

  override display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass('vaultshield-settings');

    const status = this.plugin.licenseStatus;
    const proCustomUnlocked = isFeatureUnlocked('custom_regex_ruleset', status);

    // Section 1: Redaction behavior (100% Free Core)
    new Setting(containerEl).setName('Redaction behavior').setHeading();

    new Setting(containerEl)
      .setName('Suppress harmless examples')
      .setDesc(
        'Ignore RFC 2606 example emails (example.com), placeholder tokens, dates, UUIDs, and fictional 555-01xx phone numbers to minimize false positives.',
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.suppressHarmlessExamples)
          .onChange(async (value) => {
            this.plugin.settings.suppressHarmlessExamples = value;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName('Prepend AI redaction summary comment')
      .setDesc(
        'When copying a note or selection for AI, include a local HTML comment noting how many items were redacted.',
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.includeAiBanner)
          .onChange(async (value) => {
            this.plugin.settings.includeAiBanner = value;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName('Allowlist paths (globs)')
      .setDesc(
        'One vault-relative glob per line (for example: templates/** or archive/public/*). Matching notes are skipped during scanning and audits.',
      )
      .addTextArea((area) => {
        area
          .setPlaceholder('templates/**\narchive/public/**')
          .setValue(this.plugin.settings.allowlistPaths.join('\n'))
          .onChange(async (value) => {
            this.plugin.settings.allowlistPaths = value
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter((line) => line.length > 0);
            await this.plugin.saveSettings();
          });
        area.inputEl.rows = 4;
      });

    new Setting(containerEl)
      .setName('Audit report export folder')
      .setDesc(
        'Vault folder used when exporting Markdown, JSON, or SARIF 2.1.0 audit reports (Pro).',
      )
      .addText((text) =>
        text
          .setPlaceholder('VaultShield Reports')
          .setValue(this.plugin.settings.reportExportFolder)
          .onChange(async (value) => {
            this.plugin.settings.reportExportFolder =
              value.trim() || DEFAULT_SETTINGS.reportExportFolder;
            await this.plugin.saveSettings();
          }),
      );

    // Section 2: Built-in detection categories (100% Free Core)
    new Setting(containerEl).setName('Built-in detectors').setHeading();

    const categoryKeys = Object.keys(CATEGORY_LABELS) as Array<
      Exclude<FindingCategory, 'custom'>
    >;
    for (const cat of categoryKeys) {
      const meta = CATEGORY_LABELS[cat];
      const enabled = this.plugin.settings.enabledCategories.includes(cat);
      new Setting(containerEl)
        .setName(meta.name)
        .setDesc(meta.desc)
        .addToggle((toggle) =>
          toggle.setValue(enabled).onChange(async (checked) => {
            const set = new Set(this.plugin.settings.enabledCategories);
            if (checked) {
              set.add(cat);
            } else {
              set.delete(cat);
            }
            this.plugin.settings.enabledCategories = [...set];
            await this.plugin.saveSettings();
          }),
        );
    }

    // Section 3: Polar.sh Pro License (Opt-in, Fail-Closed)
    new Setting(containerEl).setName('VaultShield Pro license').setHeading();

    const badgeBox = containerEl.createDiv({
      cls: 'vaultshield-license-card',
    });
    const tierLabel =
      status && status.valid
        ? `Active tier: Pro (${status.tier.toUpperCase()})`
        : 'Active tier: Free Core (MIT)';
    badgeBox.createEl('div', {
      cls: status?.valid
        ? 'vaultshield-status-pill vaultshield-status-active'
        : 'vaultshield-status-pill vaultshield-status-free',
      text: tierLabel,
    });
    badgeBox.createEl('p', {
      cls: 'vaultshield-license-note',
      text: 'Free Core includes note scanning, non-destructive Copy for AI, and single-note redaction with zero network calls. Pro ($24 Solo / $49 Team via Polar.sh) unlocks custom regex rulesets, vault-wide Markdown/JSON/SARIF audit exports, and deterministic pseudonymization.',
    });
    const linkRow = badgeBox.createDiv({ cls: 'vaultshield-license-links' });
    linkRow.createEl('a', {
      text: 'Request or manage a VaultShield Pro license',
      href: VERISTACK_CONTACT_URL,
      attr: {
        target: '_blank',
        rel: 'noopener noreferrer',
      },
    });

    new Setting(containerEl)
      .setName('Polar.sh license key')
      .setDesc(
        'Accepts VSHIELD-... (Solo) or VSHIELD-TEAM-... (Team). Only sent to Polar.sh when you click Validate; note contents never leave your device.',
      )
      .addText((text) => {
        text
          .setPlaceholder('VSHIELD-XXXX-XXXX-XXXX')
          .setValue(this.plugin.settings.polarLicenseKey)
          .onChange(async (value) => {
            this.plugin.settings.polarLicenseKey = value.trim();
            await this.plugin.saveSettings();
          });
        text.inputEl.type = 'password';
        text.inputEl.autocomplete = 'off';
      })
      .addButton((btn) =>
        btn
          .setButtonText('Validate')
          .setCta()
          .onClick(async () => {
            await this.plugin.validateStoredLicense(true);
            this.display();
          }),
      )
      .addButton((btn) =>
        btn.setButtonText('Clear').onClick(async () => {
          await this.plugin.clearStoredLicense();
          this.display();
        }),
      );

    // Section 4: Custom Regex Ruleset (Pro, fail-closed)
    new Setting(containerEl).setName('Custom regex ruleset (Pro)').setHeading();

    if (!proCustomUnlocked) {
      const lockNote = containerEl.createDiv({ cls: 'vaultshield-pro-locked' });
      lockNote.createEl('p', {
        text: 'Custom regex rules are locked on Free Core (fail-closed). Validate a Polar.sh Pro license key above to define organization-specific secret patterns.',
      });
      return;
    }

    this.renderCustomRulesEditor(containerEl);
  }

  private renderCustomRulesEditor(containerEl: HTMLElement): void {
    let draftId = `VS-CUSTOM-${String(this.plugin.settings.customRules.length + 1).padStart(3, '0')}`;
    let draftName = '';
    let draftPattern = '';
    let draftSeverity: FindingSeverity = 'high';
    let draftPlaceholder = 'CUSTOM_SECRET';

    new Setting(containerEl)
      .setName('Add custom regex rule')
      .setDesc(
        'Patterns are checked against ReDoS nested quantifiers and capped at 256 characters.',
      )
      .addText((t) =>
        t.setPlaceholder('Rule name (e.g. Internal Token)').onChange((v) => {
          draftName = v.trim();
        }),
      )
      .addText((t) =>
        t.setPlaceholder('Regex pattern (e.g. ACME_[A-Z0-9]{16})').onChange((v) => {
          draftPattern = v.trim();
        }),
      )
      .addDropdown((dd) =>
        dd
          .addOption('critical', 'Critical')
          .addOption('high', 'High')
          .addOption('medium', 'Medium')
          .addOption('low', 'Low')
          .setValue(draftSeverity)
          .onChange((v) => {
            draftSeverity = v as FindingSeverity;
          }),
      )
      .addButton((btn) =>
        btn
          .setButtonText('Add rule')
          .setCta()
          .onClick(async () => {
            const check = isSafeCustomRegex(draftPattern);
            if (!check.safe) {
              new Notice(`VaultShield: ${check.reason ?? 'Unsafe regex pattern.'}`);
              return;
            }
            this.plugin.settings.customRules.push({
              id: draftId,
              name: draftName || draftId,
              pattern: draftPattern,
              severity: draftSeverity,
              placeholder: draftPlaceholder,
            });
            if (!this.plugin.settings.enabledCategories.includes('custom')) {
              this.plugin.settings.enabledCategories.push('custom');
            }
            await this.plugin.saveSettings();
            new Notice(`VaultShield: Added custom rule "${draftName || draftId}".`);
            this.display();
          }),
      );

    for (let i = 0; i < this.plugin.settings.customRules.length; i++) {
      const rule = this.plugin.settings.customRules[i]!;
      new Setting(containerEl)
        .setName(`${rule.id}: ${rule.name}`)
        .setDesc(`Pattern: /${rule.pattern}/ · Severity: ${rule.severity ?? 'high'}`)
        .addButton((btn) =>
          btn
            .setButtonText('Remove')
            .setWarning()
            .onClick(async () => {
              this.plugin.settings.customRules.splice(i, 1);
              await this.plugin.saveSettings();
              this.display();
            }),
        );
    }
  }
}
