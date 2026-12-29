# VaultShield — Local-First Secret, PII & AI-Prompt Redaction Guard for Obsidian

**VaultShield** (`vaultshield-redactor`) is a local-first **Obsidian Community Plugin** (`isDesktopOnly: false` — Desktop, iOS & Android) and companion **`obsidian-git` pre-commit CLI** with **zero external runtime dependencies**.

- **Interactive Browser Redactor & Docs (100% Offline Strict CSP):** [https://ngrey9.github.io/obsidian-vaultshield/](https://ngrey9.github.io/obsidian-vaultshield/)
- **Source Repository & Release (`1.0.0`):** [https://github.com/NGrey9/obsidian-vaultshield](https://github.com/NGrey9/obsidian-vaultshield) · [Release `1.0.0`](https://github.com/NGrey9/obsidian-vaultshield/releases/tag/1.0.0)
- **Live Polar.sh USD Checkout (Instant License Key · [14-Day Refund Policy](https://ngrey9.github.io/obsidian-vaultshield/refund.html)):**
  - **[Buy Pro Solo (`$24` USD one-time · 3 devices)](https://buy.polar.sh/polar_cl_R03T6zzlREf8CQoz9aMsKToWfpHrIcNnqFak44UNwpH)** · **[Buy Pro Team (`$49` USD one-time · 10 seats)](https://buy.polar.sh/polar_cl_soDAz1LrPLMdegwSv8tk5uU4MRdhrdRj1s2LY0YdeAe)** · [Customer Portal](https://polar.sh/ngrey9-studio/portal)
- **Maintainer & Studio:** [Nguyen Thanh Nhan (VeriStack Studio)](https://ngrey9.github.io/veristack-studio/) · `nguyennhanqng123@gmail.com`

It understands Obsidian Markdown structure — YAML frontmatter, fenced code blocks, inline code spans, `[[wikilinks]]`, callouts, and URL query parameters — so you can safely paste notes into ChatGPT/Claude/Cursor, redact sensitive notes in place, and catch leaked credentials before syncing via `obsidian-git` or publishing to Obsidian Publish.

---

## Why VaultShield?

Obsidian users increasingly keep `.env` snippets, JWT tokens, database URIs, customer emails/phones, IBANs, and billing references inside vaults that are synced with `obsidian-git`, published with Obsidian Publish, or sent to AI/MCP plugins.

VaultShield solves this locally with algorithmic verification instead of noisy naive regexes:

- **Obsidian-Aware Markdown Parser:** Understands YAML frontmatter keys, fenced code blocks (`` ```env ``, `` ```bash ``, `` ```pem ``), inline code, `[[wikilinks]]` / `![[embeds]]`, callouts (`> [!warning]`), and sensitive URL query params (`?api_key=...`).
- **High-Precision Algorithmic Validators:**
  - **Payment Cards:** Known BIN/IIN prefix + **Luhn checksum** verification.
  - **IBAN Bank Accounts:** ISO 13616 country length table + **MOD-97 === 1** verification.
  - **JWT Tokens:** Base64URL header & payload JSON structure decoding.
  - **HTTP Auth:** High-entropy `Bearer` tokens + Base64-decoded `Basic` `user:pass` verification.
  - **Credentials & Cloud Keys:** OpenAI, Anthropic, AWS, GitHub, Stripe, Slack, Google, Polar, HuggingFace, Groq, Perplexity, Resend, SendGrid, npm, PyPI, PEM private keys, and DB connection URIs (`postgres://`, `mysql://`, `mongodb+srv://`, `redis://`, `amqp://`, `mssql://`).
  - **False-Positive Guard:** Suppresses ISO dates, UUIDs, semantic versions, IPv4 addresses, image `@2x.png` embeds, RFC 2606 `example.com` emails, fictional `555-01xx` phone numbers, and `$ENV_VAR` placeholders.
- **Ignore Controls:** Supports inline `vaultshield-ignore-line`, `vaultshield-ignore-next-line`, and `vaultshield-ignore-start` / `vaultshield-ignore-end` inside HTML (`<!-- ... -->`), Obsidian (`%% ... %%`), `#`, and `//` comments, plus glob path allowlists (`templates/**`).

---

## 3 Safe Redaction Modes

1. **Copy Redacted Note / Selection for AI (100% Free Core, Non-Destructive)**
   - Sanitizes your active note or editor selection and copies it straight to clipboard for ChatGPT, Claude, or Cursor — **without ever modifying your original Markdown file**.
2. **In-Place Deterministic Redact or Pseudonymize**
   - **Redact (Free Core):** Replaces secrets with `[REDACTED:OPENAI_KEY]`, `[REDACTED:DB_URI]`, `[REDACTED:IBAN]`, etc. (supports Obsidian Undo).
   - **Pseudonymize (Pro):** Replaces repeated identical values consistently across a note (`[EMAIL_1]`, `[API_KEY_1]`) and displays an in-memory session map so AI conversations preserve entity relationships.
3. **Vault-Wide Pre-Sync / Pre-Publish Audit Report**
   - Scans your entire vault and generates exact `line:column` reports in **Markdown**, **JSON**, and **SARIF 2.1.0** (with masked previews — raw secrets are never written into audit logs).

---

## Free Core (MIT) vs Pro (Polar.sh)

| Capability | Free Core (MIT — $0) | Pro Solo ($24) / Pro Team ($49) |
| --- | --- | --- |
| Scan active note & vault findings modal | Included | Included |
| Copy redacted note / selection for AI (non-destructive) | Included | Included |
| Single-note in-place redaction (`[REDACTED:TYPE]`) | Included | Included |
| Built-in API key, PEM, JWT, DB URI, Luhn CC, MOD-97 IBAN, Email & Phone detectors | Included | Included |
| Companion `vaultshield scan` CLI (`obsidian-git` pre-commit hook) | Included | Included |
| Custom Regex Ruleset (with ReDoS protection) | Locked (fail-closed) | Included |
| Vault-Wide Export Audit Report (Markdown / JSON / SARIF 2.1.0 in Obsidian) | Locked (fail-closed) | Included |
| Deterministic Pseudonymization + Session Pseudonym Map | Locked (fail-closed) | Included |
| Zero telemetry & 100% local note processing | Guaranteed | Guaranteed |

### Live Polar.sh USD Checkouts (Instant License Key · 14-Day Refund Guarantee)

- **VaultShield Pro Solo — `$24` One-Time (`VSHIELD-...` · 3 devices):** [Buy Pro Solo ($24) via Polar.sh](https://buy.polar.sh/polar_cl_R03T6zzlREf8CQoz9aMsKToWfpHrIcNnqFak44UNwpH) (`https://buy.polar.sh/polar_cl_R03T6zzlREf8CQoz9aMsKToWfpHrIcNnqFak44UNwpH`)
- **VaultShield Pro Team — `$49` One-Time (`VSHIELD-TEAM-...` · 10 seats):** [Buy Pro Team ($49) via Polar.sh](https://buy.polar.sh/polar_cl_soDAz1LrPLMdegwSv8tk5uU4MRdhrdRj1s2LY0YdeAe) (`https://buy.polar.sh/polar_cl_soDAz1LrPLMdegwSv8tk5uU4MRdhrdRj1s2LY0YdeAe`)

Pro licenses (`VSHIELD-...` for Solo, `VSHIELD-TEAM-...` for Team) are fulfilled by **Polar.sh (Merchant of Record)** with global VAT/GST invoicing and validated fail-closed only when you explicitly enter a key in Settings. For team procurement or support, visit [VeriStack Studio](https://ngrey9.github.io/veristack-studio/#contact) or email `nguyennhanqng123@gmail.com`.

---

## Installation

### Obsidian Plugin (Manual or GitHub Release)

1. Download `main.js`, `manifest.json`, and `styles.css` from the exact GitHub Release tag **`1.0.0`** (no `v` prefix, per Obsidian Community Plugin requirements).
2. Copy all three files into `<your-vault>/.obsidian/plugins/vaultshield-redactor/`.
3. Enable **VaultShield Redactor** under **Settings -> Community plugins**.

### Companion CLI for `obsidian-git` Pre-Commit Hook

```bash
# Build locally (Node 24+, zero external runtime deps)
npm ci
npm run build

# Scan an Obsidian vault (exits 0 if clean, 2 if findings detected)
node dist/src/cli.js scan ./path/to/vault --format md

# Generate SARIF 2.1.0 for GitHub Code Scanning / CI
node dist/src/cli.js scan ./path/to/vault --format sarif --output vaultshield.sarif.json

# Allowlist templates and block only high/critical leaks
node dist/src/cli.js scan ./path/to/vault --allowlist "templates/**" --fail-on high
```

Example `.git/hooks/pre-commit` for `obsidian-git` vaults:

```sh
#!/bin/sh
vaultshield scan . --format md --fail-on medium
status=$?
if [ "$status" -eq 2 ]; then
  echo "VaultShield blocked commit: redact or mark false positives with vaultshield-ignore-line."
  exit 1
fi
exit "$status"
```

---

## Development, Release Packaging & Verification

```bash
npm ci              # Clean deterministic devDependencies install (Node 24+)
npm run typecheck   # Strict TypeScript check (ES2022 / NodeNext)
npm run build       # Compiles dist/, bundles main.js & docs/app.js, stages dist/release-1.0.0/ + SHA256SUMS.txt
npm test            # Full unit, adversarial, CLI exit-code, SARIF, governance & Obsidian Review checks
```

Running `npm run build` automatically prepares the exact GitHub Release upload directory at `dist/release-1.0.0/` containing `main.js`, `manifest.json`, `styles.css`, and `SHA256SUMS.txt`. See [OBSIDIAN_SUBMISSION_CHECKLIST.md](./OBSIDIAN_SUBMISSION_CHECKLIST.md) for the exact `obsidianmd/obsidian-releases` review checklist and PR entry.

---

## Privacy & Security Architecture

- **Zero external runtime dependencies** (`"dependencies": {}`).
- **Zero raw HTML DOM injection sinks or dynamic code evaluation** — strictly uses Obsidian's safe DOM helpers (`createEl`, `createDiv`, `createSpan`, `Setting`, and `textContent`).
- **Desktop & Mobile safe (`isDesktopOnly: false`)** — `main.js` is bundled for the browser runtime with zero `node:*` imports and zero raw `fetch()` calls.
- **Zero telemetry** — no analytics, no remote code loading, and zero network calls unless you explicitly validate an opt-in Polar.sh Pro key via Obsidian's `requestUrl`.

See [SECURITY.md](./SECURITY.md) for private vulnerability reporting and [CONTRIBUTING.md](./CONTRIBUTING.md) for contribution guidelines.

---

## AI-Assisted Development Disclosure

Portions of VaultShield's test fixtures, documentation, and TypeScript scaffolding were drafted with AI assistance and manually reviewed, typechecked, security-audited, and verified end-to-end by the maintainer.

License: [MIT](./LICENSE) (Free Core). Author: [Nguyen Thanh Nhan (VeriStack Studio)](https://ngrey9.github.io/veristack-studio/).
