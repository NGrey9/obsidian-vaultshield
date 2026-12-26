import {
  getContextAtRange,
  isLineIgnored,
  offsetToPosition,
  parseMarkdownDocument,
  type MarkdownContextKind,
  type ParsedMarkdownDocument,
} from './markdown-context.js';
import {
  isExampleEmailDomain,
  isIpv4,
  isIsoDateOrTimestamp,
  isLikelyPhoneNumber,
  isPlaceholderValue,
  isSafeCustomRegex,
  isSemver,
  isUuid,
  isValidBasicAuthToken,
  isValidIban,
  isValidJwt,
  isValidLuhnCard,
  maskSecretPreview,
  shannonEntropy,
} from './validators.js';

export type FindingCategory =
  | 'api_key'
  | 'private_key'
  | 'jwt'
  | 'auth_header'
  | 'db_uri'
  | 'url_secret'
  | 'credit_card'
  | 'iban'
  | 'email'
  | 'phone'
  | 'generic_secret'
  | 'custom';

export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low';

export const ALL_FINDING_CATEGORIES: readonly FindingCategory[] = [
  'api_key',
  'private_key',
  'jwt',
  'auth_header',
  'db_uri',
  'url_secret',
  'credit_card',
  'iban',
  'email',
  'phone',
  'generic_secret',
  'custom',
] as const;

export interface CustomRule {
  id: string;
  name: string;
  pattern: string;
  flags?: string;
  severity?: FindingSeverity;
  placeholder?: string;
}

export interface ScanOptions {
  filePath?: string;
  enabledCategories?: ReadonlySet<FindingCategory> | readonly FindingCategory[];
  customRules?: readonly CustomRule[];
  proUnlocked?: boolean;
  allowlistPaths?: readonly string[];
  allowlistLiterals?: readonly string[];
  suppressHarmlessExamples?: boolean;
  maxFileSizeBytes?: number;
}

export interface ScanFinding {
  ruleId: string;
  category: FindingCategory;
  severity: FindingSeverity;
  label: string;
  placeholderTag: string;
  match: string;
  maskedMatch: string;
  start: number;
  end: number;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  context: MarkdownContextKind;
  contextDetail?: string;
  filePath?: string;
  confidence: 'high' | 'medium';
}

export interface ScanStats {
  totalFindings: number;
  bySeverity: Record<FindingSeverity, number>;
  byCategory: Partial<Record<FindingCategory, number>>;
  linesScanned: number;
  ignoredLineCount: number;
}

export interface ScanResult {
  filePath: string;
  findings: ScanFinding[];
  stats: ScanStats;
  ignoredLines: number[];
  skippedReason?: 'allowlisted_path' | 'file_too_large';
}

export interface RuleDefinitionMeta {
  id: string;
  category: FindingCategory;
  severity: FindingSeverity;
  label: string;
  description: string;
  placeholderTag: string;
}

interface InternalCandidate {
  ruleId: string;
  category: FindingCategory;
  severity: FindingSeverity;
  label: string;
  placeholderTag: string;
  match: string;
  start: number;
  end: number;
  priority: number;
  confidence: 'high' | 'medium';
  overrideContext?: MarkdownContextKind;
  overrideContextDetail?: string;
}

const DEFAULT_MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MiB safety cap

