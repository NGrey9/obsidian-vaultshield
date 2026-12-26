import {
  auditVaultDocuments,
  formatSarifReport,
  PseudonymSession,
  redactForAi,
  redactMarkdown,
} from '../core/redactor.js';
import { scanMarkdown, type ScanFinding } from '../core/scanner.js';

type DemoMode = 'ai-redact' | 'pseudonymize' | 'sarif';

// Build synthetic demo fixtures at runtime so zero secret-like literals exist in source or bundle
function buildJwtFixture(): string {
  const header = btoa('{"alg":"HS256","typ":"JWT"}')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  const payload = btoa('{"sub":"usr_8842","role":"vault_sync","iat":1766737200}')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  const sig = ['d9K2mP7qR4sT8vW1', 'xY3zA6bC9eF2hJ5k'].join('');
  return [header, payload, sig].join('.');
}

function buildDemoSamples(): Record<string, string> {
  const fakeOpenAi = ['sk', 'proj', 'VaultDemo9xK2mP7qR4sT8vW1yZ3bC6eF'].join('-');
  const fakeAws = ['AKIA', 'IOSFODNN7', 'VS9988A'].join('');
  const fakeUrlTok = ['tok', 'live', '9981726354abcdef'].join('_');
  const fakeDbUri = [
    'postgresql://',
    'vault_admin',
    ':',
    ['Pr0d', 'Vault', '9941!'].join('_'),
    '@db.internal.acme.dev:5432/knowledge_base',
  ].join('');
  const fakeBearer = ['vsh_session_', '9A7bC3dE5fG2hJ8kL4mN6pQ1rS'].join('');
  const fakePem = [
    ['-----BEGIN ', 'RSA PRIVATE KEY-----'].join(''),
    'MIIEowIBAAKCAQEA7V9syntheticDemoPayloadOnlyNotARealKey0011223344',
    '5566778899AABBCCDDEEFFsyntheticBlockLineTwoForParserDemo99887766',
    ['-----END ', 'RSA PRIVATE KEY-----'].join(''),
  ].join('\n');
  const fakeCard = ['4532', '0151', '1283', '0366'].join('-');
  const fakeIban = ['DE89', '3704', '0044', '0532', '0130', '00'].join(' ');
  const fakeEmail = ['elena.vance', 'acme-research.io'].join('@');
  const fakePhone = ['+1', '415', '890', '2341'].join('-');
  const fakeJwt = buildJwtFixture();

  return {
    ai: [
      '---',
      'title: LLM Architecture Notes',
      'updated: 2026-12-26',
      `webhook_secret: ${['whs', '9f8e7d6c5b4a3210'].join('_')}`,
      '---',
      '',
      '# AI Prompt Draft — [[System Architecture]]',
      '',
      '> [!warning] Before pasting to Claude or ChatGPT',
      `> Debug endpoint: https://api.acme-research.io/v2/sync?api_key=${fakeUrlTok}&limit=25`,
      '',
      '```env',
      `OPENAI_API_KEY=${fakeOpenAi}`,
      `AWS_ACCESS_KEY_ID=${fakeAws}`,
      `SESSION_JWT=${fakeJwt}`,
      '```',
      '',
      `Contact owner ${fakeEmail} if sync fails.`,
    ].join('\n'),

    git: [
      '---',
      'title: Production Migration Checklist',
      'tags: [ops, obsidian-git]',
      '---',
      '',
      '# Pre-Git Runbook',
      '',
      '```bash',
      `export DATABASE_URL="${fakeDbUri}"`,
      `curl -H "Authorization: Bearer ${fakeBearer}" https://ops.acme-research.io/health`,
      '```',
      '',
      '```pem',
      fakePem,
      '```',
    ].join('\n'),

    crm: [
      '# Enterprise Client Onboarding — [[Acme Research]]',
      '',
      `- Primary contact: ${fakeEmail}`,
      `- Direct phone: ${fakePhone}`,
      `- Billing card on file: ${fakeCard}`,
      `- SEPA settlement IBAN: ${fakeIban}`,
      `- Follow-up email again: ${fakeEmail}`,
      '',
      '<!-- Intentionally ignored sample line below -->',
      `Internal test mailbox: ${['qa.alert', 'acme-research.io'].join('@')} <!-- vaultshield-ignore-line -->`,
    ].join('\n'),

    fp: [
      '---',
      'created: 2026-12-26T08:30:00Z',
      'note_id: 550e8400-e29b-41d4-a716-446655440000',
      'release: v1.5.0',
      '---',
      '',
      '# False-Positive Stress Test',
      '',
      '- Linked diagram embed: ![[architecture-diagram@2x.png]]',
      '- Wikilink note: [[2026-12-26 Daily Review]]',
      '- RFC 2606 example email: alice@example.com',
      '- Fictional 555 number: (415) 555-0199',
      '- Placeholder env var: `API_KEY=${OPENAI_API_KEY}`',
      '- Safe IPv4 address: 192.168.10.24',
      `- Ignored real email: ${fakeEmail} %% vaultshield-ignore-line %%`,
    ].join('\n'),
  };
}

