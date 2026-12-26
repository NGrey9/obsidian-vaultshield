export type MarkdownContextKind =
  | 'frontmatter'
  | 'code_block'
  | 'inline_code'
  | 'wikilink'
  | 'callout'
  | 'url_query'
  | 'prose';

export interface TextRange {
  start: number;
  end: number;
}

export interface WikilinkSpan extends TextRange {
  target: string;
  alias?: string;
  isEmbed: boolean;
}

export interface FrontmatterEntry {
  key: string;
  rawValue: string;
  valueStart: number;
  valueEnd: number;
  line: number;
}

export interface LineMetadata {
  lineNumber: number; // 1-based
  start: number; // 0-based UTF-16 offset
  end: number; // 0-based UTF-16 offset (excluding newline)
  raw: string;
  context: 'frontmatter' | 'code_block' | 'callout' | 'prose';
  codeLanguage?: string;
  calloutType?: string;
  frontmatterKey?: string;
}

export interface ParsedMarkdownDocument {
  text: string;
  lineStarts: number[];
  lines: LineMetadata[];
  frontmatterRange: TextRange | null;
  frontmatterEntries: FrontmatterEntry[];
  codeBlockRanges: Array<TextRange & { language: string }>;
  inlineCodeSpans: TextRange[];
  wikilinkSpans: WikilinkSpan[];
  ignoredLines: Map<number, Set<string> | 'ALL'>;
}

export interface LineColumn {
  line: number;
  column: number;
}

