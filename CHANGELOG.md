# Changelog

All notable changes to **VaultShield (`vaultshield-redactor`)** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **Obsidian Release Tagging:** GitHub Release tags match `manifest.json.version` exactly without a leading `v` (e.g., tag `1.0.0`) and attach `main.js`, `manifest.json`, and `styles.css` from `dist/release-1.0.0/`.

## [1.0.0] - 2026-12-26

### Added
- **Obsidian Community Plugin (`vaultshield-redactor`, `isDesktopOnly: false`):**
  - Supports Obsidian Desktop, iOS & Android (`minAppVersion: 1.5.0`) with zero `node:*` imports, zero raw `fetch()` calls, and strictly `.vaultshield-*` scoped `styles.css`.
  - **Mode 1 — Non-Destructive Copy for AI (Free Core):** Copies sanitized active note or selection straight to clipboard without modifying vault Markdown files.
  - **Mode 2 — In-Place Deterministic Redact & Pseudonymize:** Free Core deterministic `[REDACTED:TYPE]` redaction with confirmation modal and Undo support, plus Pro deterministic pseudonymization (`[EMAIL_1]`, `[API_KEY_1]`) with in-memory session map.
  - **Mode 3 — Vault-Wide Pre-Sync / Pre-Publish Audit:** Scans every Markdown note in the vault and presents exact `line:column` findings with jump-to-location navigation and Pro export to Markdown, JSON, and SARIF 2.1.0.
- **Obsidian-Aware Scanner & Algorithmic Validators (`src/core/`):**
  - Parses YAML frontmatter, fenced code blocks, inline code spans, `[[wikilinks]]` / `![[embeds]]`, callouts, and sensitive URL query parameters.
  - Algorithmic BIN + Luhn card check, ISO 13616 + MOD-97 IBAN check, Base64URL JWT header/payload verification, HTTP Bearer/Basic decoding, provider API keys, PEM blocks, and DB connection URIs.
  - False-positive protection for ISO dates, UUIDs, SemVer, IPv4, `@2x.png` embeds, RFC 2606 example domains, and `555-01xx` numbers, plus `vaultshield-ignore-line` / `ignore-next-line` / `ignore-start`..`end` directives and glob allowlists.
- **Companion `vaultshield` Pre-Commit CLI (`src/cli.ts`):**
  - Zero runtime dependencies (`"dependencies": {}`), `.vaultshieldignore` support, `--format md|json|sarif`, `--fail-on`, and pre-commit exit codes (`0` clean, `2` findings, `1` error).
- **Opt-In Fail-Closed Polar.sh Pro Gate (`src/core/polar-license.ts`):**
  - Validates `VSHIELD-...` (Solo) and `VSHIELD-TEAM-...` (Team) keys exclusively via Obsidian's `requestUrl` when entered by the user; fails closed on network, org mismatch, expiry, or revocation errors while preserving full Free Core offline functionality.
- **Build Pipeline, OpenSSF Governance & GitHub Pages (`scripts/build.mjs`, `docs/`, `.github/workflows/ci.yml`):**
  - Automated release staging (`dist/release-1.0.0/{main.js,manifest.json,styles.css,SHA256SUMS.txt}`) with SHA-256 manifest and bundle safety gates.
  - Zero-CDN interactive client-side Markdown redactor site in `docs/` with Privacy Policy and Terms of Service (`https://ngrey9.github.io/obsidian-vaultshield/`).
  - Cross-platform Node 24 CI workflow (`ubuntu-latest`, `windows-latest`), MIT `LICENSE`, `SECURITY.md`, `CONTRIBUTING.md`, and `OBSIDIAN_SUBMISSION_CHECKLIST.md`.