export const BUILTIN_RULE_CATALOG: readonly RuleDefinitionMeta[] = [
  {
    id: 'VS-PEM-001',
    category: 'private_key',
    severity: 'critical',
    label: 'PEM Private Key',
    description: 'Detects RSA, EC, DSA, OpenSSH, PGP, or encrypted PEM private key blocks.',
    placeholderTag: 'PRIVATE_KEY',
  },
  {
    id: 'VS-KEY-001',
    category: 'api_key',
    severity: 'critical',
    label: 'OpenAI API Key',
    description: 'Detects OpenAI project, service account, or legacy API keys.',
    placeholderTag: 'OPENAI_KEY',
  },
  {
    id: 'VS-KEY-002',
    category: 'api_key',
    severity: 'critical',
    label: 'Anthropic API Key',
    description: 'Detects Anthropic Claude API keys.',
    placeholderTag: 'ANTHROPIC_KEY',
  },
  {
    id: 'VS-KEY-003',
    category: 'api_key',
    severity: 'critical',
    label: 'AWS Access Key ID',
    description: 'Detects AWS IAM or STS access key identifiers.',
    placeholderTag: 'AWS_KEY',
  },
  {
    id: 'VS-KEY-004',
    category: 'api_key',
    severity: 'critical',
    label: 'GitHub Token',
    description: 'Detects GitHub personal access, OAuth, app, or fine-grained tokens.',
    placeholderTag: 'GITHUB_TOKEN',
  },
  {
    id: 'VS-KEY-005',
    category: 'api_key',
    severity: 'critical',
    label: 'Stripe Secret / Webhook Key',
    description: 'Detects Stripe live secret, restricted, or webhook signing keys.',
    placeholderTag: 'STRIPE_KEY',
  },
  {
    id: 'VS-KEY-006',
    category: 'api_key',
    severity: 'critical',
    label: 'Slack Token',
    description: 'Detects Slack bot, user, workspace, or app-level tokens.',
    placeholderTag: 'SLACK_TOKEN',
  },
  {
    id: 'VS-KEY-007',
    category: 'api_key',
    severity: 'high',
    label: 'Google Cloud / Gemini API Key',
    description: 'Detects Google API keys.',
    placeholderTag: 'GOOGLE_API_KEY',
  },
  {
    id: 'VS-KEY-008',
    category: 'api_key',
    severity: 'critical',
    label: 'Provider API Token (Polar / HF / Groq / npm / PyPI / Resend / SendGrid)',
    description: 'Detects high-risk SaaS and package registry tokens.',
    placeholderTag: 'API_KEY',
  },
  {
    id: 'VS-DB-001',
    category: 'db_uri',
    severity: 'critical',
    label: 'Database Connection URI with Credentials',
    description: 'Detects PostgreSQL, MySQL, MongoDB, Redis, AMQP, or MSSQL connection strings embedding passwords.',
    placeholderTag: 'DB_URI',
  },
  {
    id: 'VS-JWT-001',
    category: 'jwt',
    severity: 'high',
    label: 'JSON Web Token (JWT)',
    description: 'Detects structurally verified three-part JWT tokens with JSON headers and payloads.',
    placeholderTag: 'JWT',
  },
  {
    id: 'VS-AUTH-001',
    category: 'auth_header',
    severity: 'high',
    label: 'HTTP Bearer Token',
    description: 'Detects HTTP Authorization Bearer tokens.',
    placeholderTag: 'BEARER_TOKEN',
  },
  {
    id: 'VS-AUTH-002',
    category: 'auth_header',
    severity: 'high',
    label: 'HTTP Basic Auth Credentials',
    description: 'Detects Base64-encoded HTTP Basic credentials decoding to username:password.',
    placeholderTag: 'BASIC_AUTH',
  },
  {
    id: 'VS-URL-001',
    category: 'url_secret',
    severity: 'high',
    label: 'Sensitive URL Query Parameter',
    description: 'Detects secrets, tokens, or API keys embedded in URL query strings.',
    placeholderTag: 'URL_SECRET',
  },
  {
    id: 'VS-CARD-001',
    category: 'credit_card',
    severity: 'high',
    label: 'Payment Card Number (Luhn Verified)',
    description: 'Detects payment card numbers passing both BIN prefix and Luhn checksum validation.',
    placeholderTag: 'CREDIT_CARD',
  },
  {
    id: 'VS-IBAN-001',
    category: 'iban',
    severity: 'high',
    label: 'IBAN Bank Account (MOD-97 Verified)',
    description: 'Detects international bank account numbers passing ISO 13616 length and MOD-97 checks.',
    placeholderTag: 'IBAN',
  },
  {
    id: 'VS-SEC-001',
    category: 'generic_secret',
    severity: 'high',
    label: 'Frontmatter / Env Secret Assignment',
    description: 'Detects high-entropy credentials assigned to sensitive YAML frontmatter or .env keys.',
    placeholderTag: 'SECRET',
  },
  {
    id: 'VS-PII-001',
    category: 'email',
    severity: 'medium',
    label: 'Email Address',
    description: 'Detects email addresses while ignoring image @2x suffixes and RFC 2606 example domains.',
    placeholderTag: 'EMAIL',
  },
  {
    id: 'VS-PII-002',
    category: 'phone',
    severity: 'medium',
    label: 'Phone Number',
    description: 'Detects formatted international and local phone numbers while rejecting dates, IPs, and versions.',
    placeholderTag: 'PHONE',
  },
];

interface ProviderKeyPattern {
  ruleId: string;
  label: string;
  placeholderTag: string;
  severity: FindingSeverity;
  regex: RegExp;
}

