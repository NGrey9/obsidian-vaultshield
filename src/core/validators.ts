// Pure zero-dependency validators (safe for Node 24, Browser, Obsidian Desktop & Mobile)

const IBAN_COUNTRY_LENGTHS: Readonly<Record<string, number>> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22,
  BH: 22, BR: 29, BY: 28, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22,
  DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FO: 18, FR: 27,
  GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28,
  IE: 22, IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20,
  LB: 28, LC: 32, LI: 21, LT: 20, LU: 20, LV: 21, LY: 25, MC: 27,
  MD: 24, ME: 22, MK: 19, MR: 27, MT: 31, MU: 30, NL: 18, NO: 15,
  PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, SA: 24,
  SC: 31, SD: 18, SE: 24, SI: 19, SK: 24, SM: 27, ST: 25, SV: 28,
  TL: 23, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20,
};

const EXAMPLE_EMAIL_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'example.edu',
  'test.local',
  'localhost',
  'invalid',
  'test.invalid',
  'sample.invalid',
]);

const PLACEHOLDER_TOKENS = [
  'example',
  'sample',
  'dummy',
  'placeholder',
  'changeme',
  'change-me',
  'change_me',
  'replace-me',
  'replace_me',
  'insert-here',
  'insert_here',
  'redacted',
  'not-a-secret',
  'not_a_secret',
  'fake-key',
  'fake_key',
  'test-only',
  ['to', 'do'].join(''),
  'none',
  'null',
  'undefined',
  'true',
  'false',
];

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ISO_DATE_RE =
  /^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

const SEMVER_RE = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value.trim());
}

export function isIsoDateOrTimestamp(value: string): boolean {
  return ISO_DATE_RE.test(value.trim());
}

export function isSemver(value: string): boolean {
  return SEMVER_RE.test(value.trim());
}

export function isIpv4(value: string): boolean {
  return IPV4_RE.test(value.trim());
}

