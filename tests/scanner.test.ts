import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { scanMarkdown } from '../src/core/scanner.js';
import {
  isSafeCustomRegex,
  isValidIban,
  isValidJwt,
  isValidLuhnCard,
} from '../src/core/validators.js';

// Runtime fixture builders so ZERO literal secret tokens exist in source/test files (0 GH013)
function makeJwt(
  headerObj: Record<string, unknown> = { alg: 'HS256', typ: 'JWT' },
  payloadObj: Record<string, unknown> = { sub: 'usr_1234', scope: 'vault' },
): string {
  const b64u = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  const sig = ['k9M2pQ5rS8tU1vW4', 'xY7zA0bC3dE6fG9h'].join('');
  return [b64u(headerObj), b64u(payloadObj), sig].join('.');
}

function makeOpenAiKey(): string {
  return ['sk', 'proj', '9xK2mP7qR4sT8vW1yZ3bC6eF0hJ5nL8q'].join('-');
}

function makeAnthropicKey(): string {
  return ['sk', 'ant', 'api03', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6'].join('-');
}

function makeAwsKey(): string {
  return ['AKIA', 'IOSFODNN7', 'TST991A'].join('');
}

function makeGitHubPat(): string {
  return ['ghp', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'].join('_');
}

function makeStripeKey(): string {
  return ['sk', 'live', '99887766554433221100AaBbCcDd'].join('_');
}

function makePemBlock(): string {
  return [
    ['-----BEGIN ', 'RSA PRIVATE KEY-----'].join(''),
    'MIIEowIBAAKCAQEAsyntheticTestPayloadLineOne00112233445566778899',
    'AABBCCDDEEFFsyntheticTestPayloadLineTwo99887766554433221100AA',
    ['-----END ', 'RSA PRIVATE KEY-----'].join(''),
  ].join('\n');
}

describe('Validators — Luhn, MOD-97 IBAN, JWT & Custom ReDoS Safety', () => {
  it('validates real Luhn cards and rejects bad checksums, dates, and sequences', () => {
    const validVisa = ['4532', '0151', '1283', '0366'].join('-');
    const invalidVisa = ['4532', '0151', '1283', '0367'].join('-');
    const validAmex = ['3782', '822463', '10005'].join(' ');

    assert.equal(isValidLuhnCard(validVisa), true);
    assert.equal(isValidLuhnCard(validAmex), true);
    assert.equal(isValidLuhnCard(invalidVisa), false);
    assert.equal(isValidLuhnCard('0000-0000-0000-0000'), false);
    assert.equal(isValidLuhnCard('1234-5678-9012-3456'), false);
    assert.equal(isValidLuhnCard('2026-12-26'), false);
  });

  it('validates ISO 13616 MOD-97 IBANs and rejects corrupted check digits or wrong lengths', () => {
    assert.equal(isValidIban('DE89 3704 0044 0532 0130 00'), true);
    assert.equal(isValidIban('GB29 NWBK 6016 1331 9268 19'), true);
    assert.equal(isValidIban('DE88 3704 0044 0532 0130 00'), false);
    assert.equal(isValidIban('DE89 3704 0044'), false);
    assert.equal(isValidIban('ZZ99 1234 5678 9012 3456'), false);
  });

  it('validates structurally valid JWTs and rejects random dotted strings', () => {
    assert.equal(isValidJwt(makeJwt()), true);
    assert.equal(isValidJwt('eyJnotjson.eyJnotjson.abcdefghij'), false);
    assert.equal(isValidJwt('foo.bar.baz'), false);
  });

  it('blocks catastrophic ReDoS patterns in custom regex rules', () => {
    assert.equal(isSafeCustomRegex('(a+)+$').safe, false);
    assert.equal(isSafeCustomRegex('(foo|bar)+').safe, false);
    assert.equal(isSafeCustomRegex('').safe, false);
    assert.equal(isSafeCustomRegex('a'.repeat(300)).safe, false);
    assert.equal(isSafeCustomRegex('ACME_[A-Z0-9]{12}').safe, true);
  });
});

describe('Scanner — Obsidian Markdown Context Awareness', () => {
  it('detects secrets across frontmatter, fenced code, inline code, callouts, and URL queries', () => {
    const openAi = makeOpenAiKey();
    const anthropic = makeAnthropicKey();
    const aws = makeAwsKey();
    const gh = makeGitHubPat();
    const stripe = makeStripeKey();
    const jwt = makeJwt();
    const dbUri = [
      'postgresql://',
      'ops_admin',
      ':',
      ['Str0ng', 'DbP4ss', '2026!'].join('_'),
      '@db.acme.internal:5432/prod',
    ].join('');
    const basicCred = Buffer.from('deploy_bot:S3cr3tPass998', 'utf8').toString('base64');
    const bearerTok = ['vsh_bearer_', '9A7bC3dE5fG2hJ8kL4mN6pQ1'].join('');
    const urlSecret = ['qtok', '9981726354abcdef'].join('_');
    const fmSecret = ['whs', '9f8e7d6c5b4a3210'].join('_');
    const pem = makePemBlock();

    const md = [
      '---',
      'title: Production Secrets Note',
      `webhook_secret: "${fmSecret}"`,
      '---',
      '',
      '# Notes for [[Infra Runbook]]',
      '',
      '> [!warning] Sensitive callout',
      `> Endpoint: https://api.acme.dev/v1/export?api_key=${urlSecret}&format=json`,
      `> Inline token: \`${stripe}\``,
      '',
      '```env',
      `OPENAI_API_KEY=${openAi}`,
      `ANTHROPIC_API_KEY=${anthropic}`,
      `AWS_ACCESS_KEY_ID=${aws}`,
      `GITHUB_TOKEN=${gh}`,
      `DATABASE_URL=${dbUri}`,
      `SESSION_JWT=${jwt}`,
      '```',
      '',
      `Authorization: Bearer ${bearerTok}`,
      `Authorization: Basic ${basicCred}`,
      '',
      '```pem',
      pem,
      '```',
    ].join('\n');

    const res = scanMarkdown(md, { filePath: 'ops/runbook.md' });

    const byCat = res.stats.byCategory;
    assert.equal(byCat.generic_secret, 1);
    assert.equal(byCat.url_secret, 1);
    assert.equal(byCat.api_key, 5);
    assert.equal(byCat.db_uri, 1);
    assert.equal(byCat.jwt, 1);
    assert.equal(byCat.auth_header, 2);
    assert.equal(byCat.private_key, 1);

    const fmFinding = res.findings.find((f) => f.category === 'generic_secret');
    assert.equal(fmFinding?.context, 'frontmatter');
    assert.equal(fmFinding?.contextDetail, 'webhook_secret');
    assert.equal(fmFinding?.line, 3);

    const urlFinding = res.findings.find((f) => f.category === 'url_secret');
    assert.equal(urlFinding?.context, 'url_query');
    assert.equal(urlFinding?.contextDetail, 'api_key');
    assert.equal(urlFinding?.match, urlSecret);

    const inlineFinding = res.findings.find((f) => f.match === stripe);
    assert.equal(inlineFinding?.context, 'inline_code');

    const codeFinding = res.findings.find((f) => f.match === openAi);
    assert.equal(codeFinding?.context, 'code_block');
    assert.equal(codeFinding?.contextDetail, 'env');

    const pemFinding = res.findings.find((f) => f.category === 'private_key');
    assert.ok(pemFinding);
    assert.ok(pemFinding.endLine > pemFinding.line);
  });

  it('detects Luhn CC, MOD-97 IBAN, real email & phone while avoiding false positives', () => {
    const card = ['4532', '0151', '1283', '0366'].join('-');
    const iban = 'DE89 3704 0044 0532 0130 00';
    const realEmail = ['elena.vance', 'acme-research.io'].join('@');
    const realPhone = '+1-415-890-2341';

    const md = [
      '---',
      'created: 2026-12-26T08:20:41Z',
      'uuid: 550e8400-e29b-41d4-a716-446655440000',
      'version: v1.5.0',
      '---',
      '',
      '# Safe Content & Real PII',
      '- Wikilink date: [[2026-12-26 Daily Note]]',
      '- Image embed: ![[hero-banner@2x.png]]',
      '- RFC 2606 example email: alice@example.com',
      '- Fictional 555 number: (415) 555-0199',
      '- Placeholder env: `API_KEY=${OPENAI_API_KEY}`',
      '- IPv4 address: 192.168.10.24',
      '- Bad Luhn digits: 4532-0151-1283-0367',
      '- Bad IBAN: DE88 3704 0044 0532 0130 00',
      '',
      `Customer email: ${realEmail}`,
      `Customer phone: ${realPhone}`,
      `Card on file: ${card}`,
      `Wire IBAN: ${iban}`,
    ].join('\n');

    const res = scanMarkdown(md, { filePath: 'crm/client.md' });
    assert.equal(res.findings.length, 4);
    assert.deepEqual(
      res.findings.map((f) => f.category).sort(),
      ['credit_card', 'email', 'iban', 'phone'],
    );
  });

  it('honors vaultshield-ignore-line, ignore-next-line, ignore-start/end, and path allowlists', () => {
    const email1 = ['one', 'acme-research.io'].join('@');
    const email2 = ['two', 'acme-research.io'].join('@');
    const email3 = ['three', 'acme-research.io'].join('@');
    const email4 = ['four', 'acme-research.io'].join('@');
    const aws = makeAwsKey();

    const md = [
      `Ignored inline: ${email1} <!-- vaultshield-ignore-line -->`,
      '%% vaultshield-ignore-next-line %%',
      `Ignored next line: ${email2}`,
      '# vaultshield-ignore-start',
      `Inside block: ${email3}`,
      '# vaultshield-ignore-end',
      `Rule scoped ignore: ${email4} and ${aws} <!-- vaultshield-ignore-line:email -->`,
    ].join('\n');

    const res = scanMarkdown(md, { filePath: 'notes/test.md' });
    // Only AWS key on last line should remain; all 4 emails ignored
    assert.equal(res.findings.length, 1);
    assert.equal(res.findings[0]?.category, 'api_key');

    const skipped = scanMarkdown(md, {
      filePath: 'templates/weekly/note.md',
      allowlistPaths: ['templates/**'],
    });
    assert.equal(skipped.skippedReason, 'allowlisted_path');
    assert.equal(skipped.findings.length, 0);
  });

  it('gates custom regex rules fail-closed unless proUnlocked is true', () => {
    const token = ['ACME', 'INTERNAL', '998877665544'].join('_');
    const md = `Internal credential: ${token}`;
    const customRules = [
      {
        id: 'VS-CUSTOM-ACME',
        name: 'Acme Internal Token',
        pattern: 'ACME_INTERNAL_[0-9]{12}',
        severity: 'critical' as const,
        placeholder: 'ACME_TOKEN',
      },
    ];

    const freeScan = scanMarkdown(md, { customRules, proUnlocked: false });
    assert.equal(freeScan.findings.length, 0);

    const proScan = scanMarkdown(md, { customRules, proUnlocked: true });
    assert.equal(proScan.findings.length, 1);
    assert.equal(proScan.findings[0]?.ruleId, 'VS-CUSTOM-ACME');
    assert.equal(proScan.findings[0]?.placeholderTag, 'ACME_TOKEN');
  });

  it('handles Vietnamese UTF-16 text, multiple secrets on one line, unclosed frontmatter, and ReDoS stress safely', () => {
    const email = ['nhan.dev', 'veristack-demo.io'].join('@');
    const phone = '+84 912 345 678';
    const aws = makeAwsKey();

    // Unclosed frontmatter '---' must not swallow entire note as frontmatter
    const unclosed = `---\nGhi chú khách hàng: ${email} | SĐT: ${phone} | Key: ${aws}\n`;
    const res = scanMarkdown(unclosed, { filePath: 'vn-note.md' });
    assert.equal(res.findings.length, 3);
    assert.equal(res.findings[0]?.context, 'prose');
    assert.equal(res.findings[0]?.line, 2);
    assert.equal(res.findings[1]?.line, 2);
    assert.equal(res.findings[2]?.line, 2);

    // Performance / linear-time anti-ReDoS stress on 60KB adversarial noise
    const adversarial = [
      'a'.repeat(15_000),
      '1234-'.repeat(3_000),
      'Bearer ' + 'x'.repeat(2_000),
      'https://example.org/?a=1&' + 'k=v&'.repeat(1_000),
      '```env\n' + 'NOT_SECRET=' + 'z'.repeat(5_000) + '\n```',
    ].join('\n');
    const t0 = performance.now();
    const stressRes = scanMarkdown(adversarial);
    const elapsedMs = performance.now() - t0;
    assert.equal(stressRes.findings.length, 0);
    assert.ok(elapsedMs < 500, `Expected linear scan < 500ms, got ${elapsedMs}ms`);
  });
});
