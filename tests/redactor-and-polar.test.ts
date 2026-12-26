import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  inferTierFromLicenseKey,
  isFeatureUnlocked,
  PolarLicenseGate,
  ProFeatureRequiredError,
  VERISTACK_POLAR_ORG_ID,
} from '../src/core/polar-license.js';
import {
  auditVaultDocuments,
  buildSarifObject,
  exportVaultAuditReportPro,
  formatJsonReport,
  formatMarkdownReport,
  PseudonymSession,
  redactForAi,
  redactMarkdown,
} from '../src/core/redactor.js';

function makeOpenAiKey(suffix: string): string {
  return ['sk', 'proj', suffix].join('-');
}

describe('Redactor — 3 Safe Modes, Overlap Resolution & Adversarial Inputs', () => {
  it('Mode 1: redactForAi sanitizes cleanly without mutating source and preserves URL structure', () => {
    const key = makeOpenAiKey('9xK2mP7qR4sT8vW1yZ3bC6eF0hJ5nL8q');
    const urlTok = ['tok', 'secret', '998877665544'].join('_');
    const raw = [
      '# Debug Note',
      `Key: ${key}`,
      `URL: https://api.acme.dev/v1/items?api_key=${urlTok}&page=2`,
    ].join('\n');

    const res = redactForAi(raw, { includeAiBanner: true });
    assert.equal(res.originalChanged, true);
    assert.equal(res.findings.length, 2);
    assert.ok(res.redactedText.startsWith('<!-- VaultShield: 2 sensitive item(s)'));
    assert.ok(res.redactedText.includes('[REDACTED:OPENAI_KEY]'));
    assert.ok(
      res.redactedText.includes(
        'https://api.acme.dev/v1/items?api_key=[REDACTED:URL_SECRET]&page=2',
      ),
    );
    assert.equal(res.redactedText.includes(key), false);
    assert.equal(res.redactedText.includes(urlTok), false);
  });

  it('Mode 2: redactMarkdown Free works offline; pseudonymize is fail-closed without Pro and deterministic with Pro', () => {
    const emailA = ['alice.smith', 'acme-corp.io'].join('@');
    const emailB = ['bob.jones', 'acme-corp.io'].join('@');
    const keyA = makeOpenAiKey('Alpha111222333444555666777888999');

    const note = [
      `Owner: ${emailA}`,
      `Key: ${keyA}`,
      `Reviewer: ${emailB}`,
      `CC Owner again: ${emailA}`,
    ].join('\n');

    // Free Core deterministic redact
    const freeRes = redactMarkdown(note, { mode: 'redact' });
    assert.equal(freeRes.findings.length, 4);
    assert.ok(freeRes.redactedText.includes('[REDACTED:EMAIL]'));
    assert.ok(freeRes.redactedText.includes('[REDACTED:OPENAI_KEY]'));

    // Pro Pseudonymize must fail-closed when unlicensed
    assert.throws(
      () => redactMarkdown(note, { mode: 'pseudonymize', proUnlocked: false }),
      ProFeatureRequiredError,
    );

    // Pro Pseudonymize preserves entity identity deterministically
    const session = new PseudonymSession();
    const proRes = redactMarkdown(note, {
      mode: 'pseudonymize',
      proUnlocked: true,
      session,
    });
    assert.ok(proRes.redactedText.includes('Owner: [EMAIL_1]'));
    assert.ok(proRes.redactedText.includes('Key: [OPENAI_KEY_1]'));
    assert.ok(proRes.redactedText.includes('Reviewer: [EMAIL_2]'));
    assert.ok(proRes.redactedText.includes('CC Owner again: [EMAIL_1]'));
    assert.equal(proRes.pseudonymMap.length, 3);
    const email1Entry = proRes.pseudonymMap.find((e) => e.token === '[EMAIL_1]');
    assert.equal(email1Entry?.occurrences, 2);
  });

  it('handles overlapping patterns (DB URI with @, URL query with API key) and CRLF line numbers accurately', () => {
    const apiKey = makeOpenAiKey('Overlap99887766554433221100AaBbCc');
    const dbUri = [
      'postgres://',
      'svc_user',
      ':',
      ['P4ssW0rd', '9911!'].join('_'),
      '@db.acme-corp.io:5432/vault',
    ].join('');
    // Windows CRLF note + XSS payload mixed with real email
    const xssNote = [
      'Line 1 safe',
      `Line 2 DB: ${dbUri}`,
      `Line 3 URL: https://api.acme-corp.io/run?token=${apiKey}`,
      `Line 4 XSS: <img src=x onerror=alert(1)> ${['sec.team', 'acme-corp.io'].join('@')}`,
    ].join('\r\n');

    const res = redactMarkdown(xssNote, { mode: 'redact' });
    // DB URI should NOT also trigger email finding on svc_user:pass@db.acme-corp.io
    // URL query param containing OpenAI key should resolve cleanly to 1 finding (OPENAI_KEY)
    assert.equal(res.findings.length, 3);
    assert.equal(res.findings[0]?.line, 2);
    assert.equal(res.findings[0]?.category, 'db_uri');
    assert.equal(res.findings[1]?.line, 3);
    assert.equal(res.findings[1]?.category, 'api_key');
    assert.equal(res.findings[2]?.line, 4);
    assert.equal(res.findings[2]?.category, 'email');
    assert.equal(res.redactedText.includes(dbUri), false);
    assert.equal(res.redactedText.includes(apiKey), false);
  });

  it('Mode 3: generates compliant SARIF 2.1.0, Markdown & JSON reports without leaking raw secrets', () => {
    const key = makeOpenAiKey('SarifTest11223344556677889900AaBb');
    const report = auditVaultDocuments([
      {
        filePath: 'projects\\alpha\\notes.md',
        content: `# Alpha\n\nAPI_KEY=${key}\n`,
      },
      {
        filePath: 'templates/blank.md',
        content: `Ignored key=${key}\n`,
      },
    ], {
      allowlistPaths: ['templates/**'],
    });

    assert.equal(report.summary.totalFilesScanned, 1);
    assert.equal(report.summary.filesSkipped, 1);
    assert.equal(report.summary.totalFindings, 1);

    const mdReport = formatMarkdownReport(report);
    const jsonReport = formatJsonReport(report);
    const sarif = buildSarifObject(report);

    // Zero raw secret leakage in any exported report format!
    assert.equal(mdReport.includes(key), false);
    assert.equal(jsonReport.includes(key), false);
    assert.equal(JSON.stringify(sarif).includes(key), false);

    // Strict SARIF 2.1.0 assertions
    assert.equal(sarif.version, '2.1.0');
    assert.equal(
      sarif.$schema,
      'https://json.schemastore.org/sarif-2.1.0.json',
    );
    assert.equal(sarif.runs.length, 1);
    const run = sarif.runs[0]!;
    assert.equal(run.tool.driver.name, 'VaultShield');
    assert.equal(run.results.length, 1);
    const r0 = run.results[0]!;
    assert.equal(r0.ruleId, 'VS-KEY-001');
    assert.ok(run.tool.driver.rules.some((rule) => rule.id === r0.ruleId));
    assert.equal(
      r0.locations[0]?.physicalLocation.artifactLocation.uri,
      'projects/alpha/notes.md',
    );
    assert.equal(r0.locations[0]?.physicalLocation.region.startLine, 3);
    assert.equal(r0.locations[0]?.physicalLocation.region.startColumn, 9);

    // Fail-closed Pro export guard
    assert.throws(
      () => exportVaultAuditReportPro(report, 'sarif', null),
      ProFeatureRequiredError,
    );
    const exported = exportVaultAuditReportPro(report, 'sarif', {
      valid: true,
      tier: 'solo',
      source: 'polar-online',
      organizationId: VERISTACK_POLAR_ORG_ID,
    });
    assert.equal(JSON.parse(exported).version, '2.1.0');
  });
});

