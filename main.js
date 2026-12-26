/* VaultShield Redactor — Obsidian Community Plugin (MIT Core) | Local-First, Zero Telemetry */
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => VaultShieldPlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian3 = require("obsidian");

// src/core/polar-license.ts
var VERISTACK_POLAR_ORG_ID = "dec0b75b-9869-4367-b52f-c90953d40fde";
var POLAR_LICENSE_VALIDATE_ENDPOINT = "https://api.polar.sh/v1/customer-portal/license-keys/validate";
var SOLO_KEY_PREFIX = "VSHIELD-";
var TEAM_KEY_PREFIX = "VSHIELD-TEAM-";
var FREE_CORE_FEATURES = [
  "scan_note",
  "copy_clean_for_ai",
  "single_note_redact"
];
var ProFeatureRequiredError = class extends Error {
  feature;
  constructor(feature, message) {
    super(
      message ?? `VaultShield Pro license required for feature "${feature}". Free Core remains available for scanning, AI copy, and single-note redaction.`
    );
    this.name = "ProFeatureRequiredError";
    this.feature = feature;
  }
};
function isFreeCoreFeature(feature) {
  return FREE_CORE_FEATURES.includes(feature);
}
function inferTierFromLicenseKey(rawKey) {
  const normalized = rawKey.trim().toUpperCase();
  if (normalized.startsWith(TEAM_KEY_PREFIX)) {
    return "team";
  }
  if (normalized.startsWith(SOLO_KEY_PREFIX)) {
    return "solo";
  }
  return "free";
}
function isValidKeyFormat(rawKey) {
  const normalized = rawKey.trim().toUpperCase();
  if (normalized.startsWith(TEAM_KEY_PREFIX)) {
    const suffix = normalized.slice(TEAM_KEY_PREFIX.length);
    return /^[A-Z0-9-]{8,64}$/.test(suffix);
  }
  if (normalized.startsWith(SOLO_KEY_PREFIX)) {
    const suffix = normalized.slice(SOLO_KEY_PREFIX.length);
    return /^[A-Z0-9-]{8,64}$/.test(suffix);
  }
  return false;
}
function isFeatureUnlocked(feature, status) {
  if (isFreeCoreFeature(feature)) {
    return true;
  }
  if (!status || !status.valid) {
    return false;
  }
  return status.tier === "solo" || status.tier === "team";
}
var PolarLicenseGate = class {
  organizationId;
  endpoint;
  cacheTtlMs;
  timeoutMs;
  httpPost;
  nowMs;
  cache = /* @__PURE__ */ new Map();
  constructor(options = {}) {
    this.organizationId = options.organizationId ?? VERISTACK_POLAR_ORG_ID;
    this.endpoint = options.endpoint ?? POLAR_LICENSE_VALIDATE_ENDPOINT;
    this.cacheTtlMs = options.cacheTtlMs ?? 15 * 60 * 1e3;
    this.timeoutMs = options.timeoutMs ?? 8e3;
    this.httpPost = options.httpPost ?? null;
    this.nowMs = options.nowMs ?? (() => Date.now());
  }
  getOrganizationId() {
    return this.organizationId;
  }
  clearCache() {
    this.cache.clear();
  }
  async validate(rawLicenseKey, activationId) {
    const key = rawLicenseKey?.trim() ?? "";
    if (key.length === 0) {
      return {
        valid: false,
        tier: "free",
        source: "free-core",
        organizationId: this.organizationId,
        reason: "missing_key"
      };
    }
    const inferredTier = inferTierFromLicenseKey(key);
    if (inferredTier === "free") {
      return {
        valid: false,
        tier: "free",
        source: "rejected",
        organizationId: this.organizationId,
        reason: "invalid_prefix"
      };
    }
    if (!isValidKeyFormat(key)) {
      return {
        valid: false,
        tier: "free",
        source: "rejected",
        organizationId: this.organizationId,
        reason: "invalid_format"
      };
    }
    const now = this.nowMs();
    const cacheKey = activationId ? `${key}::${activationId}` : key;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAtMs > now) {
      return {
        ...cached.result,
        source: "cache",
        cachedUntilMs: cached.expiresAtMs
      };
    }
    const payload = {
      key,
      organization_id: this.organizationId
    };
    if (activationId && activationId.trim().length > 0) {
      payload.activation_id = activationId.trim();
    }
    if (!this.httpPost) {
      return {
        valid: false,
        tier: "free",
        source: "rejected",
        organizationId: this.organizationId,
        reason: "network_error"
      };
    }
    let response;
    try {
      response = await this.httpPost(this.endpoint, payload, this.timeoutMs);
    } catch {
      return {
        valid: false,
        tier: "free",
        source: "rejected",
        organizationId: this.organizationId,
        reason: "network_error"
      };
    }
    if (!response.ok) {
      return {
        valid: false,
        tier: "free",
        source: "rejected",
        organizationId: this.organizationId,
        reason: "polar_rejected"
      };
    }
    let data;
    try {
      const parsed = await response.json();
      if (typeof parsed !== "object" || parsed === null) {
        return {
          valid: false,
          tier: "free",
          source: "rejected",
          organizationId: this.organizationId,
          reason: "polar_rejected"
        };
      }
      data = parsed;
    } catch {
      return {
        valid: false,
        tier: "free",
        source: "rejected",
        organizationId: this.organizationId,
        reason: "polar_rejected"
      };
    }
    if (!data.organization_id || data.organization_id !== this.organizationId) {
      return {
        valid: false,
        tier: "free",
        source: "rejected",
        organizationId: this.organizationId,
        keyId: data.id,
        reason: "org_mismatch"
      };
    }
    if (data.status !== "granted") {
      return {
        valid: false,
        tier: "free",
        source: "rejected",
        organizationId: this.organizationId,
        keyId: data.id,
        reason: data.status === "revoked" || data.status === "disabled" ? "license_revoked" : "polar_rejected"
      };
    }
    if (data.expires_at) {
      const expMs = Date.parse(data.expires_at);
      if (Number.isFinite(expMs) && now >= expMs) {
        return {
          valid: false,
          tier: "free",
          source: "rejected",
          organizationId: this.organizationId,
          keyId: data.id,
          expiresAt: data.expires_at,
          reason: "license_expired"
        };
      }
    }
    if (typeof data.limit_usage === "number" && typeof data.usage === "number" && data.usage > data.limit_usage) {
      return {
        valid: false,
        tier: "free",
        source: "rejected",
        organizationId: this.organizationId,
        keyId: data.id,
        reason: "usage_limit_exceeded"
      };
    }
    const result = {
      valid: true,
      tier: inferredTier,
      source: "polar-online",
      organizationId: this.organizationId,
      keyId: data.id,
      expiresAt: data.expires_at ?? null
    };
    this.putCache(cacheKey, result, now);
    return result;
  }
  putCache(cacheKey, result, now) {
    let expiresAtMs = now + this.cacheTtlMs;
    if (result.expiresAt) {
      const expMs = Date.parse(result.expiresAt);
      if (Number.isFinite(expMs)) {
        expiresAtMs = Math.min(expiresAtMs, expMs);
      }
    }
    if (expiresAtMs > now) {
      this.cache.set(cacheKey, { result, expiresAtMs });
    }
  }
};