const IGNORE_LINE_RE =
  /(?:<!--|%%|#|\/\/)\s*vaultshield-ignore-line(?::([A-Za-z0-9_,-]+))?\s*(?:-->|%%)?/i;
const IGNORE_NEXT_LINE_RE =
  /(?:<!--|%%|#|\/\/)\s*vaultshield-ignore-next-line(?::([A-Za-z0-9_,-]+))?\s*(?:-->|%%)?/i;
const IGNORE_START_RE =
  /(?:<!--|%%|#|\/\/)\s*vaultshield-ignore-start(?::([A-Za-z0-9_,-]+))?\s*(?:-->|%%)?/i;
const IGNORE_END_RE =
  /(?:<!--|%%|#|\/\/)\s*vaultshield-ignore-end\s*(?:-->|%%)?/i;

function parseRuleList(raw?: string): Set<string> | 'ALL' {
  if (!raw || raw.trim() === '') {
    return 'ALL';
  }
  const items = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length > 0);
  if (items.length === 0) {
    return 'ALL';
  }
  return new Set(items);
}

function mergeIgnoreEntry(
  map: Map<number, Set<string> | 'ALL'>,
  lineNumber: number,
  addition: Set<string> | 'ALL',
): void {
  const existing = map.get(lineNumber);
  if (existing === 'ALL' || addition === 'ALL') {
    map.set(lineNumber, 'ALL');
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

export function isLineIgnored(
  ignoredLines: Map<number, Set<string> | 'ALL'>,
  lineNumber: number,
  category: string,
  ruleId: string,
): boolean {
  const entry = ignoredLines.get(lineNumber);
  if (!entry) {
    return false;
  }
  if (entry === 'ALL') {
    return true;
  }
  return (
    entry.has(category.toLowerCase()) || entry.has(ruleId.toLowerCase())
  );
}

export function offsetToPosition(
  lineStarts: number[],
  offset: number,
): LineColumn {
  const clamped = Math.max(0, offset);
  let low = 0;
  let high = lineStarts.length - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1;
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
    column: clamped - lineStart + 1,
  };
}

export function parseMarkdownDocument(text: string): ParsedMarkdownDocument {
  const lineStarts: number[] = [];
  const rawLines: Array<{ start: number; end: number; raw: string }> = [];

  let pos = 0;
  while (pos <= text.length) {
    const nl = text.indexOf('\n', pos);
    if (nl === -1) {
      const raw = text.slice(pos).replace(/\r$/, '');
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
      rawLines.push({ start: pos, end: pos, raw: '' });
      break;
    }
  }

  let frontmatterEndLineIndex = -1;
  if (rawLines.length >= 2 && rawLines[0]?.raw.trim() === '---') {
    for (let i = 1; i < rawLines.length; i++) {
      const trimmed = rawLines[i]?.raw.trim() ?? '';
      if (trimmed === '---' || trimmed === '...') {
        frontmatterEndLineIndex = i;
        break;
      }
    }
  }

  const frontmatterRange: TextRange | null =
    frontmatterEndLineIndex > 0
      ? {
          start: 0,
          end: rawLines[frontmatterEndLineIndex]?.end ?? 0,
        }
      : null;

  const lines: LineMetadata[] = [];
  const frontmatterEntries: FrontmatterEntry[] = [];
  const codeBlockRanges: Array<TextRange & { language: string }> = [];
  const inlineCodeSpans: TextRange[] = [];
  const wikilinkSpans: WikilinkSpan[] = [];
  const ignoredLines = new Map<number, Set<string> | 'ALL'>();

  let inCodeBlock = false;
  let fenceChar = '';
  let fenceLen = 0;
  let codeBlockLang = '';
  let codeBlockStart = 0;

  let activeCalloutType: string | undefined;
  let ignoreBlockRules: Set<string> | 'ALL' | null = null;

  for (let i = 0; i < rawLines.length; i++) {
    const info = rawLines[i]!;
    const lineNumber = i + 1;
    const raw = info.raw;

    // Track ignore directives on every line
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
        parseRuleList(nextLineMatch[1]),
      );
    }

    // 1. Frontmatter lines
    if (frontmatterEndLineIndex > 0 && i <= frontmatterEndLineIndex) {
      let fmKey: string | undefined;
      if (i > 0 && i < frontmatterEndLineIndex) {
        const kvMatch = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(raw);
        if (kvMatch) {
          const key = kvMatch[1]!;
          const rest = kvMatch[2] ?? '';
          fmKey = key;
          if (rest.trim().length > 0) {
            const colonIdx = raw.indexOf(':');
            const leadingSpaces = raw.slice(colonIdx + 1).search(/\S/);
            const valueStart = info.start + colonIdx + 1 + Math.max(0, leadingSpaces);
            // Strip trailing comment if present outside quotes
            let cleanValue = rest.trim();
            let valueEnd = valueStart + cleanValue.length;
            if (
              (cleanValue.startsWith('"') && cleanValue.endsWith('"') && cleanValue.length >= 2) ||
              (cleanValue.startsWith("'") && cleanValue.endsWith("'") && cleanValue.length >= 2)
            ) {
              cleanValue = cleanValue.slice(1, -1);
              valueEnd = valueEnd - 1;
              frontmatterEntries.push({
                key,
                rawValue: cleanValue,
                valueStart: valueStart + 1,
                valueEnd,
                line: lineNumber,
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
                line: lineNumber,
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
        context: 'frontmatter',
        frontmatterKey: fmKey,
      });
      continue;
    }

    // Strip leading blockquote markers for fence detection inside callouts
    const strippedQuote = raw.replace(/^\s*(?:>\s*)+/, '');

    // 2. Fenced code block detection
    if (!inCodeBlock) {
      const openFence = /^\s*(`{3,}|~{3,})([^\r\n]*)$/.exec(strippedQuote);
      if (openFence) {
        const marker = openFence[1]!;
        const lang = (openFence[2] ?? '').trim().split(/\s+/)[0] ?? '';
        // Backtick fences cannot have backticks in info string per CommonMark
        if (!(marker[0] === '`' && (openFence[2] ?? '').includes('`'))) {
          inCodeBlock = true;
          fenceChar = marker[0]!;
          fenceLen = marker.length;
          codeBlockLang = lang.toLowerCase();
          codeBlockStart = info.start;
          lines.push({
            lineNumber,
            start: info.start,
            end: info.end,
            raw,
            context: 'code_block',
            codeLanguage: codeBlockLang,
            calloutType: activeCalloutType,
          });
          continue;
        }
      }
    } else {
      const closeTrimmed = strippedQuote.trim();
      const isClosingFence =
        closeTrimmed.length >= fenceLen &&
        closeTrimmed.split('').every((ch) => ch === fenceChar);
      lines.push({
        lineNumber,
        start: info.start,
        end: info.end,
        raw,
        context: 'code_block',
        codeLanguage: codeBlockLang,
        calloutType: activeCalloutType,
      });
      if (isClosingFence) {
        codeBlockRanges.push({
          start: codeBlockStart,
          end: info.end,
          language: codeBlockLang,
        });
        inCodeBlock = false;
        fenceChar = '';
        fenceLen = 0;
        codeBlockLang = '';
      }
      continue;
    }

    // 3. Callouts
    const calloutStart = /^\s*>\s*\[!([A-Za-z0-9_-]+)\][+-]?/.exec(raw);
    if (calloutStart) {
      activeCalloutType = calloutStart[1]!.toLowerCase();
    } else if (!/^\s*>/.test(raw)) {
      activeCalloutType = undefined;
    }

    lines.push({
      lineNumber,
      start: info.start,
      end: info.end,
      raw,
      context: activeCalloutType ? 'callout' : 'prose',
      calloutType: activeCalloutType,
    });

    // 4. Inline code spans and Obsidian wikilinks on non-code-block lines
    const lineInlineSpans = findInlineCodeSpansOnLine(raw, info.start);
    for (const sp of lineInlineSpans) {
      inlineCodeSpans.push(sp);
    }

    const lineWikilinks = findWikilinksOnLine(raw, info.start, lineInlineSpans);
    for (const wl of lineWikilinks) {
      wikilinkSpans.push(wl);
    }
  }

  // Handle unclosed fenced code block cleanly
  if (inCodeBlock && rawLines.length > 0) {
    codeBlockRanges.push({
      start: codeBlockStart,
      end: rawLines[rawLines.length - 1]!.end,
      language: codeBlockLang,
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
    ignoredLines,
  };
}

function findInlineCodeSpansOnLine(line: string, baseOffset: number): TextRange[] {
  const spans: TextRange[] = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] === '`') {
      let tickCount = 0;
      while (i + tickCount < line.length && line[i + tickCount] === '`') {
        tickCount++;
      }
      const openEnd = i + tickCount;
      let j = openEnd;
      let foundClose = -1;
      while (j < line.length) {
        if (line[j] === '`') {
          let closeCount = 0;
          while (j + closeCount < line.length && line[j + closeCount] === '`') {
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
          end: baseOffset + foundClose,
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

function findWikilinksOnLine(
  line: string,
  baseOffset: number,
  inlineSpans: TextRange[],
): WikilinkSpan[] {
  const results: WikilinkSpan[] = [];
  const wikiRe = /(!?)\[\[([^\]\r\n]+)\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = wikiRe.exec(line)) !== null) {
    const absStart = baseOffset + match.index;
    const absEnd = absStart + match[0].length;
    const insideInlineCode = inlineSpans.some(
      (sp) => absStart >= sp.start && absEnd <= sp.end,
    );
    if (insideInlineCode) {
      continue;
    }
    const inner = match[2] ?? '';
    const pipeIdx = inner.indexOf('|');
    const target = pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner;
    const alias = pipeIdx >= 0 ? inner.slice(pipeIdx + 1) : undefined;
    results.push({
      start: absStart,
      end: absEnd,
      target,
      alias,
      isEmbed: match[1] === '!',
    });
  }
  return results;
}

export function getContextAtRange(
  doc: ParsedMarkdownDocument,
  start: number,
  end: number,
): { context: MarkdownContextKind; contextDetail?: string } {
  const pos = offsetToPosition(doc.lineStarts, start);
  const lineMeta = doc.lines[pos.line - 1];

  if (lineMeta?.context === 'frontmatter') {
    return {
      context: 'frontmatter',
      contextDetail: lineMeta.frontmatterKey,
    };
  }
  if (lineMeta?.context === 'code_block') {
    return {
      context: 'code_block',
      contextDetail: lineMeta.codeLanguage || 'plain',
    };
  }
  for (const wl of doc.wikilinkSpans) {
    if (start >= wl.start && end <= wl.end) {
      return {
        context: 'wikilink',
        contextDetail: wl.target,
      };
    }
  }
  for (const sp of doc.inlineCodeSpans) {
    if (start >= sp.start && end <= sp.end) {
      return {
        context: 'inline_code',
      };
    }
  }
  if (lineMeta?.context === 'callout') {
    return {
      context: 'callout',
      contextDetail: lineMeta.calloutType,
    };
  }
  return { context: 'prose' };
}
