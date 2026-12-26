# Contributing to VaultShield

Thank you for contributing to **VaultShield** (`vaultshield-redactor`) — the open-source MIT local-first secret, PII, and AI-prompt redaction guard for Obsidian and `obsidian-git`.

## Prerequisites

- **Node.js `>= 24.0.0`**
- **npm** (bundled with Node.js)
- **Git**

## Engineering Principles

1. **Zero External Runtime Dependencies:** Keep `"dependencies": {}` in `package.json` so the plugin and CLI remain minimal, auditable, and fast.
2. **Genuine Desktop & Mobile Compatibility (`isDesktopOnly: false`):** Never import `node:*` built-ins, `electron`, or raw `fetch()` into `src/main.ts`, `src/settings.ts`, `src/ui/`, or `src/core/`. Use Obsidian's `requestUrl`, `Platform.isDesktop` guards, and Vault file APIs (`getMarkdownFiles`, `cachedRead`, `modify`, `create`).
3. **Obsidian Plugin Review Bot Compliance:** Build all DOM elements with Obsidian's `createEl`, `createDiv`, `createSpan`, `Setting`, and `textContent`. Avoid raw HTML DOM injection sinks, global CSS overrides (scope all plugin rules to `.vaultshield-*`), and debug `console.log` statements.
4. **Zero Secret Literals in Tests or Demos:** Construct synthetic scanner fixtures dynamically at runtime (see `tests/scanner.test.ts` and `src/web/demo-app.ts`) so zero secret-scanning alerts fire on commits.
5. **Keep Reproducible Bundles Synchronized:** After changing `src/`, run `npm run build` so root `main.js`, `docs/app.js`, and staged `dist/release-1.0.0/` stay deterministic and aligned with `manifest.json` and `versions.json`.
6. **AI-Assisted Contributions:** AI-assisted pull requests are welcome provided you have personally reviewed every line, run the complete local verification workflow, and disclosed material AI assistance in the PR description.

## Local Verification Workflow

Run the full verification suite before opening a pull request:

```bash
npm ci
npm run typecheck
npm run build
npm test
```

## Pull Request Process

1. Fork `https://github.com/NGrey9/obsidian-vaultshield` and create a focused branch from `main`.
2. Add or update unit/adversarial tests under `tests/` for every new detector, validator, or UI behavior.
3. Ensure GitHub Actions CI passes on both `ubuntu-latest` and `windows-latest`.
4. Update `README.md`, `OBSIDIAN_SUBMISSION_CHECKLIST.md`, or `CHANGELOG.md` for user-visible changes.

## Release Tagging Note for Obsidian

Obsidian Community Plugins require GitHub Release tags to match `manifest.json.version` **exactly** without a `v` prefix (for example `1.0.0`, not `v1.0.0`), with `main.js`, `manifest.json`, and `styles.css` attached from `dist/release-<version>/`.

## Licensing

By contributing to VaultShield, you agree that your contributions will be licensed under the [MIT License](./LICENSE).

## Security Issues

Please follow [SECURITY.md](./SECURITY.md) for private vulnerability disclosures instead of opening public issues.