// src/core/markdown-context.ts
var IGNORE_LINE_RE = /(?:<!--|%%|#|\/\/)\s*vaultshield-ignore-line(?::([A-Za-z0-9_,-]+))?\s*(?:-->|%%)?/i;
var IGNORE_NEXT_LINE_RE = /(?:<!--|%%|#|\/\/)\s*vaultshield-ignore-next-line(?::([A-Za-z0-9_,-]+))?\s*(?:-->|%%)?/i;
var IGNORE_START_RE = /(?:<!--|%%|#|\/\/)\s*vaultshield-ignore-start(?::([A-Za-z0-9_,-]+))?\s*(?:-->|%%)?/i;
var IGNORE_END_RE = /(?:<!--|%%|#|\/\/)\s*vaultshield-ignore-end\s*(?:-->|%%)?/i;
function parseRuleList(raw) {
  if (!raw || raw.trim() === "") {
    return "ALL";
  }
  const items = raw.split(",").map((s) => s.trim().toLowerCase()).filter((s) => s.length > 0);
  if (items.length === 0) {
    return "ALL";
  }
  return new Set(items);
}
function mergeIgnoreEntry(map, lineNumber, addition) {
  const existing = map.get(lineNumber);
  if (existing === "ALL" || addition === "ALL") {
    map.set(lineNumber, "ALL");
    return;
  }
  if (!existing) {
    map.set(lineNumber, new Set(addition));
    return;
  }
  for (const item of addition) {
    existing.add(item);
  }
}
function isLineIgnored(ignoredLines, lineNumber, category, ruleId) {
  const entry = ignoredLines.get(lineNumber);
  if (!entry) {
    return false;
  }
  if (entry === "ALL") {
    return true;
  }
  return entry.has(category.toLowerCase()) || entry.has(ruleId.toLowerCase());
}
function offsetToPosition(lineStarts, offset) {
  const clamped = Math.max(0, offset);
  let low = 0;
  let high = lineStarts.length - 1;
  while (low <= high) {
    const mid = low + high >>> 1;
    const midVal = lineStarts[mid] ?? 0;
    if (midVal <= clamped) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  const lineIndex = Math.max(0, high);
  const lineStart = lineStarts[lineIndex] ?? 0;
  return {
    line: lineIndex + 1,
    column: clamped - lineStart + 1
  };
}
function parseMarkdownDocument(text) {
  const lineStarts = [];
  const rawLines = [];
  let pos = 0;
  while (pos <= text.length) {
    const nl = text.indexOf("\n", pos);
    if (nl === -1) {
      const raw = text.slice(pos).replace(/\r$/, "");
      lineStarts.push(pos);
      rawLines.push({ start: pos, end: pos + raw.length, raw });
      break;
    }
    const hasCr = nl > pos && text.charCodeAt(nl - 1) === 13;
    const lineEnd = hasCr ? nl - 1 : nl;
    lineStarts.push(pos);
    rawLines.push({ start: pos, end: lineEnd, raw: text.slice(pos, lineEnd) });
    pos = nl + 1;
    if (pos === text.length) {
      lineStarts.push(pos);
      rawLines.push({ start: pos, end: pos, raw: "" });
      break;
    }
  }
  let frontmatterEndLineIndex = -1;
  if (rawLines.length >= 2 && rawLines[0]?.raw.trim() === "---") {
    for (let i = 1; i < rawLines.length; i++) {
      const trimmed = rawLines[i]?.raw.trim() ?? "";
      if (trimmed === "---" || trimmed === "...") {
        frontmatterEndLineIndex = i;
        break;
      }
    }
  }
  const frontmatterRange = frontmatterEndLineIndex > 0 ? {
    start: 0,
    end: rawLines[frontmatterEndLineIndex]?.end ?? 0
  } : null;
  const lines = [];
  const frontmatterEntries = [];
  const codeBlockRanges = [];
  const inlineCodeSpans = [];
  const wikilinkSpans = [];
  const ignoredLines = /* @__PURE__ */ new Map();
  let inCodeBlock = false;
  let fenceChar = "";
  let fenceLen = 0;
  let codeBlockLang = "";
  let codeBlockStart = 0;
  let activeCalloutType;
  let ignoreBlockRules = null;
  for (let i = 0; i < rawLines.length; i++) {
    const info = rawLines[i];
    const lineNumber = i + 1;
    const raw = info.raw;
    if (IGNORE_END_RE.test(raw)) {
      ignoreBlockRules = null;
    }
    const startMatch = IGNORE_START_RE.exec(raw);
    if (startMatch) {
      ignoreBlockRules = parseRuleList(startMatch[1]);
    }
    if (ignoreBlockRules !== null) {
      mergeIgnoreEntry(ignoredLines, lineNumber, ignoreBlockRules);
    }
    const sameLineMatch = IGNORE_LINE_RE.exec(raw);
    if (sameLineMatch) {
      mergeIgnoreEntry(ignoredLines, lineNumber, parseRuleList(sameLineMatch[1]));
    }
    const nextLineMatch = IGNORE_NEXT_LINE_RE.exec(raw);
    if (nextLineMatch) {
      mergeIgnoreEntry(
        ignoredLines,
        lineNumber + 1,
        parseRuleList(nextLineMatch[1])
      );
    }
    if (frontmatterEndLineIndex > 0 && i <= frontmatterEndLineIndex) {
      let fmKey;
      if (i > 0 && i < frontmatterEndLineIndex) {
        const kvMatch = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(raw);
        if (kvMatch) {
          const key = kvMatch[1];
          const rest = kvMatch[2] ?? "";
          fmKey = key;
          if (rest.trim().length > 0) {
            const colonIdx = raw.indexOf(":");
            const leadingSpaces = raw.slice(colonIdx + 1).search(/\S/);
            const valueStart = info.start + colonIdx + 1 + Math.max(0, leadingSpaces);
            let cleanValue = rest.trim();
            let valueEnd = valueStart + cleanValue.length;
            if (cleanValue.startsWith('"') && cleanValue.endsWith('"') && cleanValue.length >= 2 || cleanValue.startsWith("'") && cleanValue.endsWith("'") && cleanValue.length >= 2) {
              cleanValue = cleanValue.slice(1, -1);
              valueEnd = valueEnd - 1;
              frontmatterEntries.push({
                key,
                rawValue: cleanValue,
                valueStart: valueStart + 1,
                valueEnd,
                line: lineNumber
              });
            } else {
              const commentIdx = cleanValue.search(/\s+#/);
              if (commentIdx > 0) {
                cleanValue = cleanValue.slice(0, commentIdx).trimEnd();
                valueEnd = valueStart + cleanValue.length;
              }
              frontmatterEntries.push({
                key,
                rawValue: cleanValue,
                valueStart,
                valueEnd,
                line: lineNumber
              });
            }
          }
        }
      }
      lines.push({
        lineNumber,
        start: info.start,
        end: info.end,
        raw,
        context: "frontmatter",
        frontmatterKey: fmKey
      });
      continue;
    }
    const strippedQuote = raw.replace(/^\s*(?:>\s*)+/, "");
    if (!inCodeBlock) {
      const openFence = /^\s*(`{3,}|~{3,})([^\r\n]*)$/.exec(strippedQuote);
      if (openFence) {
        const marker = openFence[1];
        const lang = (openFence[2] ?? "").trim().split(/\s+/)[0] ?? "";
        if (!(marker[0] === "`" && (openFence[2] ?? "").includes("`"))) {
          inCodeBlock = true;
          fenceChar = marker[0];
          fenceLen = marker.length;
          codeBlockLang = lang.toLowerCase();
          codeBlockStart = info.start;
          lines.push({
            lineNumber,
            start: info.start,
            end: info.end,
            raw,
            context: "code_block",
            codeLanguage: codeBlockLang,
            calloutType: activeCalloutType
          });
          continue;
        }
      }
    } else {
      const closeTrimmed = strippedQuote.trim();
      const isClosingFence = closeTrimmed.length >= fenceLen && closeTrimmed.split("").every((ch) => ch === fenceChar);
      lines.push({
        lineNumber,
        start: info.start,
        end: info.end,
        raw,
        context: "code_block",
        codeLanguage: codeBlockLang,
        calloutType: activeCalloutType
      });
      if (isClosingFence) {
        codeBlockRanges.push({
          start: codeBlockStart,
          end: info.end,
          language: codeBlockLang
        });
        inCodeBlock = false;
        fenceChar = "";
        fenceLen = 0;
        codeBlockLang = "";
      }
      continue;
    }
    const calloutStart = /^\s*>\s*\[!([A-Za-z0-9_-]+)\][+-]?/.exec(raw);
    if (calloutStart) {
      activeCalloutType = calloutStart[1].toLowerCase();
    } else if (!/^\s*>/.test(raw)) {
      activeCalloutType = void 0;
    }
    lines.push({
      lineNumber,
      start: info.start,
      end: info.end,
      raw,
      context: activeCalloutType ? "callout" : "prose",
      calloutType: activeCalloutType
    });
    const lineInlineSpans = findInlineCodeSpansOnLine(raw, info.start);
    for (const sp of lineInlineSpans) {
      inlineCodeSpans.push(sp);
    }
    const lineWikilinks = findWikilinksOnLine(raw, info.start, lineInlineSpans);
    for (const wl of lineWikilinks) {
      wikilinkSpans.push(wl);
    }
  }
  if (inCodeBlock && rawLines.length > 0) {
    codeBlockRanges.push({
      start: codeBlockStart,
      end: rawLines[rawLines.length - 1].end,
      language: codeBlockLang
    });
  }
  return {
    text,
    lineStarts,
    lines,
    frontmatterRange,
    frontmatterEntries,
    codeBlockRanges,
    inlineCodeSpans,
    wikilinkSpans,
    ignoredLines
  };
}
function findInlineCodeSpansOnLine(line, baseOffset) {
  const spans = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] === "`") {
      let tickCount = 0;
      while (i + tickCount < line.length && line[i + tickCount] === "`") {
        tickCount++;
      }
      const openEnd = i + tickCount;
      let j = openEnd;
      let foundClose = -1;
      while (j < line.length) {
        if (line[j] === "`") {
          let closeCount = 0;
          while (j + closeCount < line.length && line[j + closeCount] === "`") {
            closeCount++;
          }
          if (closeCount === tickCount) {
            foundClose = j + closeCount;
            break;
          }
          j += closeCount;
        } else {
          j++;
        }
      }
      if (foundClose !== -1) {
        spans.push({
          start: baseOffset + i,
          end: baseOffset + foundClose
        });
        i = foundClose;
      } else {
        i = openEnd;
      }
    } else {
      i++;
    }
  }
  return spans;
}
function findWikilinksOnLine(line, baseOffset, inlineSpans) {
  const results = [];
  const wikiRe = /(!?)\[\[([^\]\r\n]+)\]\]/g;
  let match;
  while ((match = wikiRe.exec(line)) !== null) {
    const absStart = baseOffset + match.index;
    const absEnd = absStart + match[0].length;
    const insideInlineCode = inlineSpans.some(
      (sp) => absStart >= sp.start && absEnd <= sp.end
    );
    if (insideInlineCode) {
      continue;
    }
    const inner = match[2] ?? "";
    const pipeIdx = inner.indexOf("|");
    const target = pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner;
    const alias = pipeIdx >= 0 ? inner.slice(pipeIdx + 1) : void 0;
    results.push({
      start: absStart,
      end: absEnd,
      target,
      alias,
      isEmbed: match[1] === "!"
    });
  }
  return results;
}
function getContextAtRange(doc, start, end) {
  const pos = offsetToPosition(doc.lineStarts, start);
  const lineMeta = doc.lines[pos.line - 1];
  if (lineMeta?.context === "frontmatter") {
    return {
      context: "frontmatter",
      contextDetail: lineMeta.frontmatterKey
    };
  }
  if (lineMeta?.context === "code_block") {
    return {
      context: "code_block",
      contextDetail: lineMeta.codeLanguage || "plain"
    };
  }
  for (const wl of doc.wikilinkSpans) {
    if (start >= wl.start && end <= wl.end) {
      return {
        context: "wikilink",
        contextDetail: wl.target
      };
    }
  }
  for (const sp of doc.inlineCodeSpans) {
    if (start >= sp.start && end <= sp.end) {
      return {
        context: "inline_code"
      };
    }
  }
  if (lineMeta?.context === "callout") {
    return {
      context: "callout",
      contextDetail: lineMeta.calloutType
    };
  }
  return { context: "prose" };
}

// src/core/validators.ts
var IBAN_COUNTRY_LENGTHS = {
  AD: 24,
  AE: 23,
  AL: 28,
  AT: 20,
  AZ: 28,
  BA: 20,
  BE: 16,
  BG: 22,
  BH: 22,
  BR: 29,
  BY: 28,
  CH: 21,
  CR: 22,
  CY: 28,
  CZ: 24,
  DE: 22,
  DK: 18,
  DO: 28,
  EE: 20,
  EG: 29,
  ES: 24,
  FI: 18,
  FO: 18,
  FR: 27,
  GB: 22,
  GE: 22,
  GI: 23,
  GL: 18,
  GR: 27,
  GT: 28,
  HR: 21,
  HU: 28,
  IE: 22,
  IL: 23,
  IQ: 23,
  IS: 26,
  IT: 27,
  JO: 30,
  KW: 30,
  KZ: 20,
  LB: 28,
  LC: 32,
  LI: 21,
  LT: 20,
  LU: 20,
  LV: 21,
  LY: 25,
  MC: 27,
  MD: 24,
  ME: 22,
  MK: 19,
  MR: 27,
  MT: 31,
  MU: 30,
  NL: 18,
  NO: 15,
  PK: 24,
  PL: 28,
  PS: 29,
  PT: 25,
  QA: 29,
  RO: 24,
  RS: 22,
  SA: 24,
  SC: 31,
  SD: 18,
  SE: 24,
  SI: 19,
  SK: 24,
  SM: 27,
  ST: 25,
  SV: 28,
  TL: 23,
  TN: 24,
  TR: 26,
  UA: 29,
  VA: 22,
  VG: 24,
  XK: 20
};
var EXAMPLE_EMAIL_DOMAINS = /* @__PURE__ */ new Set([
  "example.com",
  "example.org",
  "example.net",
  "example.edu",
  "test.local",
  "localhost",
  "invalid",
  "test.invalid",
  "sample.invalid"
]);
var PLACEHOLDER_TOKENS = [
  "example",
  "sample",
  "dummy",
  "placeholder",
  "changeme",
  "change-me",
  "change_me",
  "replace-me",
  "replace_me",
  "insert-here",
  "insert_here",
  "redacted",
  "not-a-secret",
  "not_a_secret",
  "fake-key",
  "fake_key",
  "test-only",
  ["to", "do"].join(""),
  "none",
  "null",
  "undefined",
  "true",
  "false"
];
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
var ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
var SEMVER_RE = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
var IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
function isUuid(value) {
  return UUID_RE.test(value.trim());
}
function isIsoDateOrTimestamp(value) {
  return ISO_DATE_RE.test(value.trim());
}
function isSemver(value) {
  return SEMVER_RE.test(value.trim());
}
function isIpv4(value) {
  return IPV4_RE.test(value.trim());
}
function shannonEntropy(input) {
  if (input.length === 0) {
    return 0;
  }
  const counts = /* @__PURE__ */ new Map();
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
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
function isPlaceholderValue(raw) {
  const trimmed = raw.trim().replace(/^['"`]|['"`]$/g, "");
  if (trimmed.length === 0) {
    return true;
  }
  if (/^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?$/.test(trimmed) || /^process\.env\.[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed) || /^<[^>]{1,64}>$/.test(trimmed) || /^\{\{[^}]{1,64}\}\}$/.test(trimmed) || /^\[REDACTED(?::[A-Z0-9_-]+)?\]$/.test(trimmed) || /^\[[A-Z_]+_\d+\]$/.test(trimmed)) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  if (PLACEHOLDER_TOKENS.includes(lower)) {
    return true;
  }
  if (lower.startsWith("your-") || lower.startsWith("my-fake-") || lower.includes("placeholder") || lower.includes("changeme") || lower.includes("replace_with") || lower.includes("replace-with")) {
    return true;
  }
  if (/^(.)\1{5,}$/.test(trimmed)) {
    return true;
  }
  return false;
}
function isExampleEmailDomain(email) {
  const atIdx = email.lastIndexOf("@");
  if (atIdx < 0) {
    return false;
  }
  const domain = email.slice(atIdx + 1).toLowerCase();
  if (EXAMPLE_EMAIL_DOMAINS.has(domain)) {
    return true;
  }
  return domain.endsWith(".example") || domain.endsWith(".example.com") || domain.endsWith(".invalid") || domain.endsWith(".localhost");
}
function isKnownCardBin(digits) {
  const len = digits.length;
  if (digits.startsWith("4") && (len === 13 || len === 16 || len === 19)) {
    return true;
  }
  if (len === 16) {
    const p2 = Number(digits.slice(0, 2));
    const p4 = Number(digits.slice(0, 4));
    if (p2 >= 51 && p2 <= 55 || p4 >= 2221 && p4 <= 2720) {
      return true;
    }
    const p3 = Number(digits.slice(0, 3));
    if (digits.startsWith("6011") || digits.startsWith("65") || p3 >= 644 && p3 <= 649) {
      return true;
    }
    if (p4 >= 3528 && p4 <= 3589) {
      return true;
    }
  }
  if (len === 15 && (digits.startsWith("34") || digits.startsWith("37"))) {
    return true;
  }
  if (len === 14) {
    const p3 = Number(digits.slice(0, 3));
    if (p3 >= 300 && p3 <= 305 || digits.startsWith("36") || digits.startsWith("38")) {
      return true;
    }
  }
  if (digits.startsWith("62") && len >= 16 && len <= 19) {
    return true;
  }
  return false;
}
function isValidLuhnCard(raw) {
  const digits = raw.replace(/[\s-]/g, "");
  if (!/^\d{13,19}$/.test(digits)) {
    return false;
  }
  if (/^(\d)\1+$/.test(digits)) {
    return false;
  }
  if ("01234567890123456789".includes(digits) || "98765432109876543210".includes(digits)) {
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
function isValidIban(raw) {
  const cleaned = raw.replace(/[\s-]/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(cleaned)) {
    return false;
  }
  const country = cleaned.slice(0, 2);
  const expectedLen = IBAN_COUNTRY_LENGTHS[country];
  if (!expectedLen || cleaned.length !== expectedLen) {
    return false;
  }
  const rearranged = cleaned.slice(4) + cleaned.slice(0, 4);
  let remainder = 0;
  for (let i = 0; i < rearranged.length; i++) {
    const code = rearranged.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      remainder = (remainder * 10 + (code - 48)) % 97;
    } else if (code >= 65 && code <= 90) {
      const val = code - 55;
      remainder = (remainder * 100 + val) % 97;
    } else {
      return false;
    }
  }
  return remainder === 1;
}
var B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function decodeBase64ToUtf8(input, urlSafe = false) {
  let normalized = input.trim();
  if (urlSafe) {
    normalized = normalized.replace(/-/g, "+").replace(/_/g, "/");
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) {
    return null;
  }
  const mod = normalized.length % 4;
  if (mod === 1) {
    return null;
  }
  if (mod > 0) {
    normalized += "=".repeat(4 - mod);
  }
  const bytes = [];
  for (let i = 0; i < normalized.length; i += 4) {
    const c1 = B64_ALPHABET.indexOf(normalized[i]);
    const c2 = B64_ALPHABET.indexOf(normalized[i + 1]);
    const c3 = normalized[i + 2] === "=" ? -1 : B64_ALPHABET.indexOf(normalized[i + 2]);
    const c4 = normalized[i + 3] === "=" ? -1 : B64_ALPHABET.indexOf(normalized[i + 3]);
    if (c1 < 0 || c2 < 0 || normalized[i + 2] !== "=" && c3 < 0 || normalized[i + 3] !== "=" && c4 < 0) {
      return null;
    }
    bytes.push(c1 << 2 | c2 >> 4);
    if (c3 >= 0) {
      bytes.push((c2 & 15) << 4 | c3 >> 2);
    }
    if (c4 >= 0) {
      bytes.push((c3 & 3) << 6 | c4);
    }
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    return null;
  }
}
function isValidJwt(token) {
  const parts = token.split(".");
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
  let headerObj;
  try {
    headerObj = JSON.parse(headerStr);
  } catch {
    return false;
  }
  if (typeof headerObj !== "object" || headerObj === null || Array.isArray(headerObj)) {
    return false;
  }
  const headerRecord = headerObj;
  if (typeof headerRecord.alg !== "string" && typeof headerRecord.enc !== "string") {
    return false;
  }
  const payloadStr = decodeBase64ToUtf8(payloadPart, true);
  if (!payloadStr) {
    return false;
  }
  try {
    const payloadObj = JSON.parse(payloadStr);
    return typeof payloadObj === "object" && payloadObj !== null;
  } catch {
    return false;
  }
}
function isValidBasicAuthToken(b64Token, suppressHarmlessExamples) {
  if (b64Token.length < 8) {
    return false;
  }
  const decoded = decodeBase64ToUtf8(b64Token, false);
  if (!decoded) {
    return false;
  }
  const colon = decoded.indexOf(":");
  if (colon <= 0 || colon >= decoded.length - 1) {
    return false;
  }
  for (let i = 0; i < decoded.length; i++) {
    const code = decoded.charCodeAt(i);
    if (code < 32 || code > 126) {
      return false;
    }
  }
  if (suppressHarmlessExamples) {
    const user = decoded.slice(0, colon).toLowerCase();
    const pass = decoded.slice(colon + 1).toLowerCase();
    if ((user === "user" || user === "username" || user === "example") && (pass === "pass" || pass === "password" || pass === "example" || pass === "secret")) {
      return false;
    }
  }
  return true;
}
function isLikelyPhoneNumber(raw, lineContext, suppressHarmlessExamples) {
  const trimmed = raw.trim();
  if (isIsoDateOrTimestamp(trimmed) || isIpv4(trimmed) || isSemver(trimmed)) {
    return false;
  }
  if (/^(?:19|20)\d{2}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(trimmed)) {
    return false;
  }
  if (/^\d{1,2}[-/.]\d{1,2}[-/.](?:19|20)\d{2}$/.test(trimmed)) {
    return false;
  }
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) {
    return false;
  }
  if (/^(\d)\1+$/.test(digits)) {
    return false;
  }
  if (suppressHarmlessExamples) {
    const last7 = digits.slice(-7);
    if (last7.startsWith("55501")) {
      return false;
    }
    if (digits === "1234567890" || digits === "0123456789") {
      return false;
    }
  }
  const hasPlus = trimmed.startsWith("+");
  const hasParens = /\(\d{2,4}\)/.test(trimmed);
  const separatorMatches = trimmed.match(/[\s.-]/g);
  const sepCount = separatorMatches ? separatorMatches.length : 0;
  if (hasPlus) {
    return digits.length >= 10 && digits.length <= 15 && sepCount >= 1;
  }
  if (hasParens) {
    return digits.length >= 10 && digits.length <= 12;
  }
  if (sepCount >= 2 && digits.length >= 10 && digits.length <= 12) {
    if (trimmed.includes(".") && /^\d+\.\d+\.\d+\.\d+$/.test(trimmed)) {
      return false;
    }
    const hasPhoneCue = /(?:phone|tel|mobile|cell|call|whatsapp|hotline|contact|s[đd]t|dien thoai|fax)/i.test(
      lineContext
    );
    const isClassicPhoneShape = /^(?:0\d{2,3}|\d{3})[\s-]\d{3}[\s-]\d{3,4}$/.test(trimmed);
    return isClassicPhoneShape || hasPhoneCue;
  }
  return false;
}
function isSafeCustomRegex(pattern) {
  if (!pattern || pattern.trim().length === 0) {
    return { safe: false, reason: "Pattern cannot be empty." };
  }
  if (pattern.length > 256) {
    return { safe: false, reason: "Pattern exceeds 256-character limit." };
  }
  const nestedQuantifierRe = /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\d+,\d*\})/;
  if (nestedQuantifierRe.test(pattern)) {
    return {
      safe: false,
      reason: "Nested quantifiers are blocked to prevent ReDoS."
    };
  }
  const repeatedAltRe = /\((?:[^()\\]|\\.)*\|(?:[^()\\]|\\.)*\)\s*[+*]/;
  if (repeatedAltRe.test(pattern)) {
    return {
      safe: false,
      reason: "Quantified alternation groups are blocked to prevent ReDoS."
    };
  }
  try {
    const compiled = new RegExp(pattern, "g");
    if (compiled.test("")) {
      return {
        safe: false,
        reason: "Pattern must not match empty strings."
      };
    }
  } catch (err) {
    return {
      safe: false,
      reason: `Invalid regular expression: ${err instanceof Error ? err.message : String(err)}`
    };
  }
  return { safe: true };
}
function maskSecretPreview(raw) {
  const clean = raw.replace(/\r?\n/g, " ").trim();
  if (clean.length <= 8) {
    return "*".repeat(Math.max(4, clean.length));
  }
  if (clean.length <= 14) {
    return `${clean.slice(0, 3)}***${clean.slice(-2)}`;
  }
  return `${clean.slice(0, 4)}***${clean.slice(-4)}`;
}

// src/core/scanner.ts
var ALL_FINDING_CATEGORIES = [
  "api_key",
  "private_key",
  "jwt",
  "auth_header",
  "db_uri",
  "url_secret",
  "credit_card",
  "iban",
  "email",
  "phone",
  "generic_secret",
  "custom"
];
var DEFAULT_MAX_FILE_BYTES = 2 * 1024 * 1024;
var BUILTIN_RULE_CATALOG = [
  {
    id: "VS-PEM-001",
    category: "private_key",
    severity: "critical",
    label: "PEM Private Key",
    description: "Detects RSA, EC, DSA, OpenSSH, PGP, or encrypted PEM private key blocks.",
    placeholderTag: "PRIVATE_KEY"
  },
  {
    id: "VS-KEY-001",
    category: "api_key",
    severity: "critical",
    label: "OpenAI API Key",
    description: "Detects OpenAI project, service account, or legacy API keys.",
    placeholderTag: "OPENAI_KEY"
  },
  {
    id: "VS-KEY-002",
    category: "api_key",
    severity: "critical",
    label: "Anthropic API Key",
    description: "Detects Anthropic Claude API keys.",
    placeholderTag: "ANTHROPIC_KEY"
  },
  {
    id: "VS-KEY-003",
    category: "api_key",
    severity: "critical",
    label: "AWS Access Key ID",
    description: "Detects AWS IAM or STS access key identifiers.",
    placeholderTag: "AWS_KEY"
  },
  {
    id: "VS-KEY-004",
    category: "api_key",
    severity: "critical",
    label: "GitHub Token",
    description: "Detects GitHub personal access, OAuth, app, or fine-grained tokens.",
    placeholderTag: "GITHUB_TOKEN"
  },
  {
    id: "VS-KEY-005",
    category: "api_key",
    severity: "critical",
    label: "Stripe Secret / Webhook Key",
    description: "Detects Stripe live secret, restricted, or webhook signing keys.",
    placeholderTag: "STRIPE_KEY"
  },
  {
    id: "VS-KEY-006",
    category: "api_key",
    severity: "critical",
    label: "Slack Token",
    description: "Detects Slack bot, user, workspace, or app-level tokens.",
    placeholderTag: "SLACK_TOKEN"
  },
  {
    id: "VS-KEY-007",
    category: "api_key",
    severity: "high",
    label: "Google Cloud / Gemini API Key",
    description: "Detects Google API keys.",
    placeholderTag: "GOOGLE_API_KEY"
  },
  {
    id: "VS-KEY-008",
    category: "api_key",
    severity: "critical",
    label: "Provider API Token (Polar / HF / Groq / npm / PyPI / Resend / SendGrid)",
    description: "Detects high-risk SaaS and package registry tokens.",
    placeholderTag: "API_KEY"
  },
  {
    id: "VS-DB-001",
    category: "db_uri",
    severity: "critical",
    label: "Database Connection URI with Credentials",
    description: "Detects PostgreSQL, MySQL, MongoDB, Redis, AMQP, or MSSQL connection strings embedding passwords.",
    placeholderTag: "DB_URI"
  },
  {
    id: "VS-JWT-001",
    category: "jwt",
    severity: "high",
    label: "JSON Web Token (JWT)",
    description: "Detects structurally verified three-part JWT tokens with JSON headers and payloads.",
    placeholderTag: "JWT"
  },
  {
    id: "VS-AUTH-001",
    category: "auth_header",
    severity: "high",
    label: "HTTP Bearer Token",
    description: "Detects HTTP Authorization Bearer tokens.",
    placeholderTag: "BEARER_TOKEN"
  },
  {
    id: "VS-AUTH-002",
    category: "auth_header",
    severity: "high",
    label: "HTTP Basic Auth Credentials",
    description: "Detects Base64-encoded HTTP Basic credentials decoding to username:password.",
    placeholderTag: "BASIC_AUTH"
  },
  {
    id: "VS-URL-001",
    category: "url_secret",
    severity: "high",
    label: "Sensitive URL Query Parameter",
    description: "Detects secrets, tokens, or API keys embedded in URL query strings.",
    placeholderTag: "URL_SECRET"
  },
  {
    id: "VS-CARD-001",
    category: "credit_card",
    severity: "high",
    label: "Payment Card Number (Luhn Verified)",
    description: "Detects payment card numbers passing both BIN prefix and Luhn checksum validation.",
    placeholderTag: "CREDIT_CARD"
  },
  {
    id: "VS-IBAN-001",
    category: "iban",
    severity: "high",
    label: "IBAN Bank Account (MOD-97 Verified)",
    description: "Detects international bank account numbers passing ISO 13616 length and MOD-97 checks.",
    placeholderTag: "IBAN"
  },
  {
    id: "VS-SEC-001",
    category: "generic_secret",
    severity: "high",
    label: "Frontmatter / Env Secret Assignment",
    description: "Detects high-entropy credentials assigned to sensitive YAML frontmatter or .env keys.",
    placeholderTag: "SECRET"
  },
  {
    id: "VS-PII-001",
    category: "email",
    severity: "medium",
    label: "Email Address",
    description: "Detects email addresses while ignoring image @2x suffixes and RFC 2606 example domains.",
    placeholderTag: "EMAIL"
  },
  {
    id: "VS-PII-002",
    category: "phone",
    severity: "medium",
    label: "Phone Number",
    description: "Detects formatted international and local phone numbers while rejecting dates, IPs, and versions.",
    placeholderTag: "PHONE"
  }
];
var PROVIDER_KEY_PATTERNS = [
  {
    ruleId: "VS-KEY-002",
    label: "Anthropic API Key",
    placeholderTag: "ANTHROPIC_KEY",
    severity: "critical",
    regex: /\bsk-ant-(?:api\d{2}|admin\d{2})-[A-Za-z0-9_-]{20,120}\b/g
  },
  {
    ruleId: "VS-KEY-001",
    label: "OpenAI API Key",
    placeholderTag: "OPENAI_KEY",
    severity: "critical",
    regex: /\bsk-(?:proj|svcacct|live|none)-[A-Za-z0-9_-]{20,160}\b|\bsk-[A-Za-z0-9]{20,}T3BlbkFJ[A-Za-z0-9]{20,}\b/g
  },
  {
    ruleId: "VS-KEY-003",
    label: "AWS Access Key ID",
    placeholderTag: "AWS_KEY",
    severity: "critical",
    regex: /\b(?:AKIA|ASIA|AGPA|AIDA|AROA|AIPA|ANPA|ANVA)[0-9A-Z]{16}\b/g
  },
  {
    ruleId: "VS-KEY-004",
    label: "GitHub Token",
    placeholderTag: "GITHUB_TOKEN",
    severity: "critical",
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,255}\b|\bgithub_pat_[A-Za-z0-9_]{22,255}\b/g
  },
  {
    ruleId: "VS-KEY-005",
    label: "Stripe Secret / Webhook Key",
    placeholderTag: "STRIPE_KEY",
    severity: "critical",
    regex: /\b(?:sk_live|rk_live|whsec)_[A-Za-z0-9]{20,128}\b/g
  },
  {
    ruleId: "VS-KEY-006",
    label: "Slack Token",
    placeholderTag: "SLACK_TOKEN",
    severity: "critical",
    regex: /\bxox(?:b|p|a|r|s)-[0-9]{8,14}-[0-9A-Za-z-]{12,80}\b|\bxapp-\d-[A-Z0-9]{8,16}-\d{10,16}-[A-Za-z0-9]{20,80}\b/g
  },
  {
    ruleId: "VS-KEY-007",
    label: "Google Cloud / Gemini API Key",
    placeholderTag: "GOOGLE_API_KEY",
    severity: "high",
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/g
  },
  {
    ruleId: "VS-KEY-008",
    label: "Provider API Token",
    placeholderTag: "API_KEY",
    severity: "critical",
    regex: /\b(?:polar_oat_[A-Za-z0-9_-]{20,128}|hf_[A-Za-z0-9]{24,64}|gsk_[A-Za-z0-9]{24,80}|pplx-[A-Za-z0-9]{24,80}|re_[A-Za-z0-9_]{24,80}|npm_[A-Za-z0-9]{30,64}|pypi-[A-Za-z0-9_-]{32,200}|SG\.[A-Za-z0-9_-]{16,32}\.[A-Za-z0-9_-]{20,64})\b/g
  }
];
var PEM_PRIVATE_KEY_RE = /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----[\s\S]{16,8192}?-----END (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/g;
var DB_URI_RE = /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|mssql|sqlserver):\/\/([^:\s/@'"`<>]{1,64}):([^@\s'"`<>]{2,128})@([A-Za-z0-9._-]+(?::\d{1,5})?(?:\/[^\s'"`<>)]*)?)/gi;
var JWT_CANDIDATE_RE = /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{8,}\b/g;
var BEARER_HEADER_RE = /\bBearer[ \t]+([A-Za-z0-9._~+/=-]{16,512})/g;
var BASIC_HEADER_RE = /\bBasic[ \t]+([A-Za-z0-9+/]{8,256}={0,2})\b/g;
var URL_RE = /https?:\/\/[^\s<>'"`)\]]+/gi;
var SENSITIVE_QUERY_KEYS = /* @__PURE__ */ new Set([
  "api_key",
  "apikey",
  "api-key",
  "x-api-key",
  "token",
  "access_token",
  "refresh_token",
  "id_token",
  "auth",
  "auth_token",
  "secret",
  "client_secret",
  "password",
  "passwd",
  "pwd",
  "key",
  "sig",
  "signature",
  "session",
  "session_id",
  "jwt",
  "webhook_secret",
  "private_key"
]);
var SENSITIVE_ASSIGNMENT_KEY_RE = /(?:^|[_.-])(?:api[_-]?key|apikey|secret(?:[_-]?key)?|access[_-]?token|refresh[_-]?token|auth[_-]?token|bearer[_-]?token|client[_-]?secret|webhook[_-]?secret|signing[_-]?secret|encryption[_-]?key|master[_-]?key|private[_-]?key|jwt[_-]?secret|db[_-]?password|database[_-]?password|postgres[_-]?password|mysql[_-]?password|redis[_-]?password|password|passwd|pwd|bot[_-]?token|service[_-]?role[_-]?key|dsn|connection[_-]?string)$/i;
var ENV_ASSIGNMENT_RE = /(?:^|[\s;])(?:export\s+)?([A-Za-z][A-Za-z0-9_.-]{2,48})\s*=\s*(?:"([^"\r\n]{6,200})"|'([^'\r\n]{6,200})'|([^\s#,;'"`]{6,200}))/gm;
var CARD_CANDIDATE_RE = /(?<![0-9A-Za-z._-])(?:\d[ -]?){13,19}(?![0-9A-Za-z._-])/g;
var IBAN_CANDIDATE_RE = /(?<![A-Za-z0-9])[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]{2,4}){3,9}(?![A-Za-z0-9])/g;
var EMAIL_RE = /(?<![A-Za-z0-9._%+-])([A-Za-z0-9][A-Za-z0-9._%+-]{0,63}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,16})(?![A-Za-z0-9._%+-])/g;
var NON_EMAIL_EXTENSIONS = /* @__PURE__ */ new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "ico",
  "pdf",
  "md",
  "txt",
  "json",
  "yaml",
  "yml",
  "canvas",
  "mp4",
  "mp3",
  "wav",
  "zip"
]);
var PHONE_CANDIDATE_RE = /(?<![0-9A-Za-z._/+-])(?:\+\d{1,3}[\s.-]?(?:\(\d{1,4}\)[\s.-]?)?(?:\d[\s.-]?){7,13}\d|\(\d{2,4}\)[\s.-]?\d{3,4}[\s.-]?\d{3,4}|(?:0\d{2,3}|\d{3})[\s-]\d{3}[\s-]\d{3,4})(?![0-9A-Za-z._/-])/g;
function normalizeVaultPath(rawPath) {
  return rawPath.replace(/\\/g, "/").replace(/^\.\/+/, "").replace(/^\/+/, "");
}
function matchGlobPath(filePath, pattern) {
  const normFile = normalizeVaultPath(filePath);
  const normPattern = normalizeVaultPath(pattern.trim());
  if (!normPattern) {
    return false;
  }
  if (normPattern.endsWith("/")) {
    return normFile.startsWith(normPattern);
  }
  let regexStr = "^";
  for (let i = 0; i < normPattern.length; i++) {
    const ch = normPattern[i];
    const next = normPattern[i + 1];
    if (ch === "*" && next === "*") {
      if (normPattern[i + 2] === "/") {
        regexStr += "(?:.*/)?";
        i += 2;
      } else {
        regexStr += ".*";
        i += 1;
      }
    } else if (ch === "*") {
      regexStr += "[^/]*";
    } else if (ch === "?") {
      regexStr += "[^/]";
    } else if ("\\^$.|+()[]{}".includes(ch)) {
      regexStr += `\\${ch}`;
    } else {
      regexStr += ch;
    }
  }
  regexStr += "$";
  try {
    return new RegExp(regexStr, "i").test(normFile);
  } catch {
    return false;
  }
}
function isPathAllowlisted(filePath, allowlistPaths) {
  if (!allowlistPaths || allowlistPaths.length === 0) {
    return false;
  }
  return allowlistPaths.some((glob) => matchGlobPath(filePath, glob));
}
function resolveEnabledCategories(opt) {
  if (!opt) {
    return new Set(ALL_FINDING_CATEGORIES);
  }
  return new Set(opt);
}
function isInsideWikilink(doc, start, end) {
  return doc.wikilinkSpans.some((wl) => start >= wl.start && end <= wl.end);
}
function isLooksLikeSensitiveValue(rawValue, suppressExamples) {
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
  if (/^https?:\/\/[^:@\s]+$/i.test(trimmed)) {
    return false;
  }
  if (/^[a-z]+(?:-[a-z]+){0,2}$/.test(trimmed) && trimmed.length < 18) {
    return false;
  }
  const hasLower = /[a-z]/.test(trimmed);
  const hasUpper = /[A-Z]/.test(trimmed);
  const hasDigit = /\d/.test(trimmed);
  const hasSym = /[^A-Za-z0-9]/.test(trimmed);
  const classCount = Number(hasLower) + Number(hasUpper) + Number(hasDigit) + Number(hasSym);
  const entropy = shannonEntropy(trimmed);
  return entropy >= 2.6 || classCount >= 3 && trimmed.length >= 8;
}
function isPlaceholderDbPassword(password) {
  const lower = password.toLowerCase();
  return isPlaceholderValue(password) || lower === "pass" || lower === "password" || lower === "secret" || lower === "postgres" || lower === "root" || lower === "admin";
}
function collectCandidates(doc, enabled, options) {
  const text = doc.text;
  const suppressExamples = options.suppressHarmlessExamples !== false;
  const candidates = [];
  if (enabled.has("private_key")) {
    PEM_PRIVATE_KEY_RE.lastIndex = 0;
    let m;
    while ((m = PEM_PRIVATE_KEY_RE.exec(text)) !== null) {
      candidates.push({
        ruleId: "VS-PEM-001",
        category: "private_key",
        severity: "critical",
        label: "PEM Private Key",
        placeholderTag: "PRIVATE_KEY",
        match: m[0],
        start: m.index,
        end: m.index + m[0].length,
        priority: 100,
        confidence: "high"
      });
    }
  }
  if (enabled.has("api_key")) {
    for (const pat of PROVIDER_KEY_PATTERNS) {
      pat.regex.lastIndex = 0;
      let m;
      while ((m = pat.regex.exec(text)) !== null) {
        const val = m[0];
        if (suppressExamples && isPlaceholderValue(val)) {
          continue;
        }
        const suffix = val.slice(val.lastIndexOf("-") + 1);
        if (suppressExamples && /^(.)\1{8,}$/.test(suffix)) {
          continue;
        }
        candidates.push({
          ruleId: pat.ruleId,
          category: "api_key",
          severity: pat.severity,
          label: pat.label,
          placeholderTag: pat.placeholderTag,
          match: val,
          start: m.index,
          end: m.index + val.length,
          priority: 95,
          confidence: "high"
        });
      }
    }
  }
  if (enabled.has("db_uri")) {
    DB_URI_RE.lastIndex = 0;
    let m;
    while ((m = DB_URI_RE.exec(text)) !== null) {
      const password = m[2] ?? "";
      if (suppressExamples && isPlaceholderDbPassword(password)) {
        continue;
      }
      candidates.push({
        ruleId: "VS-DB-001",
        category: "db_uri",
        severity: "critical",
        label: "Database Connection URI with Credentials",
        placeholderTag: "DB_URI",
        match: m[0],
        start: m.index,
        end: m.index + m[0].length,
        priority: 92,
        confidence: "high"
      });
    }
  }
  if (enabled.has("jwt")) {
    JWT_CANDIDATE_RE.lastIndex = 0;
    let m;
    while ((m = JWT_CANDIDATE_RE.exec(text)) !== null) {
      const token = m[0];
      if (!isValidJwt(token)) {
        continue;
      }
      candidates.push({
        ruleId: "VS-JWT-001",
        category: "jwt",
        severity: "high",
        label: "JSON Web Token (JWT)",
        placeholderTag: "JWT",
        match: token,
        start: m.index,
        end: m.index + token.length,
        priority: 90,
        confidence: "high"
      });
    }
  }
  if (enabled.has("auth_header")) {
    BEARER_HEADER_RE.lastIndex = 0;
    let m;
    while ((m = BEARER_HEADER_RE.exec(text)) !== null) {
      const token = m[1] ?? "";
      if (suppressExamples && isPlaceholderValue(token)) {
        continue;
      }
      if (isUuid(token) || shannonEntropy(token) < 2.5) {
        continue;
      }
      const tokenOffset = m.index + m[0].indexOf(token);
      candidates.push({
        ruleId: "VS-AUTH-001",
        category: "auth_header",
        severity: "high",
        label: "HTTP Bearer Token",
        placeholderTag: "BEARER_TOKEN",
        match: token,
        start: tokenOffset,
        end: tokenOffset + token.length,
        priority: 85,
        confidence: "high"
      });
    }
    BASIC_HEADER_RE.lastIndex = 0;
    while ((m = BASIC_HEADER_RE.exec(text)) !== null) {
      const b64 = m[1] ?? "";
      if (!isValidBasicAuthToken(b64, suppressExamples)) {
        continue;
      }
      const tokenOffset = m.index + m[0].indexOf(b64);
      candidates.push({
        ruleId: "VS-AUTH-002",
        category: "auth_header",
        severity: "high",
        label: "HTTP Basic Auth Credentials",
        placeholderTag: "BASIC_AUTH",
        match: b64,
        start: tokenOffset,
        end: tokenOffset + b64.length,
        priority: 85,
        confidence: "high"
      });
    }
  }
  if (enabled.has("url_secret")) {
    URL_RE.lastIndex = 0;
    let m;
    while ((m = URL_RE.exec(text)) !== null) {
      const rawUrl = m[0];
      const qIdx = rawUrl.indexOf("?");
      if (qIdx < 0) {
        continue;
      }
      const hashIdx = rawUrl.indexOf("#", qIdx);
      const queryEnd = hashIdx >= 0 ? hashIdx : rawUrl.length;
      let cursor = qIdx + 1;
      while (cursor < queryEnd) {
        const ampIdx = rawUrl.indexOf("&", cursor);
        const segEnd = ampIdx >= 0 && ampIdx < queryEnd ? ampIdx : queryEnd;
        const eqIdx = rawUrl.indexOf("=", cursor);
        if (eqIdx > cursor && eqIdx < segEnd) {
          const paramName = rawUrl.slice(cursor, eqIdx).trim().toLowerCase();
          let paramVal = rawUrl.slice(eqIdx + 1, segEnd);
          while (paramVal.length > 0 && /[.,;:!?)]$/.test(paramVal)) {
            paramVal = paramVal.slice(0, -1);
          }
          if (SENSITIVE_QUERY_KEYS.has(paramName) && paramVal.length >= 8 && !(suppressExamples && isPlaceholderValue(paramVal)) && !isUuid(paramVal) && !isIsoDateOrTimestamp(paramVal)) {
            const absStart = m.index + eqIdx + 1;
            const absEnd = absStart + paramVal.length;
            candidates.push({
              ruleId: "VS-URL-001",
              category: "url_secret",
              severity: "high",
              label: `Sensitive URL Query Parameter (${paramName})`,
              placeholderTag: "URL_SECRET",
              match: paramVal,
              start: absStart,
              end: absEnd,
              priority: 82,
              confidence: "high",
              overrideContext: "url_query",
              overrideContextDetail: paramName
            });
          }
        }
        cursor = segEnd + 1;
      }
    }
  }
  if (enabled.has("credit_card")) {
    CARD_CANDIDATE_RE.lastIndex = 0;
    let m;
    while ((m = CARD_CANDIDATE_RE.exec(text)) !== null) {
      const trimmed = m[0].replace(/^[\s-]+|[\s-]+$/g, "");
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
        ruleId: "VS-CARD-001",
        category: "credit_card",
        severity: "high",
        label: "Payment Card Number (Luhn Verified)",
        placeholderTag: "CREDIT_CARD",
        match: trimmed,
        start: absStart,
        end: absEnd,
        priority: 78,
        confidence: "high"
      });
    }
  }
  if (enabled.has("iban")) {
    IBAN_CANDIDATE_RE.lastIndex = 0;
    let m;
    while ((m = IBAN_CANDIDATE_RE.exec(text)) !== null) {
      const trimmed = m[0].replace(/^[\s-]+|[\s-]+$/g, "");
      const leadShift = m[0].indexOf(trimmed);
      const absStart = m.index + leadShift;
      const absEnd = absStart + trimmed.length;
      if (!isValidIban(trimmed)) {
        continue;
      }
      candidates.push({
        ruleId: "VS-IBAN-001",
        category: "iban",
        severity: "high",
        label: "IBAN Bank Account (MOD-97 Verified)",
        placeholderTag: "IBAN",
        match: trimmed,
        start: absStart,
        end: absEnd,
        priority: 76,
        confidence: "high"
      });
    }
  }
  if (enabled.has("generic_secret")) {
    for (const entry of doc.frontmatterEntries) {
      if (!SENSITIVE_ASSIGNMENT_KEY_RE.test(entry.key)) {
        continue;
      }
      if (!isLooksLikeSensitiveValue(entry.rawValue, suppressExamples)) {
        continue;
      }
      candidates.push({
        ruleId: "VS-SEC-001",
        category: "generic_secret",
        severity: "high",
        label: `Frontmatter Secret (${entry.key})`,
        placeholderTag: "SECRET",
        match: entry.rawValue,
        start: entry.valueStart,
        end: entry.valueEnd,
        priority: 70,
        confidence: "medium",
        overrideContext: "frontmatter",
        overrideContextDetail: entry.key
      });
    }
    ENV_ASSIGNMENT_RE.lastIndex = 0;
    let m;
    while ((m = ENV_ASSIGNMENT_RE.exec(text)) !== null) {
      const key = m[1] ?? "";
      const val = m[2] ?? m[3] ?? m[4] ?? "";
      if (!SENSITIVE_ASSIGNMENT_KEY_RE.test(key)) {
        continue;
      }
      if (!isLooksLikeSensitiveValue(val, suppressExamples)) {
        continue;
      }
      const eqPos = m[0].indexOf("=");
      const valRelStart = m[0].indexOf(val, eqPos + 1);
      if (valRelStart < 0) {
        continue;
      }
      const absStart = m.index + valRelStart;
      const absEnd = absStart + val.length;
      if (isInsideWikilink(doc, absStart, absEnd)) {
        continue;
      }
      const beforeChar = text[m.index + m[0].indexOf(key) - 1] ?? "";
      if (beforeChar === "?" || beforeChar === "&") {
        continue;
      }
      candidates.push({
        ruleId: "VS-SEC-001",
        category: "generic_secret",
        severity: "high",
        label: `Secret Assignment (${key})`,
        placeholderTag: "SECRET",
        match: val,
        start: absStart,
        end: absEnd,
        priority: 70,
        confidence: "medium"
      });
    }
  }
  if (enabled.has("email")) {
    EMAIL_RE.lastIndex = 0;
    let m;
    while ((m = EMAIL_RE.exec(text)) !== null) {
      const email = m[1] ?? m[0];
      const absStart = m.index;
      const absEnd = absStart + email.length;
      const tld = email.slice(email.lastIndexOf(".") + 1).toLowerCase();
      if (NON_EMAIL_EXTENSIONS.has(tld)) {
        continue;
      }
      if (suppressExamples && isExampleEmailDomain(email)) {
        continue;
      }
      if (isInsideWikilink(doc, absStart, absEnd)) {
        const wl = doc.wikilinkSpans.find(
          (w) => absStart >= w.start && absEnd <= w.end
        );
        if (wl?.isEmbed) {
          continue;
        }
      }
      candidates.push({
        ruleId: "VS-PII-001",
        category: "email",
        severity: "medium",
        label: "Email Address",
        placeholderTag: "EMAIL",
        match: email,
        start: absStart,
        end: absEnd,
        priority: 55,
        confidence: "high"
      });
    }
  }
  if (enabled.has("phone")) {
    PHONE_CANDIDATE_RE.lastIndex = 0;
    let m;
    while ((m = PHONE_CANDIDATE_RE.exec(text)) !== null) {
      const rawPhone = m[0].trim();
      const leadShift = m[0].indexOf(rawPhone);
      const absStart = m.index + leadShift;
      const absEnd = absStart + rawPhone.length;
      if (isInsideWikilink(doc, absStart, absEnd)) {
        continue;
      }
      const pos = offsetToPosition(doc.lineStarts, absStart);
      const lineRaw = doc.lines[pos.line - 1]?.raw ?? "";
      if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(lineRaw)) {
        const uuidRe = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
        const lineStart = doc.lineStarts[pos.line - 1] ?? 0;
        let insideUuid = false;
        let um;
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
        ruleId: "VS-PII-002",
        category: "phone",
        severity: "medium",
        label: "Phone Number",
        placeholderTag: "PHONE",
        match: rawPhone,
        start: absStart,
        end: absEnd,
        priority: 50,
        confidence: "medium"
      });
    }
  }
  if (enabled.has("custom") && options.proUnlocked === true && options.customRules && options.customRules.length > 0) {
    for (const rule of options.customRules) {
      const safety = isSafeCustomRegex(rule.pattern);
      if (!safety.safe) {
        continue;
      }
      const safeFlags = normalizeCustomFlags(rule.flags);
      let re;
      try {
        re = new RegExp(rule.pattern, safeFlags);
      } catch {
        continue;
      }
      let m;
      let matchGuard = 0;
      while ((m = re.exec(text)) !== null && matchGuard < 2e3) {
        matchGuard++;
        if (m[0].length === 0) {
          re.lastIndex++;
          continue;
        }
        const tag = (rule.placeholder ?? rule.id).toUpperCase().replace(/[^A-Z0-9_]/g, "_").slice(0, 32) || "CUSTOM";
        candidates.push({
          ruleId: rule.id || "VS-CUSTOM-001",
          category: "custom",
          severity: rule.severity ?? "high",
          label: rule.name || rule.id || "Custom Rule",
          placeholderTag: tag,
          match: m[0],
          start: m.index,
          end: m.index + m[0].length,
          priority: 88,
          confidence: "high"
        });
      }
    }
  }
  return candidates;
}
function normalizeCustomFlags(flags) {
  const allowed = /* @__PURE__ */ new Set(["i", "m", "u"]);
  let result = "g";
  if (flags) {
    for (const ch of flags) {
      if (allowed.has(ch) && !result.includes(ch)) {
        result += ch;
      }
    }
  }
  return result;
}
function resolveOverlaps(candidates) {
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
  const accepted = [];
  for (const cand of sorted) {
    const overlaps = accepted.some(
      (existing) => cand.start < existing.end && cand.end > existing.start
    );
    if (!overlaps) {
      accepted.push(cand);
    }
  }
  return accepted.sort((a, b) => a.start - b.start);
}
function scanMarkdown(content, options = {}) {
  const filePath = options.filePath ? normalizeVaultPath(options.filePath) : "untitled.md";
  if (isPathAllowlisted(filePath, options.allowlistPaths)) {
    return {
      filePath,
      findings: [],
      stats: {
        totalFindings: 0,
        bySeverity: { critical: 0, high: 0, medium: 0, low: 0 },
        byCategory: {},
        linesScanned: 0,
        ignoredLineCount: 0
      },
      ignoredLines: [],
      skippedReason: "allowlisted_path"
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
        ignoredLineCount: 0
      },
      ignoredLines: [],
      skippedReason: "file_too_large"
    };
  }
  const doc = parseMarkdownDocument(content);
  const enabled = resolveEnabledCategories(options.enabledCategories);
  const allowLiterals = new Set(
    (options.allowlistLiterals ?? []).map((s) => s.trim()).filter(Boolean)
  );
  const rawCandidates = collectCandidates(doc, enabled, options);
  const activeCandidates = rawCandidates.filter((cand) => {
    if (allowLiterals.has(cand.match)) {
      return false;
    }
    const startPos = offsetToPosition(doc.lineStarts, cand.start);
    if (isLineIgnored(
      doc.ignoredLines,
      startPos.line,
      cand.category,
      cand.ruleId
    )) {
      return false;
    }
    return true;
  });
  const resolved = resolveOverlaps(activeCandidates);
  const bySeverity = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0
  };
  const byCategory = {};
  const findings = resolved.map((cand) => {
    const startPos = offsetToPosition(doc.lineStarts, cand.start);
    const endPos = offsetToPosition(
      doc.lineStarts,
      Math.max(cand.start, cand.end - 1)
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
      confidence: cand.confidence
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
      ignoredLineCount: ignoredLineNumbers.length
    },
    ignoredLines: ignoredLineNumbers
  };
}

// src/core/redactor.ts
var PseudonymSession = class {
  valueToToken = /* @__PURE__ */ new Map();
  categoryCounters = /* @__PURE__ */ new Map();
  entries = /* @__PURE__ */ new Map();
  getOrCreateToken(finding) {
    const key = `${finding.placeholderTag}::${finding.match}`;
    const existing = this.valueToToken.get(key);
    if (existing) {
      const entry = this.entries.get(existing);
      if (entry) {
        entry.occurrences++;
      }
      return existing;
    }
    const nextIdx = (this.categoryCounters.get(finding.placeholderTag) ?? 0) + 1;
    this.categoryCounters.set(finding.placeholderTag, nextIdx);
    const token = `[${finding.placeholderTag}_${nextIdx}]`;
    this.valueToToken.set(key, token);
    this.entries.set(token, {
      token,
      category: finding.category,
      ruleId: finding.ruleId,
      maskedOriginal: finding.maskedMatch,
      occurrences: 1
    });
    return token;
  }
  getMap() {
    return [...this.entries.values()];
  }
};
function redactForAi(content, options = {}) {
  const result = redactMarkdown(content, {
    ...options,
    mode: "redact"
  });
  if (options.includeAiBanner && result.findings.length > 0) {
    const banner = `<!-- VaultShield: ${result.findings.length} sensitive item(s) redacted locally before AI sharing -->
`;
    return {
      ...result,
      redactedText: banner + result.redactedText
    };
  }
  return result;
}
function redactMarkdown(content, options = {}) {
  const mode = options.mode ?? "redact";
  const proUnlocked = options.proUnlocked === true || isFeatureUnlocked("deterministic_pseudonym_map", options.licenseStatus);
  if (mode === "pseudonymize" && !proUnlocked) {
    throw new ProFeatureRequiredError("deterministic_pseudonym_map");
  }
  const customRulesAllowed = options.proUnlocked === true || isFeatureUnlocked("custom_regex_ruleset", options.licenseStatus);
  const scan = scanMarkdown(content, {
    ...options,
    proUnlocked: customRulesAllowed
  });
  if (scan.findings.length === 0) {
    return {
      originalChanged: false,
      redactedText: content,
      mode,
      findings: [],
      stats: scan.stats,
      pseudonymMap: []
    };
  }
  const session = options.session ?? new PseudonymSession();
  const ordered = [...scan.findings].sort((a, b) => a.start - b.start);
  const parts = [];
  let cursor = 0;
  for (const finding of ordered) {
    if (finding.start < cursor) {
      continue;
    }
    parts.push(content.slice(cursor, finding.start));
    const replacement = mode === "pseudonymize" ? session.getOrCreateToken(finding) : `[REDACTED:${finding.placeholderTag}]`;
    parts.push(replacement);
    cursor = finding.end;
  }
  parts.push(content.slice(cursor));
  const redactedText = parts.join("");
  return {
    originalChanged: redactedText !== content,
    redactedText,
    mode,
    findings: ordered,
    stats: scan.stats,
    pseudonymMap: mode === "pseudonymize" ? session.getMap() : []
  };
}
function auditVaultDocuments(documents, options = {}, toolVersion = "1.0.0") {
  const files = [];
  const bySeverity = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0
  };
  const byCategory = {};
  let filesSkipped = 0;
  let filesWithFindings = 0;
  let totalFindings = 0;
  const sortedDocs = [...documents].sort(
    (a, b) => a.filePath.localeCompare(b.filePath)
  );
  for (const doc of sortedDocs) {
    const res = scanMarkdown(doc.content, {
      ...options,
      filePath: doc.filePath
    });
    files.push(res);
    if (res.skippedReason) {
      filesSkipped++;
      continue;
    }
    if (res.findings.length > 0) {
      filesWithFindings++;
      totalFindings += res.findings.length;
      for (const sev of ["critical", "high", "medium", "low"]) {
        bySeverity[sev] += res.stats.bySeverity[sev];
      }
      for (const [cat, count] of Object.entries(res.stats.byCategory)) {
        const c = cat;
        byCategory[c] = (byCategory[c] ?? 0) + (count ?? 0);
      }
    }
  }
  return {
    schemaVersion: "1.0.0",
    summary: {
      generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      toolVersion,
      totalFilesScanned: sortedDocs.length - filesSkipped,
      filesSkipped,
      filesWithFindings,
      totalFindings,
      bySeverity,
      byCategory
    },
    files
  };
}
function escapeMarkdownCell(value) {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}
function formatMarkdownReport(report) {
  const { summary } = report;
  const lines = [
    "# VaultShield Pre-Sync / Pre-Publish Audit Report",
    "",
    `- **Generated:** ${summary.generatedAt}`,
    `- **Engine:** VaultShield v${summary.toolVersion}`,
    `- **Files scanned:** ${summary.totalFilesScanned} (${summary.filesSkipped} skipped via allowlist/limits)`,
    `- **Files with findings:** ${summary.filesWithFindings}`,
    `- **Total findings:** ${summary.totalFindings} (Critical: ${summary.bySeverity.critical}, High: ${summary.bySeverity.high}, Medium: ${summary.bySeverity.medium}, Low: ${summary.bySeverity.low})`,
    ""
  ];
  if (summary.totalFindings === 0) {
    lines.push("> Clean audit: zero unignored secrets or PII detected.");
    return lines.join("\n") + "\n";
  }
  lines.push(
    "| File | Line:Col | Severity | Context | Rule | Masked Preview |",
    "| --- | --- | --- | --- | --- | --- |"
  );
  for (const file of report.files) {
    for (const f of file.findings) {
      const ctxLabel = f.contextDetail ? `${f.context} (${f.contextDetail})` : f.context;
      lines.push(
        `| \`${escapeMarkdownCell(file.filePath)}\` | ${f.line}:${f.column} | **${f.severity.toUpperCase()}** | ${escapeMarkdownCell(ctxLabel)} | \`${escapeMarkdownCell(f.ruleId)}\` ${escapeMarkdownCell(f.label)} | \`${escapeMarkdownCell(f.maskedMatch)}\` |`
      );
    }
  }
  return lines.join("\n") + "\n";
}
function formatJsonReport(report) {
  const sanitized = {
    schemaVersion: report.schemaVersion,
    summary: report.summary,
    files: report.files.filter((f) => f.findings.length > 0 || f.skippedReason).map((f) => ({
      filePath: f.filePath,
      skippedReason: f.skippedReason,
      ignoredLines: f.ignoredLines,
      findings: f.findings.map((item) => ({
        ruleId: item.ruleId,
        category: item.category,
        severity: item.severity,
        label: item.label,
        placeholderTag: item.placeholderTag,
        maskedMatch: item.maskedMatch,
        line: item.line,
        column: item.column,
        endLine: item.endLine,
        endColumn: item.endColumn,
        context: item.context,
        contextDetail: item.contextDetail,
        confidence: item.confidence
      }))
    }))
  };
  return JSON.stringify(sanitized, null, 2) + "\n";
}
function severityToSarifLevel(severity) {
  switch (severity) {
    case "critical":
    case "high":
      return "error";
    case "medium":
      return "warning";
    case "low":
      return "note";
  }
}
function severityToSecurityScore(severity) {
  switch (severity) {
    case "critical":
      return "9.5";
    case "high":
      return "8.0";
    case "medium":
      return "5.5";
    case "low":
      return "3.0";
  }
}
function buildSarifObject(report) {
  const ruleMap = /* @__PURE__ */ new Map();
  for (const meta of BUILTIN_RULE_CATALOG) {
    ruleMap.set(meta.id, {
      id: meta.id,
      name: meta.label,
      shortDescription: { text: meta.description },
      defaultConfiguration: { level: severityToSarifLevel(meta.severity) },
      properties: {
        tags: ["security", "secret-detection", meta.category],
        "security-severity": severityToSecurityScore(meta.severity)
      }
    });
  }
  const results = [];
  for (const file of report.files) {
    for (const f of file.findings) {
      if (!ruleMap.has(f.ruleId)) {
        ruleMap.set(f.ruleId, {
          id: f.ruleId,
          name: f.label,
          shortDescription: { text: `Custom VaultShield rule: ${f.label}` },
          defaultConfiguration: { level: severityToSarifLevel(f.severity) },
          properties: {
            tags: ["security", "custom-rule", f.category],
            "security-severity": severityToSecurityScore(f.severity)
          }
        });
      }
      const ctxDesc = f.contextDetail ? `${f.context} (${f.contextDetail})` : f.context;
      results.push({
        ruleId: f.ruleId,
        level: severityToSarifLevel(f.severity),
        message: {
          text: `${f.label} detected in ${ctxDesc} [${f.maskedMatch}]. Redact before syncing or sharing with AI.`
        },
        locations: [
          {
            physicalLocation: {
              artifactLocation: {
                uri: file.filePath.replace(/\\/g, "/")
              },
              region: {
                startLine: Math.max(1, f.line),
                startColumn: Math.max(1, f.column),
                endLine: Math.max(1, f.endLine),
                endColumn: Math.max(1, f.endColumn)
              }
            }
          }
        ],
        properties: {
          category: f.category,
          severity: f.severity,
          context: ctxDesc,
          maskedPreview: f.maskedMatch
        }
      });
    }
  }
  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "VaultShield",
            version: report.summary.toolVersion,
            informationUri: "https://ngrey9.github.io/obsidian-vaultshield/",
            rules: [...ruleMap.values()]
          }
        },
        results
      }
    ]
  };
}
function formatSarifReport(report) {
  return JSON.stringify(buildSarifObject(report), null, 2) + "\n";
}
function exportVaultAuditReportPro(report, format, licenseStatus) {
  if (!isFeatureUnlocked("vault_audit_export", licenseStatus)) {
    throw new ProFeatureRequiredError("vault_audit_export");
  }
  switch (format) {
    case "md":
      return formatMarkdownReport(report);
    case "json":
      return formatJsonReport(report);
    case "sarif":
      return formatSarifReport(report);
  }
}

