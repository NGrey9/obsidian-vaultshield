# Security Policy

## Supported Versions

Security updates are maintained for the active `1.x` release line:

| Version | Supported |
| :--- | :---: |
| `1.0.x` | Yes |
| `< 1.0.0` | No |

## Reporting a Vulnerability

Please **do not** disclose security vulnerabilities publicly in GitHub Issues, Discussions, or Pull Requests before coordinated triage is complete.

Report vulnerabilities privately through either channel:

1. **GitHub Private Vulnerability Reporting (Preferred):**
   [https://github.com/NGrey9/obsidian-vaultshield/security/advisories/new](https://github.com/NGrey9/obsidian-vaultshield/security/advisories/new)
2. **Direct Maintainer Security Email:**
   `nguyennhanqng123@gmail.com` (subject prefix: `[VaultShield Security]`)

Please include:
- Affected component (`src/core/`, `src/main.ts`, `src/ui/`, `src/cli.ts`, `main.js`, or `docs/`) and version/commit SHA.
- Minimal sanitized reproduction Markdown snippet and observed vs. expected behavior (never send real production credentials).
- Potential security impact (e.g., ReDoS / catastrophic backtracking in scanner or custom regex validator, DOM XSS sink, raw secret leakage into audit/SARIF reports, or license fail-open bypass).

## Response & Remediation SLA

- **Initial Acknowledgement:** Within **48 hours** of receipt.
- **Triage & Severity Classification:** Within **5 business days**, with reproducibility confirmation and target patch milestone.
- **Critical Issues:** Priority patch coordination within **24–72 hours**.
- **Coordinated Disclosure Window:** **90 calendar days** from initial report, or earlier upon mutual agreement once a verified patch and regression test are published.

## Security Architecture & Tested Invariants

VaultShield enforces the following security invariants verified in `scripts/build.mjs` and `tests/`:

- **100% Local-First Processing & Zero Telemetry:** All note scanning, redaction, pseudonymization, and SARIF/Markdown/JSON audit generation run strictly on-device with zero external runtime dependencies (`"dependencies": {}`).
- **Opt-In, Fail-Closed Pro License Validation (`src/core/polar-license.ts`):** When no Pro key is entered, the plugin makes zero network requests. When a user explicitly validates a Polar.sh key, `src/main.ts` uses Obsidian's `requestUrl` exclusively (zero raw `fetch()` calls in `main.js`) and sends only the license key, organization ID, and optional activation ID — never note content or paths. Any error, mismatch, expiry, or revocation fails closed to Free Core.
- **Zero Unsafe DOM Injection Sinks & Zero Dynamic Evaluation:** Build gates reject unsafe HTML assignment sinks, `document.write`, dynamic evaluation, and Node-only built-in imports in `main.js` and `docs/app.js`.
- **Masked Audit Outputs:** Markdown, JSON, and SARIF 2.1.0 audit exports emit only masked previews (`ab12***9z8y`) and never serialize raw detected secret values.
- **ReDoS Defense (`src/core/validators.ts`):** User-supplied Pro custom regex rules are length-capped (256 chars) and screened against nested quantifiers and quantified alternation groups before compilation.