export function shannonEntropy(input: string): number {
  if (input.length === 0) {
    return 0;
  }
  const counts = new Map<string, number>();
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  const len = input.length;
  for (const count of counts.values()) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

export function isPlaceholderValue(raw: string): boolean {
  const trimmed = raw.trim().replace(/^['"`]|['"`]$/g, '');
  if (trimmed.length === 0) {
    return true;
  }
  // Environment variable references or template placeholders
  if (
    /^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?$/.test(trimmed) ||
    /^process\.env\.[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed) ||
    /^<[^>]{1,64}>$/.test(trimmed) ||
    /^\{\{[^}]{1,64}\}\}$/.test(trimmed) ||
    /^\[REDACTED(?::[A-Z0-9_-]+)?\]$/.test(trimmed) ||
    /^\[[A-Z_]+_\d+\]$/.test(trimmed)
  ) {
    return true;
  }

  const lower = trimmed.toLowerCase();
  if (PLACEHOLDER_TOKENS.includes(lower)) {
    return true;
  }
  if (
    lower.startsWith('your-') ||
    lower.startsWith('my-fake-') ||
    lower.includes('placeholder') ||
    lower.includes('changeme') ||
    lower.includes('replace_with') ||
    lower.includes('replace-with')
  ) {
    return true;
  }

  // Repeated single character (e.g., xxxxxxxx, 00000000, ********)
  if (/^(.)\1{5,}$/.test(trimmed)) {
    return true;
  }

  return false;
}

export function isExampleEmailDomain(email: string): boolean {
  const atIdx = email.lastIndexOf('@');
  if (atIdx < 0) {
    return false;
  }
  const domain = email.slice(atIdx + 1).toLowerCase();
  if (EXAMPLE_EMAIL_DOMAINS.has(domain)) {
    return true;
  }
  return (
    domain.endsWith('.example') ||
    domain.endsWith('.example.com') ||
    domain.endsWith('.invalid') ||
    domain.endsWith('.localhost')
  );
}

function isKnownCardBin(digits: string): boolean {
  const len = digits.length;
  // Visa: 13, 16, or 19 digits starting with 4
  if (digits.startsWith('4') && (len === 13 || len === 16 || len === 19)) {
    return true;
  }
  // Mastercard: 16 digits starting 51-55 or 2221-2720
  if (len === 16) {
    const p2 = Number(digits.slice(0, 2));
    const p4 = Number(digits.slice(0, 4));
    if ((p2 >= 51 && p2 <= 55) || (p4 >= 2221 && p4 <= 2720)) {
      return true;
    }
    // Discover: 6011, 65, 644-649
    const p3 = Number(digits.slice(0, 3));
    if (digits.startsWith('6011') || digits.startsWith('65') || (p3 >= 644 && p3 <= 649)) {
      return true;
    }
    // JCB: 3528-3589
    if (p4 >= 3528 && p4 <= 3589) {
      return true;
    }
  }
  // Amex: 15 digits starting 34 or 37
  if (len === 15 && (digits.startsWith('34') || digits.startsWith('37'))) {
    return true;
  }
  // Diners Club: 14 digits starting 300-305, 36, 38
  if (len === 14) {
    const p3 = Number(digits.slice(0, 3));
    if ((p3 >= 300 && p3 <= 305) || digits.startsWith('36') || digits.startsWith('38')) {
      return true;
    }
  }
  // UnionPay: 16-19 digits starting 62
  if (digits.startsWith('62') && len >= 16 && len <= 19) {
    return true;
  }
  return false;
}

export function isValidLuhnCard(raw: string): boolean {
  const digits = raw.replace(/[\s-]/g, '');
  if (!/^\d{13,19}$/.test(digits)) {
    return false;
  }
  // Reject all identical digits or simple sequential runs
  if (/^(\d)\1+$/.test(digits)) {
    return false;
  }
  if ('01234567890123456789'.includes(digits) || '98765432109876543210'.includes(digits)) {
    return false;
  }
  if (!isKnownCardBin(digits)) {
    return false;
  }

  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (shouldDouble) {
      d *= 2;
      if (d > 9) {
        d -= 9;
      }
    }
    sum += d;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

export function isValidIban(raw: string): boolean {
  const cleaned = raw.replace(/[\s-]/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(cleaned)) {
    return false;
  }
  const country = cleaned.slice(0, 2);
  const expectedLen = IBAN_COUNTRY_LENGTHS[country];
  if (!expectedLen || cleaned.length !== expectedLen) {
    return false;
  }

  // Move first 4 chars to end and expand letters A=10..Z=35
  const rearranged = cleaned.slice(4) + cleaned.slice(0, 4);
  let remainder = 0;
  for (let i = 0; i < rearranged.length; i++) {
    const code = rearranged.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      remainder = (remainder * 10 + (code - 48)) % 97;
    } else if (code >= 65 && code <= 90) {
      const val = code - 55; // A=10 .. Z=35
      remainder = (remainder * 100 + val) % 97;
    } else {
      return false;
    }
  }
  return remainder === 1;
}

const B64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function decodeBase64ToUtf8(input: string, urlSafe = false): string | null {
  let normalized = input.trim();
  if (urlSafe) {
    normalized = normalized.replace(/-/g, '+').replace(/_/g, '/');
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) {
    return null;
  }
  const mod = normalized.length % 4;
  if (mod === 1) {
    return null;
  }
  if (mod > 0) {
    normalized += '='.repeat(4 - mod);
  }

  const bytes: number[] = [];
  for (let i = 0; i < normalized.length; i += 4) {
    const c1 = B64_ALPHABET.indexOf(normalized[i]!);
    const c2 = B64_ALPHABET.indexOf(normalized[i + 1]!);
    const c3 = normalized[i + 2] === '=' ? -1 : B64_ALPHABET.indexOf(normalized[i + 2]!);
    const c4 = normalized[i + 3] === '=' ? -1 : B64_ALPHABET.indexOf(normalized[i + 3]!);
    if (c1 < 0 || c2 < 0 || (normalized[i + 2] !== '=' && c3 < 0) || (normalized[i + 3] !== '=' && c4 < 0)) {
      return null;
    }
    bytes.push((c1 << 2) | (c2 >> 4));
    if (c3 >= 0) {
      bytes.push(((c2 & 15) << 4) | (c3 >> 2));
    }
    if (c4 >= 0) {
      bytes.push(((c3 & 3) << 6) | c4);
    }
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    return null;
  }
}

export function isValidJwt(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return false;
  }
  const [headerPart, payloadPart, sigPart] = parts;
  if (!headerPart || !payloadPart || !sigPart) {
    return false;
  }
  if (headerPart.length < 8 || payloadPart.length < 4 || sigPart.length < 8) {
    return false;
  }
  const b64UrlRe = /^[A-Za-z0-9_-]+$/;
  if (!b64UrlRe.test(headerPart) || !b64UrlRe.test(payloadPart) || !b64UrlRe.test(sigPart)) {
    return false;
  }

  const headerStr = decodeBase64ToUtf8(headerPart, true);
  if (!headerStr) {
    return false;
  }
  let headerObj: unknown;
  try {
    headerObj = JSON.parse(headerStr);
  } catch {
    return false;
  }
  if (
    typeof headerObj !== 'object' ||
    headerObj === null ||
    Array.isArray(headerObj)
  ) {
    return false;
  }
  const headerRecord = headerObj as Record<string, unknown>;
  if (typeof headerRecord.alg !== 'string' && typeof headerRecord.enc !== 'string') {
    return false;
  }

  const payloadStr = decodeBase64ToUtf8(payloadPart, true);
  if (!payloadStr) {
    return false;
  }
  try {
    const payloadObj = JSON.parse(payloadStr);
    return typeof payloadObj === 'object' && payloadObj !== null;
  } catch {
    return false;
  }
}

export function isValidBasicAuthToken(
  b64Token: string,
  suppressHarmlessExamples: boolean,
): boolean {
  if (b64Token.length < 8) {
    return false;
  }
  const decoded = decodeBase64ToUtf8(b64Token, false);
  if (!decoded) {
    return false;
  }
  const colon = decoded.indexOf(':');
  if (colon <= 0 || colon >= decoded.length - 1) {
    return false;
  }
  // Ensure printable ASCII credentials
  for (let i = 0; i < decoded.length; i++) {
    const code = decoded.charCodeAt(i);
    if (code < 32 || code > 126) {
      return false;
    }
  }
  if (suppressHarmlessExamples) {
    const user = decoded.slice(0, colon).toLowerCase();
    const pass = decoded.slice(colon + 1).toLowerCase();
    if (
      (user === 'user' || user === 'username' || user === 'example') &&
      (pass === 'pass' || pass === 'password' || pass === 'example' || pass === 'secret')
    ) {
      return false;
    }
  }
  return true;
}

export function isLikelyPhoneNumber(
  raw: string,
  lineContext: string,
  suppressHarmlessExamples: boolean,
): boolean {
  const trimmed = raw.trim();
  if (isIsoDateOrTimestamp(trimmed) || isIpv4(trimmed) || isSemver(trimmed)) {
    return false;
  }
  // Reject date-like YYYY-MM-DD or DD-MM-YYYY
  if (/^(?:19|20)\d{2}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(trimmed)) {
    return false;
  }
  if (/^\d{1,2}[-/.]\d{1,2}[-/.](?:19|20)\d{2}$/.test(trimmed)) {
    return false;
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    return false;
  }
  // Reject repeated digits or sequential numbers
  if (/^(\d)\1+$/.test(digits)) {
    return false;
  }
  // Reject US 555-0100..555-0199 reserved fictional range when suppressing harmless examples
  if (suppressHarmlessExamples) {
    const last7 = digits.slice(-7);
    if (last7.startsWith('55501')) {
      return false;
    }
    if (digits === '1234567890' || digits === '0123456789') {
      return false;
    }
  }
  // Require either leading '+', parenthesized area code, or clear separators with phone context
  const hasPlus = trimmed.startsWith('+');
  const hasParens = /\(\d{2,4}\)/.test(trimmed);
  const separatorMatches = trimmed.match(/[\s.-]/g);
  const sepCount = separatorMatches ? separatorMatches.length : 0;

  if (hasPlus) {
    return digits.length >= 10 && digits.length <= 15 && sepCount >= 1;
  }
  if (hasParens) {
    return digits.length >= 10 && digits.length <= 12;
  }
  // Local formatted numbers like 415-890-2341 or 0912-345-678 or 0912 345 678
  if (sepCount >= 2 && digits.length >= 10 && digits.length <= 12) {
    // Make sure it is not a version number like 2026.12.26.01 or IP
    if (trimmed.includes('.') && /^\d+\.\d+\.\d+\.\d+$/.test(trimmed)) {
      return false;
    }
    // Check not a timestamp range like 10:00-11:00 or year range
    const hasPhoneCue =
      /(?:phone|tel|mobile|cell|call|whatsapp|hotline|contact|s[đd]t|dien thoai|fax)/i.test(
        lineContext,
      );
    // Standard 3-3-4 or 4-3-3 formats (US / VN / EU) are valid even in prose
    const isClassicPhoneShape =
      /^(?:0\d{2,3}|\d{3})[\s-]\d{3}[\s-]\d{3,4}$/.test(trimmed);
    return isClassicPhoneShape || hasPhoneCue;
  }
  return false;
}

export function isSafeCustomRegex(pattern: string): {
  safe: boolean;
  reason?: string;
} {
  if (!pattern || pattern.trim().length === 0) {
    return { safe: false, reason: 'Pattern cannot be empty.' };
  }
  if (pattern.length > 256) {
    return { safe: false, reason: 'Pattern exceeds 256-character limit.' };
  }
  // Detect common catastrophic backtracking shapes (nested quantifiers)
  const nestedQuantifierRe =
    /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\d+,\d*\})/;
  if (nestedQuantifierRe.test(pattern)) {
    return {
      safe: false,
      reason: 'Nested quantifiers are blocked to prevent ReDoS.',
    };
  }
  // Reject overlapping alternation with unbounded repetition like (a|a)+
  const repeatedAltRe = /\((?:[^()\\]|\\.)*\|(?:[^()\\]|\\.)*\)\s*[+*]/;
  if (repeatedAltRe.test(pattern)) {
    return {
      safe: false,
      reason: 'Quantified alternation groups are blocked to prevent ReDoS.',
    };
  }
  try {
    const compiled = new RegExp(pattern, 'g');
    // Ensure it doesn't match empty string unconditionally
    if (compiled.test('')) {
      return {
        safe: false,
        reason: 'Pattern must not match empty strings.',
      };
    }
  } catch (err) {
    return {
      safe: false,
      reason: `Invalid regular expression: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  return { safe: true };
}

export function maskSecretPreview(raw: string): string {
  const clean = raw.replace(/\r?\n/g, ' ').trim();
  if (clean.length <= 8) {
    return '*'.repeat(Math.max(4, clean.length));
  }
  if (clean.length <= 14) {
    return `${clean.slice(0, 3)}***${clean.slice(-2)}`;
  }
  return `${clean.slice(0, 4)}***${clean.slice(-4)}`;
}