// src/settings.ts
var import_obsidian = require("obsidian");
var VERISTACK_CONTACT_URL = "https://ngrey9.github.io/veristack-studio/#contact";
var DEFAULT_SETTINGS = {
  enabledCategories: ALL_FINDING_CATEGORIES.filter((c) => c !== "custom"),
  suppressHarmlessExamples: true,
  includeAiBanner: true,
  allowlistPaths: ["templates/**", "archive/public/**"],
  allowlistLiterals: [],
  polarLicenseKey: "",
  polarActivationId: "",
  customRules: [],
  reportExportFolder: "VaultShield Reports"
};
var CATEGORY_LABELS = {
  api_key: {
    name: "Provider API keys",
    desc: "OpenAI, Anthropic, AWS, GitHub, Stripe, Slack, Google, Polar, HuggingFace, Groq, npm, and PyPI tokens."
  },
  private_key: {
    name: "PEM private keys",
    desc: "RSA, EC, DSA, OpenSSH, and PGP private key blocks."
  },
  db_uri: {
    name: "Database connection URIs",
    desc: "PostgreSQL, MySQL, MongoDB, Redis, AMQP, and MSSQL URLs with embedded passwords."
  },
  jwt: {
    name: "JSON Web Tokens (JWT)",
    desc: "Structurally verified three-part JWT tokens."
  },
  auth_header: {
    name: "HTTP Authorization headers",
    desc: "Bearer tokens and Base64-decoded HTTP Basic credentials."
  },
  url_secret: {
    name: "Sensitive URL query parameters",
    desc: "Secrets inside query parameters such as api_key, token, auth, or signature."
  },
  credit_card: {
    name: "Payment card numbers (Luhn verified)",
    desc: "Card numbers matching known BIN prefixes and passing Luhn checksum verification."
  },
  iban: {
    name: "IBAN bank accounts (MOD-97 verified)",
    desc: "International bank account numbers verified by ISO 13616 length and MOD-97."
  },
  generic_secret: {
    name: "Frontmatter and .env secret assignments",
    desc: "High-entropy values assigned to sensitive YAML frontmatter keys or .env variables."
  },
  email: {
    name: "Email addresses",
    desc: "Personal and customer email addresses (excludes image @2x suffixes)."
  },
  phone: {
    name: "Phone numbers",
    desc: "Formatted international and local phone numbers (rejects dates, UUIDs, and versions)."
  }
};
function mergeSettings(raw) {
  if (typeof raw !== "object" || raw === null) {
    return {
      ...DEFAULT_SETTINGS,
      enabledCategories: [...DEFAULT_SETTINGS.enabledCategories],
      allowlistPaths: [...DEFAULT_SETTINGS.allowlistPaths],
      allowlistLiterals: [...DEFAULT_SETTINGS.allowlistLiterals],
      customRules: []
    };
  }
  const input = raw;
  const validCategories = Array.isArray(input.enabledCategories) ? input.enabledCategories.filter(
    (c) => ALL_FINDING_CATEGORIES.includes(c)
  ) : [...DEFAULT_SETTINGS.enabledCategories];
  const validAllowPaths = Array.isArray(input.allowlistPaths) ? input.allowlistPaths.filter((p) => typeof p === "string") : [...DEFAULT_SETTINGS.allowlistPaths];
  const validAllowLiterals = Array.isArray(input.allowlistLiterals) ? input.allowlistLiterals.filter((p) => typeof p === "string") : [];
  const validCustomRules = Array.isArray(input.customRules) ? input.customRules.filter(
    (r) => typeof r === "object" && r !== null && typeof r.id === "string" && typeof r.name === "string" && typeof r.pattern === "string"
  ) : [];
  return {
    enabledCategories: validCategories,
    suppressHarmlessExamples: typeof input.suppressHarmlessExamples === "boolean" ? input.suppressHarmlessExamples : DEFAULT_SETTINGS.suppressHarmlessExamples,
    includeAiBanner: typeof input.includeAiBanner === "boolean" ? input.includeAiBanner : DEFAULT_SETTINGS.includeAiBanner,
    allowlistPaths: validAllowPaths,
    allowlistLiterals: validAllowLiterals,
    polarLicenseKey: typeof input.polarLicenseKey === "string" ? input.polarLicenseKey : "",
    polarActivationId: typeof input.polarActivationId === "string" ? input.polarActivationId : "",
    customRules: validCustomRules,
    reportExportFolder: typeof input.reportExportFolder === "string" && input.reportExportFolder.trim().length > 0 ? input.reportExportFolder.trim() : DEFAULT_SETTINGS.reportExportFolder
  };
}
var VaultShieldSettingTab = class extends import_obsidian.PluginSettingTab {
  plugin;
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("vaultshield-settings");
    const status = this.plugin.licenseStatus;
    const proCustomUnlocked = isFeatureUnlocked("custom_regex_ruleset", status);
    new import_obsidian.Setting(containerEl).setName("Redaction behavior").setHeading();
    new import_obsidian.Setting(containerEl).setName("Suppress harmless examples").setDesc(
      "Ignore RFC 2606 example emails (example.com), placeholder tokens, dates, UUIDs, and fictional 555-01xx phone numbers to minimize false positives."
    ).addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.suppressHarmlessExamples).onChange(async (value) => {
        this.plugin.settings.suppressHarmlessExamples = value;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Prepend AI redaction summary comment").setDesc(
      "When copying a note or selection for AI, include a local HTML comment noting how many items were redacted."
    ).addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.includeAiBanner).onChange(async (value) => {
        this.plugin.settings.includeAiBanner = value;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Allowlist paths (globs)").setDesc(
      "One vault-relative glob per line (for example: templates/** or archive/public/*). Matching notes are skipped during scanning and audits."
    ).addTextArea((area) => {
      area.setPlaceholder("templates/**\narchive/public/**").setValue(this.plugin.settings.allowlistPaths.join("\n")).onChange(async (value) => {
        this.plugin.settings.allowlistPaths = value.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
        await this.plugin.saveSettings();
      });
      area.inputEl.rows = 4;
    });
    new import_obsidian.Setting(containerEl).setName("Audit report export folder").setDesc(
      "Vault folder used when exporting Markdown, JSON, or SARIF 2.1.0 audit reports (Pro)."
    ).addText(
      (text) => text.setPlaceholder("VaultShield Reports").setValue(this.plugin.settings.reportExportFolder).onChange(async (value) => {
        this.plugin.settings.reportExportFolder = value.trim() || DEFAULT_SETTINGS.reportExportFolder;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Built-in detectors").setHeading();
    const categoryKeys = Object.keys(CATEGORY_LABELS);
    for (const cat of categoryKeys) {
      const meta = CATEGORY_LABELS[cat];
      const enabled = this.plugin.settings.enabledCategories.includes(cat);
      new import_obsidian.Setting(containerEl).setName(meta.name).setDesc(meta.desc).addToggle(
        (toggle) => toggle.setValue(enabled).onChange(async (checked) => {
          const set = new Set(this.plugin.settings.enabledCategories);
          if (checked) {
            set.add(cat);
          } else {
            set.delete(cat);
          }
          this.plugin.settings.enabledCategories = [...set];
          await this.plugin.saveSettings();
        })
      );
    }
    new import_obsidian.Setting(containerEl).setName("VaultShield Pro license").setHeading();
    const badgeBox = containerEl.createDiv({
      cls: "vaultshield-license-card"
    });
    const tierLabel = status && status.valid ? `Active tier: Pro (${status.tier.toUpperCase()})` : "Active tier: Free Core (MIT)";
    badgeBox.createEl("div", {
      cls: status?.valid ? "vaultshield-status-pill vaultshield-status-active" : "vaultshield-status-pill vaultshield-status-free",
      text: tierLabel
    });
    badgeBox.createEl("p", {
      cls: "vaultshield-license-note",
      text: "Free Core includes note scanning, non-destructive Copy for AI, and single-note redaction with zero network calls. Pro ($24 Solo / $49 Team via Polar.sh) unlocks custom regex rulesets, vault-wide Markdown/JSON/SARIF audit exports, and deterministic pseudonymization."
    });
    const linkRow = badgeBox.createDiv({ cls: "vaultshield-license-links" });
    linkRow.createEl("a", {
      text: "Request or manage a VaultShield Pro license",
      href: VERISTACK_CONTACT_URL,
      attr: {
        target: "_blank",
        rel: "noopener noreferrer"
      }
    });
    new import_obsidian.Setting(containerEl).setName("Polar.sh license key").setDesc(
      "Accepts VSHIELD-... (Solo) or VSHIELD-TEAM-... (Team). Only sent to Polar.sh when you click Validate; note contents never leave your device."
    ).addText((text) => {
      text.setPlaceholder("VSHIELD-XXXX-XXXX-XXXX").setValue(this.plugin.settings.polarLicenseKey).onChange(async (value) => {
        this.plugin.settings.polarLicenseKey = value.trim();
        await this.plugin.saveSettings();
      });
      text.inputEl.type = "password";
      text.inputEl.autocomplete = "off";
    }).addButton(
      (btn) => btn.setButtonText("Validate").setCta().onClick(async () => {
        await this.plugin.validateStoredLicense(true);
        this.display();
      })
    ).addButton(
      (btn) => btn.setButtonText("Clear").onClick(async () => {
        await this.plugin.clearStoredLicense();
        this.display();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Custom regex ruleset (Pro)").setHeading();
    if (!proCustomUnlocked) {
      const lockNote = containerEl.createDiv({ cls: "vaultshield-pro-locked" });
      lockNote.createEl("p", {
        text: "Custom regex rules are locked on Free Core (fail-closed). Validate a Polar.sh Pro license key above to define organization-specific secret patterns."
      });
      return;
    }
    this.renderCustomRulesEditor(containerEl);
  }
  renderCustomRulesEditor(containerEl) {
    let draftId = `VS-CUSTOM-${String(this.plugin.settings.customRules.length + 1).padStart(3, "0")}`;
    let draftName = "";
    let draftPattern = "";
    let draftSeverity = "high";
    let draftPlaceholder = "CUSTOM_SECRET";
    new import_obsidian.Setting(containerEl).setName("Add custom regex rule").setDesc(
      "Patterns are checked against ReDoS nested quantifiers and capped at 256 characters."
    ).addText(
      (t) => t.setPlaceholder("Rule name (e.g. Internal Token)").onChange((v) => {
        draftName = v.trim();
      })
    ).addText(
      (t) => t.setPlaceholder("Regex pattern (e.g. ACME_[A-Z0-9]{16})").onChange((v) => {
        draftPattern = v.trim();
      })
    ).addDropdown(
      (dd) => dd.addOption("critical", "Critical").addOption("high", "High").addOption("medium", "Medium").addOption("low", "Low").setValue(draftSeverity).onChange((v) => {
        draftSeverity = v;
      })
    ).addButton(
      (btn) => btn.setButtonText("Add rule").setCta().onClick(async () => {
        const check = isSafeCustomRegex(draftPattern);
        if (!check.safe) {
          new import_obsidian.Notice(`VaultShield: ${check.reason ?? "Unsafe regex pattern."}`);
          return;
        }
        this.plugin.settings.customRules.push({
          id: draftId,
          name: draftName || draftId,
          pattern: draftPattern,
          severity: draftSeverity,
          placeholder: draftPlaceholder
        });
        if (!this.plugin.settings.enabledCategories.includes("custom")) {
          this.plugin.settings.enabledCategories.push("custom");
        }
        await this.plugin.saveSettings();
        new import_obsidian.Notice(`VaultShield: Added custom rule "${draftName || draftId}".`);
        this.display();
      })
    );
    for (let i = 0; i < this.plugin.settings.customRules.length; i++) {
      const rule = this.plugin.settings.customRules[i];
      new import_obsidian.Setting(containerEl).setName(`${rule.id}: ${rule.name}`).setDesc(`Pattern: /${rule.pattern}/ \xB7 Severity: ${rule.severity ?? "high"}`).addButton(
        (btn) => btn.setButtonText("Remove").setWarning().onClick(async () => {
          this.plugin.settings.customRules.splice(i, 1);
          await this.plugin.saveSettings();
          this.display();
        })
      );
    }
  }
};

// src/ui/audit-modal.ts
var import_obsidian2 = require("obsidian");
var VaultShieldAuditModal = class extends import_obsidian2.Modal {
  options;
  constructor(app, options) {
    super(app);
    this.options = options;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("vaultshield-modal");
    contentEl.createEl("h2", {
      cls: "vaultshield-modal-title",
      text: this.options.title
    });
    const { summary } = this.options.report;
    const statsGrid = contentEl.createDiv({ cls: "vaultshield-stats-grid" });
    this.addStatCard(statsGrid, "Files scanned", String(summary.totalFilesScanned));
    this.addStatCard(statsGrid, "Total findings", String(summary.totalFindings));
    this.addStatCard(
      statsGrid,
      "Critical / High",
      `${summary.bySeverity.critical} / ${summary.bySeverity.high}`
    );
    this.addStatCard(
      statsGrid,
      "Medium / Low",
      `${summary.bySeverity.medium} / ${summary.bySeverity.low}`
    );
    const exportUnlocked = isFeatureUnlocked(
      "vault_audit_export",
      this.options.licenseStatus
    );
    const actionsRow = contentEl.createDiv({ cls: "vaultshield-export-row" });
    const exportLabel = actionsRow.createSpan({
      cls: "vaultshield-export-label",
      text: exportUnlocked ? "Export vault audit report (Pro active):" : "Export vault audit report (Pro license required):"
    });
    exportLabel.setAttribute("aria-live", "polite");
    const formats = [
      { id: "md", label: "Export Markdown" },
      { id: "json", label: "Export JSON" },
      { id: "sarif", label: "Export SARIF 2.1.0" }
    ];
    for (const fmt of formats) {
      const btn = actionsRow.createEl("button", {
        cls: exportUnlocked ? "vaultshield-btn vaultshield-btn-primary" : "vaultshield-btn vaultshield-btn-locked",
        text: fmt.label
      });
      btn.addEventListener("click", () => {
        void this.handleExport(fmt.id);
      });
    }
    if (this.options.pseudonymMap && this.options.pseudonymMap.length > 0) {
      contentEl.createEl("h3", {
        cls: "vaultshield-section-heading",
        text: "Session pseudonym map (in-memory only)"
      });
      const mapTable = contentEl.createEl("table", {
        cls: "vaultshield-findings-table"
      });
      const thead2 = mapTable.createEl("thead");
      const headerRow = thead2.createEl("tr");
      for (const col of ["Token", "Category", "Masked original", "Occurrences"]) {
        headerRow.createEl("th", { text: col });
      }
      const tbody2 = mapTable.createEl("tbody");
      for (const entry of this.options.pseudonymMap) {
        const row = tbody2.createEl("tr");
        row.createEl("td").createEl("code", { text: entry.token });
        row.createEl("td", { text: entry.category });
        row.createEl("td").createEl("code", { text: entry.maskedOriginal });
        row.createEl("td", { text: String(entry.occurrences) });
      }
    }
    if (summary.totalFindings === 0) {
      const cleanBox = contentEl.createDiv({ cls: "vaultshield-clean-banner" });
      cleanBox.createEl("p", {
        text: "Zero unignored secrets or PII detected. Safe to sync or share."
      });
      return;
    }
    const tableWrap = contentEl.createDiv({ cls: "vaultshield-table-wrap" });
    const table = tableWrap.createEl("table", {
      cls: "vaultshield-findings-table"
    });
    const thead = table.createEl("thead");
    const hrow = thead.createEl("tr");
    for (const heading of [
      "Location",
      "Severity",
      "Context",
      "Rule",
      "Masked preview",
      "Action"
    ]) {
      hrow.createEl("th", { text: heading });
    }
    const tbody = table.createEl("tbody");
    for (const file of this.options.report.files) {
      for (const finding of file.findings) {
        this.renderFindingRow(tbody, file.filePath, finding);
      }
    }
  }
  onClose() {
    this.contentEl.empty();
  }
  addStatCard(parent, label, value) {
    const card = parent.createDiv({ cls: "vaultshield-stat-card" });
    card.createDiv({ cls: "vaultshield-stat-label", text: label });
    card.createDiv({ cls: "vaultshield-stat-value", text: value });
  }
  renderFindingRow(tbody, filePath, finding) {
    const tr = tbody.createEl("tr");
    const locCell = tr.createEl("td");
    locCell.createEl("code", {
      text: `${filePath}:${finding.line}:${finding.column}`
    });
    const sevCell = tr.createEl("td");
    sevCell.createSpan({
      cls: `vaultshield-sev vaultshield-sev-${finding.severity}`,
      text: finding.severity.toUpperCase()
    });
    const ctxText = finding.contextDetail ? `${finding.context} (${finding.contextDetail})` : finding.context;
    tr.createEl("td", { text: ctxText });
    const ruleCell = tr.createEl("td");
    ruleCell.createEl("strong", { text: finding.ruleId });
    ruleCell.createSpan({ text: ` ${finding.label}` });
    const previewCell = tr.createEl("td");
    previewCell.createEl("code", { text: finding.maskedMatch });
    const actionCell = tr.createEl("td");
    const jumpBtn = actionCell.createEl("button", {
      cls: "vaultshield-btn vaultshield-btn-small",
      text: "Open"
    });
    jumpBtn.addEventListener("click", () => {
      void this.jumpToFinding(filePath, finding.line, finding.column);
    });
  }
  async jumpToFinding(filePath, line, column) {
    const abstractFile = this.app.vault.getAbstractFileByPath(filePath);
    if (!abstractFile || !(abstractFile instanceof import_obsidian2.TFile)) {
      new import_obsidian2.Notice(`VaultShield: Unable to locate "${filePath}" in vault.`);
      return;
    }
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.openFile(abstractFile);
    const view = this.app.workspace.getActiveViewOfType(import_obsidian2.MarkdownView);
    if (view) {
      const targetPos = {
        line: Math.max(0, line - 1),
        ch: Math.max(0, column - 1)
      };
      view.editor.setCursor(targetPos);
      view.editor.scrollIntoView({ from: targetPos, to: targetPos }, true);
    }
    this.close();
  }
  async handleExport(format) {
    let serialized;
    try {
      serialized = exportVaultAuditReportPro(
        this.options.report,
        format,
        this.options.licenseStatus
      );
    } catch (err) {
      if (err instanceof ProFeatureRequiredError) {
        new import_obsidian2.Notice(
          "VaultShield Pro required: Validate a Polar.sh license key in Settings to export vault-wide reports.",
          6e3
        );
        return;
      }
      new import_obsidian2.Notice("VaultShield: Failed to generate audit report.");
      return;
    }
    const safeStamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const ext = format === "sarif" ? "sarif.json" : format;
    const folder = this.options.exportFolder.replace(/^\/+|\/+$/g, "");
    const targetPath = folder ? `${folder}/vaultshield-audit-${safeStamp}.${ext}` : `vaultshield-audit-${safeStamp}.${ext}`;
    try {
      const existing = this.app.vault.getAbstractFileByPath(targetPath);
      if (existing && existing instanceof import_obsidian2.TFile) {
        await this.app.vault.modify(existing, serialized);
      } else {
        await this.app.vault.create(targetPath, serialized);
      }
      new import_obsidian2.Notice(`VaultShield: Exported audit report to ${targetPath}`);
      this.options.onExportSuccess?.(targetPath);
    } catch {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(serialized);
        new import_obsidian2.Notice(
          `VaultShield: Could not write ${targetPath}; copied ${format.toUpperCase()} report to clipboard instead.`
        );
      } else {
        new import_obsidian2.Notice(`VaultShield: Unable to save report to ${targetPath}.`);
      }
    }
  }
};
var ConfirmInPlaceRedactionModal = class extends import_obsidian2.Modal {
  findingCount;
  modeLabel;
  onConfirm;
  constructor(app, findingCount, modeLabel, onConfirm) {
    super(app);
    this.findingCount = findingCount;
    this.modeLabel = modeLabel;
    this.onConfirm = onConfirm;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("vaultshield-modal");
    contentEl.createEl("h2", {
      cls: "vaultshield-modal-title",
      text: `Confirm in-place ${this.modeLabel}`
    });
    contentEl.createEl("p", {
      text: `VaultShield detected ${this.findingCount} unignored secret or PII item(s) in the active note. Applying in-place ${this.modeLabel} will replace them inside the editor (you can still press Ctrl/Cmd+Z to undo).`
    });
    const btnRow = contentEl.createDiv({ cls: "vaultshield-confirm-row" });
    const cancelBtn = btnRow.createEl("button", {
      cls: "vaultshield-btn",
      text: "Cancel"
    });
    cancelBtn.addEventListener("click", () => this.close());
    const confirmBtn = btnRow.createEl("button", {
      cls: "vaultshield-btn vaultshield-btn-danger",
      text: `Apply ${this.modeLabel}`
    });
    confirmBtn.addEventListener("click", () => {
      this.close();
      this.onConfirm();
    });
  }
  onClose() {
    this.contentEl.empty();
  }
};

// src/main.ts
function createObsidianHttpPostAdapter() {
  return async (url, body) => {
    const response = await (0, import_obsidian3.requestUrl)({
      url,
      method: "POST",
      contentType: "application/json",
      headers: {
        accept: "application/json"
      },
      body: JSON.stringify(body),
      throw: false
    });
    return {
      status: response.status,
      ok: response.status >= 200 && response.status < 300,
      json: async () => response.json
    };
  };
}
var VaultShieldPlugin = class extends import_obsidian3.Plugin {
  settings = { ...DEFAULT_SETTINGS };
  licenseStatus = null;
  licenseGate = new PolarLicenseGate({
    httpPost: createObsidianHttpPostAdapter()
  });
  statusBarEl = null;
  async onload() {
    await this.loadSettings();
    this.addRibbonIcon(
      "shield-alert",
      "Scan active note for secrets and PII",
      () => {
        this.runScanActiveNote();
      }
    );
    if (typeof import_obsidian3.Platform === "undefined" || import_obsidian3.Platform.isDesktop) {
      this.statusBarEl = this.addStatusBarItem();
      this.statusBarEl.addClass("vaultshield-status-bar");
      this.statusBarEl.setText("VaultShield: Ready");
    }
    this.addCommand({
      id: "copy-redacted-note-for-ai",
      name: "Copy redacted note for AI (non-destructive)",
      editorCallback: (editor, view) => {
        void this.copyRedactedTextForAi(
          editor.getValue(),
          view.file?.path ?? "active-note.md",
          "note"
        );
      }
    });
    this.addCommand({
      id: "copy-redacted-selection-for-ai",
      name: "Copy redacted selection for AI (non-destructive)",
      editorCallback: (editor, view) => {
        const selection = editor.getSelection();
        if (!selection || selection.trim().length === 0) {
          new import_obsidian3.Notice("VaultShield: Select text first, or use Copy redacted note for AI.");
          return;
        }
        void this.copyRedactedTextForAi(
          selection,
          view.file?.path ?? "selection.md",
          "selection"
        );
      }
    });
    this.addCommand({
      id: "scan-active-note",
      name: "Scan active note for secrets and PII",
      callback: () => {
        this.runScanActiveNote();
      }
    });
    this.addCommand({
      id: "redact-active-note-in-place",
      name: "Redact active note in place",
      editorCallback: (editor, view) => {
        this.runInPlaceRedaction(editor, view.file?.path ?? "active-note.md", "redact");
      }
    });
    this.addCommand({
      id: "pseudonymize-active-note-pro",
      name: "Pseudonymize active note deterministically (Pro)",
      editorCallback: (editor, view) => {
        void this.runProPseudonymize(editor, view.file?.path ?? "active-note.md");
      }
    });
    this.addCommand({
      id: "audit-vault-pre-sync",
      name: "Audit entire vault before Git sync or Publish",
      callback: () => {
        void this.runVaultWideAudit();
      }
    });
    this.addSettingTab(new VaultShieldSettingTab(this.app, this));
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        this.refreshActiveStatusBar();
      })
    );
  }
  onunload() {
    this.licenseGate.clearCache();
    this.statusBarEl = null;
  }
  async loadSettings() {
    const loaded = await this.loadData();
    this.settings = mergeSettings(loaded);
  }
  async saveSettings() {
    await this.saveData(this.settings);
    this.refreshActiveStatusBar();
  }
  async validateStoredLicense(showNotice = false) {
    const result = await this.licenseGate.validate(
      this.settings.polarLicenseKey,
      this.settings.polarActivationId || void 0
    );
    this.licenseStatus = result;
    if (showNotice) {
      if (result.valid) {
        new import_obsidian3.Notice(
          `VaultShield Pro (${result.tier.toUpperCase()}) activated cleanly.`
        );
      } else if (result.reason === "missing_key") {
        new import_obsidian3.Notice("VaultShield: Enter a Polar.sh license key first.");
      } else {
        new import_obsidian3.Notice(
          `VaultShield: License validation failed (${result.reason ?? "rejected"}). Free Core remains active.`
        );
      }
    }
    return result;
  }
  async clearStoredLicense() {
    this.settings.polarLicenseKey = "";
    this.settings.polarActivationId = "";
    this.licenseStatus = null;
    this.licenseGate.clearCache();
    await this.saveSettings();
    new import_obsidian3.Notice("VaultShield: Cleared license key. Free Core remains active.");
  }
  buildScanOptions(filePath) {
    const proCustom = isFeatureUnlocked(
      "custom_regex_ruleset",
      this.licenseStatus
    );
    return {
      filePath,
      enabledCategories: this.settings.enabledCategories,
      customRules: proCustom ? this.settings.customRules : [],
      proUnlocked: proCustom,
      allowlistPaths: this.settings.allowlistPaths,
      allowlistLiterals: this.settings.allowlistLiterals,
      suppressHarmlessExamples: this.settings.suppressHarmlessExamples
    };
  }
  async copyRedactedTextForAi(content, filePath, scopeLabel) {
    const result = redactForAi(content, {
      ...this.buildScanOptions(filePath),
      includeAiBanner: this.settings.includeAiBanner,
      licenseStatus: this.licenseStatus
    });
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(result.redactedText);
      new import_obsidian3.Notice(
        result.findings.length > 0 ? `VaultShield: Copied clean ${scopeLabel} for AI (${result.findings.length} item(s) redacted; original file untouched).` : `VaultShield: Copied ${scopeLabel} for AI (0 secrets detected).`
      );
    } else {
      new import_obsidian3.Notice("VaultShield: Clipboard API unavailable in this environment.");
    }
  }
  runScanActiveNote() {
    const view = this.app.workspace.getActiveViewOfType(import_obsidian3.MarkdownView);
    if (!view) {
      new import_obsidian3.Notice("VaultShield: Open a Markdown note to scan.");
      return;
    }
    const filePath = view.file?.path ?? "active-note.md";
    const content = view.editor.getValue();
    const report = auditVaultDocuments(
      [{ filePath, content }],
      this.buildScanOptions(filePath),
      this.manifest.version
    );
    this.updateStatusBarCount(report.summary.totalFindings);
    new VaultShieldAuditModal(this.app, {
      title: `Active note scan: ${filePath}`,
      report,
      licenseStatus: this.licenseStatus,
      exportFolder: this.settings.reportExportFolder
    }).open();
  }
  runInPlaceRedaction(editor, filePath, mode) {
    const content = editor.getValue();
    const preview = scanMarkdown(content, this.buildScanOptions(filePath));
    if (preview.findings.length === 0) {
      new import_obsidian3.Notice("VaultShield: No unignored secrets or PII found in active note.");
      return;
    }
    const modeLabel = mode === "pseudonymize" ? "pseudonymization" : "redaction";
    new ConfirmInPlaceRedactionModal(
      this.app,
      preview.findings.length,
      modeLabel,
      () => {
        try {
          const session = new PseudonymSession();
          const result = redactMarkdown(content, {
            ...this.buildScanOptions(filePath),
            mode,
            licenseStatus: this.licenseStatus,
            session
          });
          editor.setValue(result.redactedText);
          this.updateStatusBarCount(0);
          new import_obsidian3.Notice(
            `VaultShield: Applied in-place ${modeLabel} to ${result.findings.length} item(s).`
          );
          if (mode === "pseudonymize" && result.pseudonymMap.length > 0) {
            const report = auditVaultDocuments(
              [{ filePath, content }],
              this.buildScanOptions(filePath),
              this.manifest.version
            );
            new VaultShieldAuditModal(this.app, {
              title: `Pseudonymization summary: ${filePath}`,
              report,
              licenseStatus: this.licenseStatus,
              exportFolder: this.settings.reportExportFolder,
              pseudonymMap: result.pseudonymMap
            }).open();
          }
        } catch (err) {
          if (err instanceof ProFeatureRequiredError) {
            new import_obsidian3.Notice(
              "VaultShield Pro required for deterministic pseudonymization. Validate a Polar.sh key in Settings.",
              6e3
            );
          } else {
            new import_obsidian3.Notice("VaultShield: Redaction failed unexpectedly.");
          }
        }
      }
    ).open();
  }
  async runProPseudonymize(editor, filePath) {
    if (!isFeatureUnlocked("deterministic_pseudonym_map", this.licenseStatus) && this.settings.polarLicenseKey.trim().length > 0) {
      await this.validateStoredLicense(false);
    }
    if (!isFeatureUnlocked("deterministic_pseudonym_map", this.licenseStatus)) {
      new import_obsidian3.Notice(
        "VaultShield Pro required: Deterministic pseudonymization needs an active Polar.sh license key in Settings.",
        6e3
      );
      return;
    }
    this.runInPlaceRedaction(editor, filePath, "pseudonymize");
  }
  async runVaultWideAudit() {
    if (!this.licenseStatus && this.settings.polarLicenseKey.trim().length > 0) {
      await this.validateStoredLicense(false);
    }
    const mdFiles = this.app.vault.getMarkdownFiles();
    const docs = [];
    for (const file of mdFiles) {
      const content = await this.app.vault.cachedRead(file);
      docs.push({ filePath: file.path, content });
    }
    const report = auditVaultDocuments(
      docs,
      this.buildScanOptions(),
      this.manifest.version
    );
    new VaultShieldAuditModal(this.app, {
      title: "Vault-wide pre-sync / pre-publish audit",
      report,
      licenseStatus: this.licenseStatus,
      exportFolder: this.settings.reportExportFolder
    }).open();
  }
  refreshActiveStatusBar() {
    if (!this.statusBarEl) {
      return;
    }
    const view = this.app.workspace.getActiveViewOfType(import_obsidian3.MarkdownView);
    if (!view) {
      this.statusBarEl.setText("VaultShield: Ready");
      return;
    }
    const content = view.editor.getValue();
    const res = scanMarkdown(
      content,
      this.buildScanOptions(view.file?.path ?? "active-note.md")
    );
    this.updateStatusBarCount(res.stats.totalFindings);
  }
  updateStatusBarCount(count) {
    if (!this.statusBarEl) {
      return;
    }
    this.statusBarEl.setText(
      count === 0 ? "VaultShield: Clean" : `VaultShield: ${count} alert(s)`
    );
  }
};
