# Obsidian Community Plugins Submission Checklist (`obsidianmd/obsidian-releases`)

This checklist tracks 100% compliance with official **Obsidian Community Plugin Guidelines** and the automated **Obsidian Plugin Review Bot** for **`vaultshield-redactor`** (`1.0.0`).

---

## 1. Manifest & Versioning Schema

- [x] `manifest.json` present at repository root with exact official fields:
  - `id`: `"vaultshield-redactor"` (lowercase, alphanumeric + hyphens, does not contain `"obsidian"`).
  - `name`: `"VaultShield Redactor"` (does not start/end with `"Obsidian"`).
  - `version`: `"1.0.0"` (strict SemVer, matches `package.json` and GitHub Release tag `1.0.0` without leading `v`).
  - `minAppVersion`: `"1.5.0"`.
  - `description`: Concise, <= 250 characters, ends with `.`, does not begin with `"This plugin..."`.
  - `author`: `"Nguyen Thanh Nhan (VeriStack Studio)"`.
  - `authorUrl`: `"https://ngrey9.github.io/veristack-studio/"`.
  - `fundingUrl`: `"https://ngrey9.github.io/veristack-studio/#contact"`.
  - `isDesktopOnly`: `false`.
- [x] `versions.json` present at repository root mapping `"1.0.0": "1.5.0"`.
- [x] `LICENSE` file (`MIT`) present at repository root.

## 2. Release Assets & Packaging

- [x] `npm run build` generates reproducible root `main.js` (CommonJS browser bundle with `obsidian` marked external) and stages `dist/release-1.0.0/{main.js,manifest.json,styles.css,SHA256SUMS.txt}`.
- [x] Root `styles.css` is present and all selectors are strictly scoped to `.vaultshield-*` using Obsidian CSS variables (zero global overrides).
- [ ] On GitHub Release creation in `NGrey9/obsidian-vaultshield`, publish tag **`1.0.0`** (exact match to `manifest.json.version` — **no `v` prefix**) and attach the three staged assets from `dist/release-1.0.0/`:
  1. `main.js`
  2. `manifest.json`
  3. `styles.css`
  *(Optional verification file: `SHA256SUMS.txt`.)*

## 3. Obsidian Plugin Review Bot Static & Security Rules

- [x] **Zero unsafe HTML DOM injection sinks** across `src/`, bundled `main.js`, and `docs/`. All UI elements use Obsidian's safe DOM helpers (`createEl`, `createDiv`, `createSpan`, `Setting`, and `textContent`).
- [x] **Zero dynamic code evaluation** (`Function` constructor or runtime code execution) anywhere in source or bundles.
- [x] **Zero Node-only built-ins (`node:fs`, `node:path`, `node:crypto`, `child_process`, `os`) in `main.js`** — enforced at build time by `esbuild` `platform: 'browser'` and build safety gates, guaranteeing genuine Desktop, iOS & Android compatibility (`isDesktopOnly: false`).
- [x] **Uses Obsidian's `requestUrl` exclusively** (zero raw `fetch()` calls in `main.js`) for opt-in Polar.sh Pro license key validation.
- [x] **Zero unsolicited network calls & zero telemetry** — Free Core operates 100% offline with zero HTTP calls; Polar.sh validation fires only when the user enters a license key and triggers validation or a Pro action.
- [x] **Vault file API compliance** — uses `this.app.vault.getMarkdownFiles()`, `cachedRead()`, `getAbstractFileByPath()`, `modify()`, and `create()` instead of raw `vault.adapter.write()`.
- [x] **Settings UI guidelines** — uses `new Setting(containerEl).setName(...).setHeading()` rather than raw `h2`/`h3` tags, and uses sentence case across settings and commands.
- [x] **Command naming guidelines** — command display names omit the plugin name (Obsidian prefixes plugin commands automatically).
- [x] **Resource lifecycle cleanup** — workspace listeners registered via `this.registerEvent(...)` and caches cleared in `onunload()`. Status bar creation guarded by `Platform.isDesktop`.
- [x] **Zero debug `console.log` spam** in `src/main.ts`, `src/settings.ts`, and `src/ui/audit-modal.ts`.

## 4. Automated Verification Gate (Run Locally Before PR)

- [x] `npm ci` — clean deterministic install under Node 24.
- [x] `npm run typecheck` — 0 TypeScript errors.
- [x] `npm run build` — generates clean `main.js`, `docs/app.js`, and `dist/release-1.0.0/{main.js,manifest.json,styles.css,SHA256SUMS.txt}` with built-in security gates.
- [x] `npm test` — passes 100% of unit, adversarial, CLI exit-code, SARIF 2.1.0, Polar.sh fail-closed, docs/governance, and Obsidian Review Bot static + runtime smoke checks.

## 5. `obsidianmd/obsidian-releases` Pull Request Entry

Append the following JSON entry to `community-plugins.json` once `https://github.com/NGrey9/obsidian-vaultshield` and GitHub Release tag `1.0.0` are published:

```json
{
  "id": "vaultshield-redactor",
  "name": "VaultShield Redactor",
  "author": "Nguyen Thanh Nhan (VeriStack Studio)",
  "description": "Local-first secret, PII, and AI-prompt redaction guard for notes before Git sync, publishing, or LLM sharing.",
  "repo": "NGrey9/obsidian-vaultshield"
}
```