describe('PolarLicenseGate — Fail-Closed Validation & Free Core Guarantee', () => {
  it('always allows Free Core features and blocks Pro features when unlicensed', () => {
    assert.equal(isFeatureUnlocked('scan_note', null), true);
    assert.equal(isFeatureUnlocked('copy_clean_for_ai', null), true);
    assert.equal(isFeatureUnlocked('single_note_redact', null), true);

    assert.equal(isFeatureUnlocked('custom_regex_ruleset', null), false);
    assert.equal(isFeatureUnlocked('vault_audit_export', null), false);
    assert.equal(isFeatureUnlocked('deterministic_pseudonym_map', null), false);

    assert.equal(inferTierFromLicenseKey('VSHIELD-ABCD-1234-5678'), 'solo');
    assert.equal(inferTierFromLicenseKey('VSHIELD-TEAM-ABCD-1234'), 'team');
    assert.equal(inferTierFromLicenseKey('OTHER-PREFIX-1234'), 'free');
  });

  it('validates Solo & Team keys against real VeriStack Org ID and caches responses', async () => {
    let calls = 0;
    let clock = 1_000_000;
    const gate = new PolarLicenseGate({
      nowMs: () => clock,
      cacheTtlMs: 60_000,
      httpPost: async (_url, body) => {
        calls++;
        assert.equal(body.organization_id, VERISTACK_POLAR_ORG_ID);
        return {
          status: 200,
          ok: true,
          json: async () => ({
            id: 'lic_001',
            organization_id: VERISTACK_POLAR_ORG_ID,
            status: 'granted',
            expires_at: null,
          }),
        };
      },
    });

    const first = await gate.validate('VSHIELD-TEAM-9988-7766');
    assert.equal(first.valid, true);
    assert.equal(first.tier, 'team');
    assert.equal(first.source, 'polar-online');
    assert.equal(calls, 1);

    const second = await gate.validate('VSHIELD-TEAM-9988-7766');
    assert.equal(second.valid, true);
    assert.equal(second.source, 'cache');
    assert.equal(calls, 1);

    assert.equal(isFeatureUnlocked('vault_audit_export', second), true);
    assert.equal(isFeatureUnlocked('custom_regex_ruleset', second), true);
    assert.equal(isFeatureUnlocked('deterministic_pseudonym_map', second), true);

    // Advance past TTL -> revalidates
    clock += 120_000;
    const third = await gate.validate('VSHIELD-TEAM-9988-7766');
    assert.equal(third.source, 'polar-online');
    assert.equal(calls, 2);
  });

  it('fails closed on missing key, bad prefix, org mismatch, revoked, expired, and network errors', async () => {
    const missingGate = new PolarLicenseGate();
    const missing = await missingGate.validate('');
    assert.equal(missing.valid, false);
    assert.equal(missing.reason, 'missing_key');

    const badPrefix = await missingGate.validate('RANDOM-1234-5678');
    assert.equal(badPrefix.valid, false);
    assert.equal(badPrefix.reason, 'invalid_prefix');

    const badFormat = await missingGate.validate('VSHIELD-12');
    assert.equal(badFormat.valid, false);
    assert.equal(badFormat.reason, 'invalid_format');

    const orgMismatchGate = new PolarLicenseGate({
      httpPost: async () => ({
        status: 200,
        ok: true,
        json: async () => ({
          id: 'lic_bad',
          organization_id: '00000000-0000-0000-0000-000000000000',
          status: 'granted',
        }),
      }),
    });
    const mismatch = await orgMismatchGate.validate('VSHIELD-ABCD-1234-9999');
    assert.equal(mismatch.valid, false);
    assert.equal(mismatch.reason, 'org_mismatch');

    const revokedGate = new PolarLicenseGate({
      httpPost: async () => ({
        status: 200,
        ok: true,
        json: async () => ({
          id: 'lic_rev',
          organization_id: VERISTACK_POLAR_ORG_ID,
          status: 'revoked',
        }),
      }),
    });
    const revoked = await revokedGate.validate('VSHIELD-ABCD-1234-9999');
    assert.equal(revoked.valid, false);
    assert.equal(revoked.reason, 'license_revoked');

    const expiredGate = new PolarLicenseGate({
      nowMs: () => Date.parse('2026-12-26T10:00:00Z'),
      httpPost: async () => ({
        status: 200,
        ok: true,
        json: async () => ({
          id: 'lic_exp',
          organization_id: VERISTACK_POLAR_ORG_ID,
          status: 'granted',
          expires_at: '2026-12-25T00:00:00Z',
        }),
      }),
    });
    const expired = await expiredGate.validate('VSHIELD-ABCD-1234-9999');
    assert.equal(expired.valid, false);
    assert.equal(expired.reason, 'license_expired');

    const offlineGate = new PolarLicenseGate({
      httpPost: async () => {
        throw new Error('ECONNREFUSED');
      },
    });
    const netErr = await offlineGate.validate('VSHIELD-ABCD-1234-9999');
    assert.equal(netErr.valid, false);
    assert.equal(netErr.reason, 'network_error');
  });
});
