export type ClozeSegment = {
  text: string;
  masked: boolean;
};

export type SmartClozeSource = "vocab" | "lesson" | "fallback" | "none";

export type SmartClozeLineMask = {
  segments: ClozeSegment[];
  maskedWords: string[];
  source: SmartClozeSource;
};

type Span = { start: number; end: number };

const MAX_MASKS_PER_LINE = 2;

const COMMON_STOPWORDS = new Set([
  "this", "that", "with", "from", "they", "them", "your", "have", "were",
  "been", "will", "just", "into", "when", "what", "where", "there", "their",
  "about", "would", "could", "should", "para", "como", "pero", "todo", "nada",
  "esta", "esto", "aqui", "cuando", "donde", "porque", "dans", "avec", "pour",
  "mais", "tout", "plus", "nous", "vous", "elle", "sont", "c'est", "nicht",
  "mich", "dich", "mein", "dein", "eine", "einen", "aber", "wenn", "noch",
  "voce", "você", "isso", "aqui", "como", "mais", "sono", "della", "anche",
]);

const WORD_CHAR_RE = /[\p{L}\p{N}]/u;

function isLatinTerm(text: string): boolean {
  return /^[\p{Script=Latin}\p{N}'-]+(?:\s+[\p{Script=Latin}\p{N}'-]+)*$/u.test(text);
}

function hasWordBoundaries(line: string, start: number, end: number): boolean {
  const prev = start > 0 ? line[start - 1] : "";
  const next = end < line.length ? line[end] : "";
  if (prev && WORD_CHAR_RE.test(prev)) return false;
  if (next && WORD_CHAR_RE.test(next)) return false;
  return true;
}

function overlapsAny(span: Span, existing: readonly Span[]): boolean {
  return existing.some(
    (other) => span.start < other.end && span.end > other.start,
  );
}

function findTermSpan(
  line: string,
  lineLower: string,
  candidate: string,
  existing: readonly Span[],
): Span | null {
  const clean = candidate.trim();
  if (!clean) return null;

  const isLatin = isLatinTerm(clean);
  if (isLatin && clean.length < 2) return null;

  const targetLower = clean.toLowerCase();
  let searchFrom = 0;
  while (searchFrom < line.length) {
    const idx = lineLower.indexOf(targetLower, searchFrom);
    if (idx === -1) break;
    const end = idx + clean.length;
    const span: Span = { start: idx, end };
    if (
      (!isLatin || hasWordBoundaries(line, idx, end)) &&
      !overlapsAny(span, existing)
    ) {
      return span;
    }
    searchFrom = idx + 1;
  }
  return null;
}

function matchCandidates(
  line: string,
  candidates: readonly string[],
  existing: Span[],
): boolean {
  if (candidates.length === 0 || existing.length >= MAX_MASKS_PER_LINE) {
    return false;
  }

  const lineLower = line.toLowerCase();
  const sorted = Array.from(
    new Set(candidates.map((c) => c.trim()).filter((c) => c.length > 0)),
  ).sort((a, b) => b.length - a.length);

  let matchedAny = false;
  for (const term of sorted) {
    if (existing.length >= MAX_MASKS_PER_LINE) break;
    // Skip masking the entire line when a saved phrase equals the whole lyric.
    if (term.length >= line.trim().length) continue;
    const span = findTermSpan(line, lineLower, term, existing);
    if (span) {
      existing.push(span);
      matchedAny = true;
    }
  }
  return matchedAny;
}

function findFallbackSpan(line: string): Span | null {
  const trimmed = line.trim();
  if (trimmed.length < 4) return null;

  // 1. Space-separated scripts (Latin, Hangul with spaces, Cyrillic, Arabic, Indic)
  const wordRegex = /[\p{L}\p{N}']+/gu;
  const words: Array<{ text: string; start: number; end: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = wordRegex.exec(line)) !== null) {
    words.push({
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
    });
  }

  if (words.length >= 2) {
    const scored = words
      .filter((w) => {
        const lower = w.text.toLowerCase();
        if (COMMON_STOPWORDS.has(lower)) return false;
        return isLatinTerm(w.text) ? w.text.length >= 4 : w.text.length >= 2;
      })
      .sort((a, b) => b.text.length - a.text.length);

    const best = scored[0];
    if (best && best.text.length < trimmed.length) {
      return { start: best.start, end: best.end };
    }
    return null;
  }

  // 2. Continuous non-spaced script (Japanese, Chinese, Thai)
  const runRegex = /[\u3040-\u30ff\u4e00-\u9fff\u0e00-\u0e7f]+/g;
  let longestRun: { start: number; len: number } | null = null;
  let runMatch: RegExpExecArray | null;
  while ((runMatch = runRegex.exec(line)) !== null) {
    if (!longestRun || runMatch[0].length > longestRun.len) {
      longestRun = { start: runMatch.index, len: runMatch[0].length };
    }
  }

  if (longestRun && longestRun.len >= 4) {
    const maskLen = longestRun.len >= 7 ? 3 : 2;
    const offset = Math.max(1, Math.floor((longestRun.len - maskLen) / 2));
    return {
      start: longestRun.start + offset,
      end: longestRun.start + offset + maskLen,
    };
  }

  return null;
}

function buildSegmentsFromSpans(
  line: string,
  spans: Span[],
  source: SmartClozeSource,
): SmartClozeLineMask {
  if (spans.length === 0) {
    return {
      segments: [{ text: line, masked: false }],
      maskedWords: [],
      source: "none",
    };
  }

  const ordered = [...spans].sort((a, b) => a.start - b.start);
  const segments: ClozeSegment[] = [];
  const maskedWords: string[] = [];
  let cursor = 0;

  for (const span of ordered) {
    if (span.start > cursor) {
      segments.push({ text: line.slice(cursor, span.start), masked: false });
    }
    const word = line.slice(span.start, span.end);
    segments.push({ text: word, masked: true });
    maskedWords.push(word);
    cursor = span.end;
  }

  if (cursor < line.length) {
    segments.push({ text: line.slice(cursor), masked: false });
  }

  return { segments, maskedWords, source };
}

/**
 * 3-tier zero-AI Smart Cloze ("Listen & Catch") masker:
 *   1. User's saved `vocabTerms` appearing in the line
 *   2. Song's unlocked `lessonTerms` appearing in the line
 *   3. Instant script-aware content-word / CJK segment fallback
 */
export function buildSmartClozeForLine(
  lineText: string,
  options: {
    vocabTerms?: readonly string[];
    lessonTerms?: readonly string[];
  } = {},
): SmartClozeLineMask {
  if (!lineText || !lineText.trim()) {
    return { segments: [], maskedWords: [], source: "none" };
  }

  const spans: Span[] = [];
  const matchedVocab = matchCandidates(
    lineText,
    options.vocabTerms ?? [],
    spans,
  );
  const matchedLesson = matchCandidates(
    lineText,
    options.lessonTerms ?? [],
    spans,
  );

  if (spans.length > 0) {
    return buildSegmentsFromSpans(
      lineText,
      spans,
      matchedVocab ? "vocab" : matchedLesson ? "lesson" : "none",
    );
  }

  const fallback = findFallbackSpan(lineText);
  if (fallback) {
    return buildSegmentsFromSpans(lineText, [fallback], "fallback");
  }

  return {
    segments: [{ text: lineText, masked: false }],
    maskedWords: [],
    source: "none",
  };
}