const PROVIDER_KEY_PATTERNS: readonly ProviderKeyPattern[] = [
  {
    ruleId: 'VS-KEY-002',
    label: 'Anthropic API Key',
    placeholderTag: 'ANTHROPIC_KEY',
    severity: 'critical',
    regex: /\bsk-ant-(?:api\d{2}|admin\d{2})-[A-Za-z0-9_-]{20,120}\b/g,
  },
  {
    ruleId: 'VS-KEY-001',
    label: 'OpenAI API Key',
    placeholderTag: 'OPENAI_KEY',
    severity: 'critical',
    regex: /\bsk-(?:proj|svcacct|live|none)-[A-Za-z0-9_-]{20,160}\b|\bsk-[A-Za-z0-9]{20,}T3BlbkFJ[A-Za-z0-9]{20,}\b/g,
  },
  {
    ruleId: 'VS-KEY-003',
    label: 'AWS Access Key ID',
    placeholderTag: 'AWS_KEY',
    severity: 'critical',
    regex: /\b(?:AKIA|ASIA|AGPA|AIDA|AROA|AIPA|ANPA|ANVA)[0-9A-Z]{16}\b/g,
  },
  {
    ruleId: 'VS-KEY-004',
    label: 'GitHub Token',
    placeholderTag: 'GITHUB_TOKEN',
    severity: 'critical',
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,255}\b|\bgithub_pat_[A-Za-z0-9_]{22,255}\b/g,
  },
  {
    ruleId: 'VS-KEY-005',
    label: 'Stripe Secret / Webhook Key',
    placeholderTag: 'STRIPE_KEY',
    severity: 'critical',
    regex: /\b(?:sk_live|rk_live|whsec)_[A-Za-z0-9]{20,128}\b/g,
  },
  {
    ruleId: 'VS-KEY-006',
    label: 'Slack Token',
    placeholderTag: 'SLACK_TOKEN',
    severity: 'critical',
    regex: /\bxox(?:b|p|a|r|s)-[0-9]{8,14}-[0-9A-Za-z-]{12,80}\b|\bxapp-\d-[A-Z0-9]{8,16}-\d{10,16}-[A-Za-z0-9]{20,80}\b/g,
  },
  {
    ruleId: 'VS-KEY-007',
    label: 'Google Cloud / Gemini API Key',
    placeholderTag: 'GOOGLE_API_KEY',
    severity: 'high',
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/g,
  },
  {
    ruleId: 'VS-KEY-008',
    label: 'Provider API Token',
    placeholderTag: 'API_KEY',
    severity: 'critical',
    regex:
      /\b(?:polar_oat_[A-Za-z0-9_-]{20,128}|hf_[A-Za-z0-9]{24,64}|gsk_[A-Za-z0-9]{24,80}|pplx-[A-Za-z0-9]{24,80}|re_[A-Za-z0-9_]{24,80}|npm_[A-Za-z0-9]{30,64}|pypi-[A-Za-z0-9_-]{32,200}|SG\.[A-Za-z0-9_-]{16,32}\.[A-Za-z0-9_-]{20,64})\b/g,
  },
];

const PEM_PRIVATE_KEY_RE =
  /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----[\s\S]{16,8192}?-----END (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/g;

const DB_URI_RE =
  /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|mssql|sqlserver):\/\/([^:\s/@'"`<>]{1,64}):([^@\s'"`<>]{2,128})@([A-Za-z0-9._-]+(?::\d{1,5})?(?:\/[^\s'"`<>)]*)?)/gi;

const JWT_CANDIDATE_RE =
  /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{8,}\b/g;

const BEARER_HEADER_RE =
  /\bBearer[ \t]+([A-Za-z0-9._~+/=-]{16,512})/g;

const BASIC_HEADER_RE =
  /\bBasic[ \t]+([A-Za-z0-9+/]{8,256}={0,2})\b/g;

const URL_RE = /https?:\/\/[^\s<>'"`)\]]+/gi;

const SENSITIVE_QUERY_KEYS = new Set([
  'api_key',
  'apikey',
  'api-key',
  'x-api-key',
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'auth',
  'auth_token',
  'secret',
  'client_secret',
  'password',
  'passwd',
  'pwd',
  'key',
  'sig',
  'signature',
  'session',
  'session_id',
  'jwt',
  'webhook_secret',
  'private_key',
]);

const SENSITIVE_ASSIGNMENT_KEY_RE =
  /(?:^|[_.-])(?:api[_-]?key|apikey|secret(?:[_-]?key)?|access[_-]?token|refresh[_-]?token|auth[_-]?token|bearer[_-]?token|client[_-]?secret|webhook[_-]?secret|signing[_-]?secret|encryption[_-]?key|master[_-]?key|private[_-]?key|jwt[_-]?secret|db[_-]?password|database[_-]?password|postgres[_-]?password|mysql[_-]?password|redis[_-]?password|password|passwd|pwd|bot[_-]?token|service[_-]?role[_-]?key|dsn|connection[_-]?string)$/i;

