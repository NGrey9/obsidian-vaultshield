/* VaultShield Interactive Browser Demo — 100% Client-Side, Zero Network Calls */
"use strict";
(() => {
  // src/core/polar-license.ts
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
  function isFeatureUnlocked(feature, status) {
    if (isFreeCoreFeature(feature)) {
      return true;
    }
    if (!status || !status.valid) {
      return false;
    }
    return status.tier === "solo" || status.tier === "team";
  }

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

  // src/web/demo-app.ts
  function buildJwtFixture() {
    const header = btoa('{"alg":"HS256","typ":"JWT"}').replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    const payload = btoa('{"sub":"usr_8842","role":"vault_sync","iat":1766737200}').replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    const sig = ["d9K2mP7qR4sT8vW1", "xY3zA6bC9eF2hJ5k"].join("");
    return [header, payload, sig].join(".");
  }
  function buildDemoSamples() {
    const fakeOpenAi = ["sk", "proj", "VaultDemo9xK2mP7qR4sT8vW1yZ3bC6eF"].join("-");
    const fakeAws = ["AKIA", "IOSFODNN7", "VS9988A"].join("");
    const fakeUrlTok = ["tok", "live", "9981726354abcdef"].join("_");
    const fakeDbUri = [
      "postgresql://",
      "vault_admin",
      ":",
      ["Pr0d", "Vault", "9941!"].join("_"),
      "@db.internal.acme.dev:5432/knowledge_base"
    ].join("");
    const fakeBearer = ["vsh_session_", "9A7bC3dE5fG2hJ8kL4mN6pQ1rS"].join("");
    const fakePem = [
      ["-----BEGIN ", "RSA PRIVATE KEY-----"].join(""),
      "MIIEowIBAAKCAQEA7V9syntheticDemoPayloadOnlyNotARealKey0011223344",
      "5566778899AABBCCDDEEFFsyntheticBlockLineTwoForParserDemo99887766",
      ["-----END ", "RSA PRIVATE KEY-----"].join("")
    ].join("\n");
    const fakeCard = ["4532", "0151", "1283", "0366"].join("-");
    const fakeIban = ["DE89", "3704", "0044", "0532", "0130", "00"].join(" ");
    const fakeEmail = ["elena.vance", "acme-research.io"].join("@");
    const fakePhone = ["+1", "415", "890", "2341"].join("-");
    const fakeJwt = buildJwtFixture();
    return {
      ai: [
        "---",
        "title: LLM Architecture Notes",
        "updated: 2026-12-26",
        `webhook_secret: ${["whs", "9f8e7d6c5b4a3210"].join("_")}`,
        "---",
        "",
        "# AI Prompt Draft \u2014 [[System Architecture]]",
        "",
        "> [!warning] Before pasting to Claude or ChatGPT",
        `> Debug endpoint: https://api.acme-research.io/v2/sync?api_key=${fakeUrlTok}&limit=25`,
        "",
        "```env",
        `OPENAI_API_KEY=${fakeOpenAi}`,
        `AWS_ACCESS_KEY_ID=${fakeAws}`,
        `SESSION_JWT=${fakeJwt}`,
        "```",
        "",
        `Contact owner ${fakeEmail} if sync fails.`
      ].join("\n"),
      git: [
        "---",
        "title: Production Migration Checklist",
        "tags: [ops, obsidian-git]",
        "---",
        "",
        "# Pre-Git Runbook",
        "",
        "```bash",
        `export DATABASE_URL="${fakeDbUri}"`,
        `curl -H "Authorization: Bearer ${fakeBearer}" https://ops.acme-research.io/health`,
        "```",
        "",
        "```pem",
        fakePem,
        "```"
      ].join("\n"),
      crm: [
        "# Enterprise Client Onboarding \u2014 [[Acme Research]]",
        "",
        `- Primary contact: ${fakeEmail}`,
        `- Direct phone: ${fakePhone}`,
        `- Billing card on file: ${fakeCard}`,
        `- SEPA settlement IBAN: ${fakeIban}`,
        `- Follow-up email again: ${fakeEmail}`,
        "",
        "<!-- Intentionally ignored sample line below -->",
        `Internal test mailbox: ${["qa.alert", "acme-research.io"].join("@")} <!-- vaultshield-ignore-line -->`
      ].join("\n"),
      fp: [
        "---",
        "created: 2026-12-26T08:30:00Z",
        "note_id: 550e8400-e29b-41d4-a716-446655440000",
        "release: v1.5.0",
        "---",
        "",
        "# False-Positive Stress Test",
        "",
        "- Linked diagram embed: ![[architecture-diagram@2x.png]]",
        "- Wikilink note: [[2026-12-26 Daily Review]]",
        "- RFC 2606 example email: alice@example.com",
        "- Fictional 555 number: (415) 555-0199",
        "- Placeholder env var: `API_KEY=${OPENAI_API_KEY}`",
        "- Safe IPv4 address: 192.168.10.24",
        `- Ignored real email: ${fakeEmail} %% vaultshield-ignore-line %%`
      ].join("\n")
    };
  }
  function createBadge(text, className) {
    const el = document.createElement("span");
    el.className = className;
    el.textContent = text;
    return el;
  }
  function clearElement(el) {
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }
  function initDemo() {
    const inputEl = document.getElementById("demo-input");
    const outputEl = document.getElementById("demo-output");
    const findingsBody = document.getElementById("demo-findings-body");
    const emptyStateEl = document.getElementById("demo-findings-empty");
    const findingsTable = document.getElementById("demo-findings-table");
    const suppressToggle = document.getElementById("demo-suppress-examples");
    const statusRegion = document.getElementById("demo-status-region");
    const statTotal = document.getElementById("stat-total");
    const statCritHigh = document.getElementById("stat-crit-high");
    const statMedium = document.getElementById("stat-medium");
    const statLines = document.getElementById("stat-lines");
    const btnRun = document.getElementById("btn-run-demo");
    const btnCopy = document.getElementById("btn-copy-output");
    const btnClear = document.getElementById("btn-clear-input");
    if (!inputEl || !outputEl || !findingsBody || !suppressToggle) {
      return;
    }
    const samples = buildDemoSamples();
    let activeMode = "ai-redact";
    let lastOutput = "";
    const modeButtons = Array.from(
      document.querySelectorAll("[data-demo-mode]")
    );
    const presetButtons = Array.from(
      document.querySelectorAll("[data-demo-preset]")
    );
    function setStatus(message) {
      if (statusRegion) {
        statusRegion.textContent = message;
      }
    }
    function renderFindingsTable(findings) {
      clearElement(findingsBody);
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
        const tr = document.createElement("tr");
        const tdLoc = document.createElement("td");
        const locCode = document.createElement("code");
        locCode.textContent = `${f.line}:${f.column}`;
        tdLoc.appendChild(locCode);
        tr.appendChild(tdLoc);
        const tdSev = document.createElement("td");
        tdSev.appendChild(
          createBadge(f.severity.toUpperCase(), `badge badge-${f.severity}`)
        );
        tr.appendChild(tdSev);
        const tdCtx = document.createElement("td");
        const ctxLabel = f.contextDetail ? `${f.context} (${f.contextDetail})` : f.context;
        tdCtx.appendChild(createBadge(ctxLabel, "badge badge-context"));
        tr.appendChild(tdCtx);
        const tdRule = document.createElement("td");
        const strong = document.createElement("strong");
        strong.textContent = f.ruleId;
        tdRule.appendChild(strong);
        tdRule.appendChild(document.createTextNode(` \xB7 ${f.label}`));
        tr.appendChild(tdRule);
        const tdPreview = document.createElement("td");
        const prevCode = document.createElement("code");
        prevCode.textContent = f.maskedMatch;
        tdPreview.appendChild(prevCode);
        tr.appendChild(tdPreview);
        findingsBody.appendChild(tr);
      }
    }
    function runEvaluation() {
      const rawText = inputEl.value;
      const suppressExamples = suppressToggle.checked;
      const scanRes = scanMarkdown(rawText, {
        filePath: "demo-note.md",
        suppressHarmlessExamples: suppressExamples
      });
      if (activeMode === "ai-redact") {
        const res = redactForAi(rawText, {
          filePath: "demo-note.md",
          suppressHarmlessExamples: suppressExamples,
          includeAiBanner: true
        });
        lastOutput = res.redactedText;
      } else if (activeMode === "pseudonymize") {
        const session = new PseudonymSession();
        const res = redactMarkdown(rawText, {
          filePath: "demo-note.md",
          mode: "pseudonymize",
          proUnlocked: true,
          suppressHarmlessExamples: suppressExamples,
          session
        });
        const mapLines = res.pseudonymMap.length > 0 ? [
          "",
          "---",
          "# Local Session Pseudonym Map (never uploaded)",
          ...res.pseudonymMap.map(
            (entry) => `- ${entry.token} <- ${entry.maskedOriginal} (${entry.category}, x${entry.occurrences})`
          )
        ].join("\n") : "";
        lastOutput = res.redactedText + mapLines;
      } else {
        const report = auditVaultDocuments(
          [{ filePath: "demo-note.md", content: rawText }],
          { suppressHarmlessExamples: suppressExamples }
        );
        lastOutput = formatSarifReport(report);
      }
      outputEl.textContent = lastOutput;
      if (statTotal) {
        statTotal.textContent = String(scanRes.stats.totalFindings);
      }
      if (statCritHigh) {
        statCritHigh.textContent = String(
          scanRes.stats.bySeverity.critical + scanRes.stats.bySeverity.high
        );
      }
      if (statMedium) {
        statMedium.textContent = String(
          scanRes.stats.bySeverity.medium + scanRes.stats.bySeverity.low
        );
      }
      if (statLines) {
        statLines.textContent = `${scanRes.stats.linesScanned} (${scanRes.stats.ignoredLineCount} ignored)`;
      }
      renderFindingsTable(scanRes.findings);
      setStatus(
        scanRes.findings.length === 0 ? "Clean local scan: 0 unignored secrets or PII found." : `Detected and redacted ${scanRes.findings.length} item(s) locally in browser memory.`
      );
    }
    for (const btn of modeButtons) {
      btn.addEventListener("click", () => {
        const nextMode = btn.dataset.demoMode;
        if (!nextMode) {
          return;
        }
        activeMode = nextMode;
        for (const b of modeButtons) {
          b.setAttribute("aria-pressed", b === btn ? "true" : "false");
          b.classList.toggle("is-active", b === btn);
        }
        runEvaluation();
      });
    }
    for (const btn of presetButtons) {
      btn.addEventListener("click", () => {
        const key = btn.dataset.demoPreset;
        if (!key || !samples[key]) {
          return;
        }
        inputEl.value = samples[key];
        for (const b of presetButtons) {
          b.classList.toggle("is-active", b === btn);
        }
        runEvaluation();
      });
    }
    inputEl.addEventListener("input", runEvaluation);
    suppressToggle.addEventListener("change", runEvaluation);
    btnRun?.addEventListener("click", runEvaluation);
    btnClear?.addEventListener("click", () => {
      inputEl.value = "";
      runEvaluation();
      setStatus("Cleared input.");
    });
    btnCopy?.addEventListener("click", async () => {
      if (!lastOutput) {
        setStatus("Nothing to copy.");
        return;
      }
      try {
        await navigator.clipboard.writeText(lastOutput);
        setStatus("Copied sanitized output to clipboard.");
      } catch {
        setStatus("Clipboard write blocked by browser context; select output manually.");
      }
    });
    inputEl.value = samples.ai ?? "";
    runEvaluation();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initDemo);
  } else {
    initDemo();
  }
})();