function createBadge(text: string, className: string): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = className;
  el.textContent = text;
  return el;
}

function clearElement(el: HTMLElement): void {
  while (el.firstChild) {
    el.removeChild(el.firstChild);
  }
}

function initDemo(): void {
  const inputEl = document.getElementById('demo-input') as HTMLTextAreaElement | null;
  const outputEl = document.getElementById('demo-output') as HTMLElement | null;
  const findingsBody = document.getElementById('demo-findings-body') as HTMLElement | null;
  const emptyStateEl = document.getElementById('demo-findings-empty') as HTMLElement | null;
  const findingsTable = document.getElementById('demo-findings-table') as HTMLElement | null;
  const suppressToggle = document.getElementById('demo-suppress-examples') as HTMLInputElement | null;
  const statusRegion = document.getElementById('demo-status-region') as HTMLElement | null;

  const statTotal = document.getElementById('stat-total');
  const statCritHigh = document.getElementById('stat-crit-high');
  const statMedium = document.getElementById('stat-medium');
  const statLines = document.getElementById('stat-lines');

  const btnRun = document.getElementById('btn-run-demo');
  const btnCopy = document.getElementById('btn-copy-output');
  const btnClear = document.getElementById('btn-clear-input');

  if (!inputEl || !outputEl || !findingsBody || !suppressToggle) {
    return;
  }

  const samples = buildDemoSamples();
  let activeMode: DemoMode = 'ai-redact';
  let lastOutput = '';

  const modeButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-demo-mode]'),
  );
  const presetButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-demo-preset]'),
  );

  function setStatus(message: string): void {
    if (statusRegion) {
      statusRegion.textContent = message;
    }
  }

  function renderFindingsTable(findings: readonly ScanFinding[]): void {
    clearElement(findingsBody!);

    if (findings.length === 0) {
      if (emptyStateEl) {
        emptyStateEl.hidden = false;
      }
      if (findingsTable) {
        findingsTable.hidden = true;
      }
      return;
    }

    if (emptyStateEl) {
      emptyStateEl.hidden = true;
    }
    if (findingsTable) {
      findingsTable.hidden = false;
    }

    for (const f of findings) {
      const tr = document.createElement('tr');

      const tdLoc = document.createElement('td');
      const locCode = document.createElement('code');
      locCode.textContent = `${f.line}:${f.column}`;
      tdLoc.appendChild(locCode);
      tr.appendChild(tdLoc);

      const tdSev = document.createElement('td');
      tdSev.appendChild(
        createBadge(f.severity.toUpperCase(), `badge badge-${f.severity}`),
      );
      tr.appendChild(tdSev);

      const tdCtx = document.createElement('td');
      const ctxLabel = f.contextDetail
        ? `${f.context} (${f.contextDetail})`
        : f.context;
      tdCtx.appendChild(createBadge(ctxLabel, 'badge badge-context'));
      tr.appendChild(tdCtx);

      const tdRule = document.createElement('td');
      const strong = document.createElement('strong');
      strong.textContent = f.ruleId;
      tdRule.appendChild(strong);
      tdRule.appendChild(document.createTextNode(` · ${f.label}`));
      tr.appendChild(tdRule);

      const tdPreview = document.createElement('td');
      const prevCode = document.createElement('code');
      prevCode.textContent = f.maskedMatch;
      tdPreview.appendChild(prevCode);
      tr.appendChild(tdPreview);

      findingsBody!.appendChild(tr);
    }
  }

  function runEvaluation(): void {
    const rawText = inputEl!.value;
    const suppressExamples = suppressToggle!.checked;

    const scanRes = scanMarkdown(rawText, {
      filePath: 'demo-note.md',
      suppressHarmlessExamples: suppressExamples,
    });

    if (activeMode === 'ai-redact') {
      const res = redactForAi(rawText, {
        filePath: 'demo-note.md',
        suppressHarmlessExamples: suppressExamples,
        includeAiBanner: true,
      });
      lastOutput = res.redactedText;
    } else if (activeMode === 'pseudonymize') {
      const session = new PseudonymSession();
      const res = redactMarkdown(rawText, {
        filePath: 'demo-note.md',
        mode: 'pseudonymize',
        proUnlocked: true,
        suppressHarmlessExamples: suppressExamples,
        session,
      });
      const mapLines =
        res.pseudonymMap.length > 0
          ? [
              '',
              '---',
              '# Local Session Pseudonym Map (never uploaded)',
              ...res.pseudonymMap.map(
                (entry) =>
                  `- ${entry.token} <- ${entry.maskedOriginal} (${entry.category}, x${entry.occurrences})`,
              ),
            ].join('\n')
          : '';
      lastOutput = res.redactedText + mapLines;
    } else {
      const report = auditVaultDocuments(
        [{ filePath: 'demo-note.md', content: rawText }],
        { suppressHarmlessExamples: suppressExamples },
      );
      lastOutput = formatSarifReport(report);
    }

    outputEl!.textContent = lastOutput;

    if (statTotal) {
      statTotal.textContent = String(scanRes.stats.totalFindings);
    }
    if (statCritHigh) {
      statCritHigh.textContent = String(
        scanRes.stats.bySeverity.critical + scanRes.stats.bySeverity.high,
      );
    }
    if (statMedium) {
      statMedium.textContent = String(
        scanRes.stats.bySeverity.medium + scanRes.stats.bySeverity.low,
      );
    }
    if (statLines) {
      statLines.textContent = `${scanRes.stats.linesScanned} (${scanRes.stats.ignoredLineCount} ignored)`;
    }

    renderFindingsTable(scanRes.findings);
    setStatus(
      scanRes.findings.length === 0
        ? 'Clean local scan: 0 unignored secrets or PII found.'
        : `Detected and redacted ${scanRes.findings.length} item(s) locally in browser memory.`,
    );
  }

  for (const btn of modeButtons) {
    btn.addEventListener('click', () => {
      const nextMode = btn.dataset.demoMode as DemoMode | undefined;
      if (!nextMode) {
        return;
      }
      activeMode = nextMode;
      for (const b of modeButtons) {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
        b.classList.toggle('is-active', b === btn);
      }
      runEvaluation();
    });
  }

  for (const btn of presetButtons) {
    btn.addEventListener('click', () => {
      const key = btn.dataset.demoPreset;
      if (!key || !samples[key]) {
        return;
      }
      inputEl.value = samples[key]!;
      for (const b of presetButtons) {
        b.classList.toggle('is-active', b === btn);
      }
      runEvaluation();
    });
  }

  inputEl.addEventListener('input', runEvaluation);
  suppressToggle.addEventListener('change', runEvaluation);
  btnRun?.addEventListener('click', runEvaluation);

  btnClear?.addEventListener('click', () => {
    inputEl.value = '';
    runEvaluation();
    setStatus('Cleared input.');
  });

  btnCopy?.addEventListener('click', async () => {
    if (!lastOutput) {
      setStatus('Nothing to copy.');
      return;
    }
    try {
      await navigator.clipboard.writeText(lastOutput);
      setStatus('Copied sanitized output to clipboard.');
    } catch {
      setStatus('Clipboard write blocked by browser context; select output manually.');
    }
  });

  // Load default preset immediately on startup
  inputEl.value = samples.ai ?? '';
  runEvaluation();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initDemo);
} else {
  initDemo();
}