const ENV_ASSIGNMENT_RE =
  /(?:^|[\s;])(?:export\s+)?([A-Za-z][A-Za-z0-9_.-]{2,48})\s*=\s*(?:"([^"\r\n]{6,200})"|'([^'\r\n]{6,200})'|([^\s#,;'"`]{6,200}))/gm;

const CARD_CANDIDATE_RE =
  /(?<![0-9A-Za-z._-])(?:\d[ -]?){13,19}(?![0-9A-Za-z._-])/g;

const IBAN_CANDIDATE_RE =
  /(?<![A-Za-z0-9])[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]{2,4}){3,9}(?![A-Za-z0-9])/g;

const EMAIL_RE =
  /(?<![A-Za-z0-9._%+-])([A-Za-z0-9][A-Za-z0-9._%+-]{0,63}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,16})(?![A-Za-z0-9._%+-])/g;

const NON_EMAIL_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'ico',
  'pdf',
  'md',
  'txt',
  'json',
  'yaml',
  'yml',
  'canvas',
  'mp4',
  'mp3',
  'wav',
  'zip',
]);

const PHONE_CANDIDATE_RE =
  /(?<![0-9A-Za-z._/+-])(?:\+\d{1,3}[\s.-]?(?:\(\d{1,4}\)[\s.-]?)?(?:\d[\s.-]?){7,13}\d|\(\d{2,4}\)[\s.-]?\d{3,4}[\s.-]?\d{3,4}|(?:0\d{2,3}|\d{3})[\s-]\d{3}[\s-]\d{3,4})(?![0-9A-Za-z._/-])/g;

export function normalizeVaultPath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '');
}

export function matchGlobPath(filePath: string, pattern: string): boolean {
  const normFile = normalizeVaultPath(filePath);
  const normPattern = normalizeVaultPath(pattern.trim());
  if (!normPattern) {
    return false;
  }
  // Exact directory prefix shorthand (e.g. "templates/")
  if (normPattern.endsWith('/')) {
    return normFile.startsWith(normPattern);
  }
  // Convert glob to RegExp safely without backtracking explosion
  let regexStr = '^';
  for (let i = 0; i < normPattern.length; i++) {
    const ch = normPattern[i]!;
    const next = normPattern[i + 1];
    if (ch === '*' && next === '*') {
      if (normPattern[i + 2] === '/') {
        regexStr += '(?:.*/)?';
        i += 2;
      } else {
        regexStr += '.*';
        i += 1;
      }
    } else if (ch === '*') {
      regexStr += '[^/]*';
    } else if (ch === '?') {
      regexStr += '[^/]';
    } else if ('\\^$.|+()[]{}'.includes(ch)) {
      regexStr += `\\${ch}`;
    } else {
      regexStr += ch;
    }
  }
  regexStr += '$';
  try {
    return new RegExp(regexStr, 'i').test(normFile);
  } catch {
    return false;
  }
}

export function isPathAllowlisted(
  filePath: string,
  allowlistPaths?: readonly string[],
): boolean {
  if (!allowlistPaths || allowlistPaths.length === 0) {
    return false;
  }
  return allowlistPaths.some((glob) => matchGlobPath(filePath, glob));
}

function resolveEnabledCategories(
  opt?: ReadonlySet<FindingCategory> | readonly FindingCategory[],
): Set<FindingCategory> {
  if (!opt) {
    return new Set(ALL_FINDING_CATEGORIES);
  }
  return new Set(opt);
}

function isInsideWikilink(
  doc: ParsedMarkdownDocument,
  start: number,
  end: number,
): boolean {
  return doc.wikilinkSpans.some((wl) => start >= wl.start && end <= wl.end);
}

function isLooksLikeSensitiveValue(
  rawValue: string,
  suppressExamples: boolean,
): boolean {
  const trimmed = rawValue.trim();
  if (trimmed.length < 8) {
    return false;
  }
  if (suppressExamples && isPlaceholderValue(trimmed)) {
    return false;
  }
  if (isUuid(trimmed) || isIsoDateOrTimestamp(trimmed) || isSemver(trimmed) || isIpv4(trimmed)) {
    return false;
  }
  // Reject plain URLs without embedded credentials
  if (/^https?:\/\/[^:@\s]+$/i.test(trimmed)) {
    return false;
  }
  // Reject simple lowercase English words/slugs without digits/mixed case
  if (/^[a-z]+(?:-[a-z]+){0,2}$/.test(trimmed) && trimmed.length < 18) {
    return false;
  }
  // Require reasonable entropy or mixed character classes
  const hasLower = /[a-z]/.test(trimmed);
  const hasUpper = /[A-Z]/.test(trimmed);
  const hasDigit = /\d/.test(trimmed);
  const hasSym = /[^A-Za-z0-9]/.test(trimmed);
  const classCount = Number(hasLower) + Number(hasUpper) + Number(hasDigit) + Number(hasSym);
  const entropy = shannonEntropy(trimmed);
  return entropy >= 2.6 || (classCount >= 3 && trimmed.length >= 8);
}

function isPlaceholderDbPassword(password: string): boolean {
  const lower = password.toLowerCase();
  return (
    isPlaceholderValue(password) ||
    lower === 'pass' ||
    lower === 'password' ||
    lower === 'secret' ||
    lower === 'postgres' ||
    lower === 'root' ||
    lower === 'admin'
  );
}

function collectCandidates(
  doc: ParsedMarkdownDocument,
  enabled: Set<FindingCategory>,
  options: ScanOptions,
): InternalCandidate[] {
  const text = doc.text;
  const suppressExamples = options.suppressHarmlessExamples !== false;
  const candidates: InternalCandidate[] = [];

  // 1. PEM Private Keys (priority 100)
  if (enabled.has('private_key')) {
    PEM_PRIVATE_KEY_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = PEM_PRIVATE_KEY_RE.exec(text)) !== null) {
      candidates.push({
        ruleId: 'VS-PEM-001',
        category: 'private_key',
        severity: 'critical',
        label: 'PEM Private Key',
        placeholderTag: 'PRIVATE_KEY',
        match: m[0],
        start: m.index,
        end: m.index + m[0].length,
        priority: 100,
        confidence: 'high',
      });
    }
  }

  // 2. Specific Provider API Keys (priority 95)
  if (enabled.has('api_key')) {
    for (const pat of PROVIDER_KEY_PATTERNS) {
      pat.regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = pat.regex.exec(text)) !== null) {
        const val = m[0];
        if (suppressExamples && isPlaceholderValue(val)) {
          continue;
        }
        // Reject trivially repeated tails (e.g. sk-proj-xxxxxxxxxxxx)
        const suffix = val.slice(val.lastIndexOf('-') + 1);
        if (suppressExamples && /^(.)\1{8,}$/.test(suffix)) {
          continue;
        }
        candidates.push({
          ruleId: pat.ruleId,
          category: 'api_key',
          severity: pat.severity,
          label: pat.label,
          placeholderTag: pat.placeholderTag,
          match: val,
          start: m.index,
          end: m.index + val.length,
          priority: 95,
          confidence: 'high',
        });
      }
    }
  }

  // 3. Database Connection URIs (priority 92)
  if (enabled.has('db_uri')) {
    DB_URI_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = DB_URI_RE.exec(text)) !== null) {
      const password = m[2] ?? '';
      if (suppressExamples && isPlaceholderDbPassword(password)) {
        continue;
      }
      candidates.push({
        ruleId: 'VS-DB-001',
        category: 'db_uri',
        severity: 'critical',
        label: 'Database Connection URI with Credentials',
        placeholderTag: 'DB_URI',
        match: m[0],
        start: m.index,
        end: m.index + m[0].length,
        priority: 92,
        confidence: 'high',
      });
    }
  }

  // 4. JWT Tokens (priority 90)
  if (enabled.has('jwt')) {
    JWT_CANDIDATE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = JWT_CANDIDATE_RE.exec(text)) !== null) {
      const token = m[0];
      if (!isValidJwt(token)) {
        continue;
      }
      candidates.push({
        ruleId: 'VS-JWT-001',
        category: 'jwt',
        severity: 'high',
        label: 'JSON Web Token (JWT)',
        placeholderTag: 'JWT',
        match: token,
        start: m.index,
        end: m.index + token.length,
        priority: 90,
        confidence: 'high',
      });
    }
  }

  // 5. HTTP Authorization Headers (Bearer & Basic) (priority 85)
  if (enabled.has('auth_header')) {
    BEARER_HEADER_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = BEARER_HEADER_RE.exec(text)) !== null) {
      const token = m[1] ?? '';
      if (suppressExamples && isPlaceholderValue(token)) {
        continue;
      }
      if (isUuid(token) || shannonEntropy(token) < 2.5) {
        continue;
      }
      // Redact the token part while preserving "Bearer "
      const tokenOffset = m.index + m[0].indexOf(token);
      candidates.push({
        ruleId: 'VS-AUTH-001',
        category: 'auth_header',
        severity: 'high',
        label: 'HTTP Bearer Token',
        placeholderTag: 'BEARER_TOKEN',
        match: token,
        start: tokenOffset,
        end: tokenOffset + token.length,
        priority: 85,
        confidence: 'high',
      });
    }

    BASIC_HEADER_RE.lastIndex = 0;
    while ((m = BASIC_HEADER_RE.exec(text)) !== null) {
      const b64 = m[1] ?? '';
      if (!isValidBasicAuthToken(b64, suppressExamples)) {
        continue;
      }
      const tokenOffset = m.index + m[0].indexOf(b64);
      candidates.push({
        ruleId: 'VS-AUTH-002',
        category: 'auth_header',
        severity: 'high',
        label: 'HTTP Basic Auth Credentials',
        placeholderTag: 'BASIC_AUTH',
        match: b64,
        start: tokenOffset,
        end: tokenOffset + b64.length,
        priority: 85,
        confidence: 'high',
      });
    }
  }

  // 6. Sensitive URL Query Parameters (priority 82)
  if (enabled.has('url_secret')) {
    URL_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = URL_RE.exec(text)) !== null) {
      const rawUrl = m[0];
      const qIdx = rawUrl.indexOf('?');
      if (qIdx < 0) {
        continue;
      }
      const hashIdx = rawUrl.indexOf('#', qIdx);
      const queryEnd = hashIdx >= 0 ? hashIdx : rawUrl.length;
      let cursor = qIdx + 1;
      while (cursor < queryEnd) {
        const ampIdx = rawUrl.indexOf('&', cursor);
        const segEnd = ampIdx >= 0 && ampIdx < queryEnd ? ampIdx : queryEnd;
        const eqIdx = rawUrl.indexOf('=', cursor);
        if (eqIdx > cursor && eqIdx < segEnd) {
          const paramName = rawUrl.slice(cursor, eqIdx).trim().toLowerCase();
          let paramVal = rawUrl.slice(eqIdx + 1, segEnd);
          // Trim trailing sentence punctuation on bare URLs in prose
          while (paramVal.length > 0 && /[.,;:!?)]$/.test(paramVal)) {
            paramVal = paramVal.slice(0, -1);
          }
          if (
            SENSITIVE_QUERY_KEYS.has(paramName) &&
            paramVal.length >= 8 &&
            !(suppressExamples && isPlaceholderValue(paramVal)) &&
            !isUuid(paramVal) &&
            !isIsoDateOrTimestamp(paramVal)
          ) {
            const absStart = m.index + eqIdx + 1;
            const absEnd = absStart + paramVal.length;
            candidates.push({
              ruleId: 'VS-URL-001',
              category: 'url_secret',
              severity: 'high',
              label: `Sensitive URL Query Parameter (${paramName})`,
              placeholderTag: 'URL_SECRET',
              match: paramVal,
              start: absStart,
              end: absEnd,
              priority: 82,
              confidence: 'high',
              overrideContext: 'url_query',
              overrideContextDetail: paramName,
            });
          }
        }
        cursor = segEnd + 1;
      }
    }
  }

  // 7. Credit Cards (Luhn + BIN verified, priority 78)
  if (enabled.has('credit_card')) {
    CARD_CANDIDATE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = CARD_CANDIDATE_RE.exec(text)) !== null) {
      const trimmed = m[0].replace(/^[\s-]+|[\s-]+$/g, '');
      const leadShift = m[0].indexOf(trimmed);
      const absStart = m.index + leadShift;
      const absEnd = absStart + trimmed.length;
      if (isIsoDateOrTimestamp(trimmed) || isUuid(trimmed)) {
        continue;
      }
      if (!isValidLuhnCard(trimmed)) {
        continue;
      }
      candidates.push({
        ruleId: 'VS-CARD-001',
        category: 'credit_card',
        severity: 'high',
        label: 'Payment Card Number (Luhn Verified)',
        placeholderTag: 'CREDIT_CARD',
        match: trimmed,
        start: absStart,
        end: absEnd,
        priority: 78,
        confidence: 'high',
      });
    }
  }

  // 8. IBAN Bank Accounts (ISO 13616 + MOD-97 verified, priority 76)
  if (enabled.has('iban')) {
    IBAN_CANDIDATE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = IBAN_CANDIDATE_RE.exec(text)) !== null) {
      const trimmed = m[0].replace(/^[\s-]+|[\s-]+$/g, '');
      const leadShift = m[0].indexOf(trimmed);
      const absStart = m.index + leadShift;
      const absEnd = absStart + trimmed.length;
      if (!isValidIban(trimmed)) {
        continue;
      }
      candidates.push({
        ruleId: 'VS-IBAN-001',
        category: 'iban',
        severity: 'high',
        label: 'IBAN Bank Account (MOD-97 Verified)',
        placeholderTag: 'IBAN',
        match: trimmed,
        start: absStart,
        end: absEnd,
        priority: 76,
        confidence: 'high',
      });
    }
  }

  // 9. Frontmatter & .env / Code Block Generic Secret Assignments (priority 70)
  if (enabled.has('generic_secret')) {
    for (const entry of doc.frontmatterEntries) {
      if (!SENSITIVE_ASSIGNMENT_KEY_RE.test(entry.key)) {
        continue;
      }
      if (!isLooksLikeSensitiveValue(entry.rawValue, suppressExamples)) {
        continue;
      }
      candidates.push({
        ruleId: 'VS-SEC-001',
        category: 'generic_secret',
        severity: 'high',
        label: `Frontmatter Secret (${entry.key})`,
        placeholderTag: 'SECRET',
        match: entry.rawValue,
        start: entry.valueStart,
        end: entry.valueEnd,
        priority: 70,
        confidence: 'medium',
        overrideContext: 'frontmatter',
        overrideContextDetail: entry.key,
      });
    }

    ENV_ASSIGNMENT_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = ENV_ASSIGNMENT_RE.exec(text)) !== null) {
      const key = m[1] ?? '';
      const val = m[2] ?? m[3] ?? m[4] ?? '';
      if (!SENSITIVE_ASSIGNMENT_KEY_RE.test(key)) {
        continue;
      }
      if (!isLooksLikeSensitiveValue(val, suppressExamples)) {
        continue;
      }
      const eqPos = m[0].indexOf('=');
      const valRelStart = m[0].indexOf(val, eqPos + 1);
      if (valRelStart < 0) {
        continue;
      }
      const absStart = m.index + valRelStart;
      const absEnd = absStart + val.length;
      if (isInsideWikilink(doc, absStart, absEnd)) {
        continue;
      }
      // Avoid duplicating URL query params already parsed by URL scanner
      const beforeChar = text[m.index + m[0].indexOf(key) - 1] ?? '';
      if (beforeChar === '?' || beforeChar === '&') {
        continue;
      }
      candidates.push({
        ruleId: 'VS-SEC-001',
        category: 'generic_secret',
        severity: 'high',
        label: `Secret Assignment (${key})`,
        placeholderTag: 'SECRET',
        match: val,
        start: absStart,
        end: absEnd,
        priority: 70,
        confidence: 'medium',
      });
    }
  }

  // 10. Email Addresses (priority 55)
  if (enabled.has('email')) {
    EMAIL_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = EMAIL_RE.exec(text)) !== null) {
      const email = m[1] ?? m[0];
      const absStart = m.index;
      const absEnd = absStart + email.length;
      const tld = email.slice(email.lastIndexOf('.') + 1).toLowerCase();
      if (NON_EMAIL_EXTENSIONS.has(tld)) {
        continue;
      }
      if (suppressExamples && isExampleEmailDomain(email)) {
        continue;
      }
      // Ignore Obsidian image/file embeds like ![[hero@2x.png]]
      if (isInsideWikilink(doc, absStart, absEnd)) {
        const wl = doc.wikilinkSpans.find(
          (w) => absStart >= w.start && absEnd <= w.end,
        );
        if (wl?.isEmbed) {
          continue;
        }
      }
      candidates.push({
        ruleId: 'VS-PII-001',
        category: 'email',
        severity: 'medium',
        label: 'Email Address',
        placeholderTag: 'EMAIL',
        match: email,
        start: absStart,
        end: absEnd,
        priority: 55,
        confidence: 'high',
      });
    }
  }

  // 11. Phone Numbers (priority 50)
  if (enabled.has('phone')) {
    PHONE_CANDIDATE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = PHONE_CANDIDATE_RE.exec(text)) !== null) {
      const rawPhone = m[0].trim();
      const leadShift = m[0].indexOf(rawPhone);
      const absStart = m.index + leadShift;
      const absEnd = absStart + rawPhone.length;
      if (isInsideWikilink(doc, absStart, absEnd)) {
        continue;
      }
      const pos = offsetToPosition(doc.lineStarts, absStart);
      const lineRaw = doc.lines[pos.line - 1]?.raw ?? '';
      // Skip if part of a UUID on the same line
      if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(lineRaw)) {
        const uuidRe =
          /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
        const lineStart = doc.lineStarts[pos.line - 1] ?? 0;
        let insideUuid = false;
        let um: RegExpExecArray | null;
        while ((um = uuidRe.exec(lineRaw)) !== null) {
          const uStart = lineStart + um.index;
          const uEnd = uStart + um[0].length;
          if (absStart < uEnd && absEnd > uStart) {
            insideUuid = true;
            break;
          }
        }
        if (insideUuid) {
          continue;
        }
      }
      if (!isLikelyPhoneNumber(rawPhone, lineRaw, suppressExamples)) {
        continue;
      }
      candidates.push({
        ruleId: 'VS-PII-002',
        category: 'phone',
        severity: 'medium',
        label: 'Phone Number',
        placeholderTag: 'PHONE',
        match: rawPhone,
        start: absStart,
        end: absEnd,
        priority: 50,
        confidence: 'medium',
      });
    }
  }

  // 12. Pro Custom Regex Rules (strictly fail-closed unless proUnlocked === true)
  if (
    enabled.has('custom') &&
    options.proUnlocked === true &&
    options.customRules &&
    options.customRules.length > 0
  ) {
    for (const rule of options.customRules) {
      const safety = isSafeCustomRegex(rule.pattern);
      if (!safety.safe) {
        continue;
      }
      const safeFlags = normalizeCustomFlags(rule.flags);
      let re: RegExp;
      try {
        re = new RegExp(rule.pattern, safeFlags);
      } catch {
        continue;
      }
      let m: RegExpExecArray | null;
      let matchGuard = 0;
      while ((m = re.exec(text)) !== null && matchGuard < 2000) {
        matchGuard++;
        if (m[0].length === 0) {
          re.lastIndex++;
          continue;
        }
        const tag = (rule.placeholder ?? rule.id)
          .toUpperCase()
          .replace(/[^A-Z0-9_]/g, '_')
          .slice(0, 32) || 'CUSTOM';
        candidates.push({
          ruleId: rule.id || 'VS-CUSTOM-001',
          category: 'custom',
          severity: rule.severity ?? 'high',
          label: rule.name || rule.id || 'Custom Rule',
          placeholderTag: tag,
          match: m[0],
          start: m.index,
          end: m.index + m[0].length,
          priority: 88,
          confidence: 'high',
        });
      }
    }
  }

  return candidates;
}

function normalizeCustomFlags(flags?: string): string {
  const allowed = new Set(['i', 'm', 'u']);
  let result = 'g';
  if (flags) {
    for (const ch of flags) {
      if (allowed.has(ch) && !result.includes(ch)) {
        result += ch;
      }
    }
  }
  return result;
}

function resolveOverlaps(candidates: InternalCandidate[]): InternalCandidate[] {
  // Highest priority first, then longest span, then earliest start
  const sorted = [...candidates].sort((a, b) => {
    if (b.priority !== a.priority) {
      return b.priority - a.priority;
    }
    const lenDiff = b.end - b.start - (a.end - a.start);
    if (lenDiff !== 0) {
      return lenDiff;
    }
    return a.start - b.start;
  });

  const accepted: InternalCandidate[] = [];
  for (const cand of sorted) {
    const overlaps = accepted.some(
      (existing) => cand.start < existing.end && cand.end > existing.start,
    );
    if (!overlaps) {
      accepted.push(cand);
    }
  }

  return accepted.sort((a, b) => a.start - b.start);
}

export function scanMarkdown(
  content: string,
  options: ScanOptions = {},
): ScanResult {
  const filePath = options.filePath
    ? normalizeVaultPath(options.filePath)
    : 'untitled.md';

  if (isPathAllowlisted(filePath, options.allowlistPaths)) {
    return {
      filePath,
      findings: [],
      stats: {
        totalFindings: 0,
        bySeverity: { critical: 0, high: 0, medium: 0, low: 0 },
        byCategory: {},
        linesScanned: 0,
        ignoredLineCount: 0,
      },
      ignoredLines: [],
      skippedReason: 'allowlisted_path',
    };
  }

  const maxBytes = options.maxFileSizeBytes ?? DEFAULT_MAX_FILE_BYTES;
  const byteSize = new TextEncoder().encode(content).byteLength;
  if (byteSize > maxBytes) {
    return {
      filePath,
      findings: [],
      stats: {
        totalFindings: 0,
        bySeverity: { critical: 0, high: 0, medium: 0, low: 0 },
        byCategory: {},
        linesScanned: 0,
        ignoredLineCount: 0,
      },
      ignoredLines: [],
      skippedReason: 'file_too_large',
    };
  }

  const doc = parseMarkdownDocument(content);
  const enabled = resolveEnabledCategories(options.enabledCategories);
  const allowLiterals = new Set(
    (options.allowlistLiterals ?? []).map((s) => s.trim()).filter(Boolean),
  );

  const rawCandidates = collectCandidates(doc, enabled, options);

  // Filter out allowlisted literals and vaultshield-ignore-line directives BEFORE overlap resolution
  const activeCandidates = rawCandidates.filter((cand) => {
    if (allowLiterals.has(cand.match)) {
      return false;
    }
    const startPos = offsetToPosition(doc.lineStarts, cand.start);
    if (
      isLineIgnored(
        doc.ignoredLines,
        startPos.line,
        cand.category,
        cand.ruleId,
      )
    ) {
      return false;
    }
    return true;
  });

  const resolved = resolveOverlaps(activeCandidates);

  const bySeverity: Record<FindingSeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
  };
  const byCategory: Partial<Record<FindingCategory, number>> = {};

  const findings: ScanFinding[] = resolved.map((cand) => {
    const startPos = offsetToPosition(doc.lineStarts, cand.start);
    const endPos = offsetToPosition(
      doc.lineStarts,
      Math.max(cand.start, cand.end - 1),
    );
    const baseCtx = getContextAtRange(doc, cand.start, cand.end);
    const context = cand.overrideContext ?? baseCtx.context;
    const contextDetail = cand.overrideContextDetail ?? baseCtx.contextDetail;

    bySeverity[cand.severity]++;
    byCategory[cand.category] = (byCategory[cand.category] ?? 0) + 1;

    return {
      ruleId: cand.ruleId,
      category: cand.category,
      severity: cand.severity,
      label: cand.label,
      placeholderTag: cand.placeholderTag,
      match: cand.match,
      maskedMatch: maskSecretPreview(cand.match),
      start: cand.start,
      end: cand.end,
      line: startPos.line,
      column: startPos.column,
      endLine: endPos.line,
      endColumn: endPos.column + 1,
      context,
      contextDetail,
      filePath,
      confidence: cand.confidence,
    };
  });

  const ignoredLineNumbers = [...doc.ignoredLines.keys()].sort((a, b) => a - b);

  return {
    filePath,
    findings,
    stats: {
      totalFindings: findings.length,
      bySeverity,
      byCategory,
      linesScanned: doc.lines.length,
      ignoredLineCount: ignoredLineNumbers.length,
    },
    ignoredLines: ignoredLineNumbers,
  };
}
