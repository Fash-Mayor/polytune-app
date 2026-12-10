import type { LearningStats } from "../types/learning";

const CLOZE_BLANK = "_____";

export function normalizeTerm(term: string): string {
  return term.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

function isAsciiWord(text: string): boolean {
  return /^[A-Za-z0-9'-]+(?:\s+[A-Za-z0-9'-]+)*$/.test(text);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function maskCandidate(line: string, candidate: string): string | null {
  const clean = candidate.trim();
  if (!clean) return null;

  // For Latin/ASCII terms, prefer word-boundary case-insensitive matching so
  // masking "in" doesn't corrupt "singing"; fall back to substring if needed.
  if (isAsciiWord(clean)) {
    const wordBoundary = new RegExp(`\\b${escapeRegExp(clean)}\\b`, "i");
    if (wordBoundary.test(line)) {
      return line.replace(wordBoundary, CLOZE_BLANK);
    }
    const lowerIdx = line.toLowerCase().indexOf(clean.toLowerCase());
    if (lowerIdx !== -1) {
      return (
        line.slice(0, lowerIdx) +
        CLOZE_BLANK +
        line.slice(lowerIdx + clean.length)
      );
    }
    return null;
  }

  // Non-Latin scripts (Japanese, Korean, Chinese, Arabic, Hindi, Cyrillic, Thai):
  // exact substring match directly on NFC/NFKC text (no ASCII word boundaries).
  const exactIdx = line.indexOf(clean);
  if (exactIdx !== -1) {
    return (
      line.slice(0, exactIdx) + CLOZE_BLANK + line.slice(exactIdx + clean.length)
    );
  }

  const lowerIdx = line.toLowerCase().indexOf(clean.toLowerCase());
  if (lowerIdx !== -1) {
    return (
      line.slice(0, lowerIdx) +
      CLOZE_BLANK +
      line.slice(lowerIdx + clean.length)
    );
  }

  return null;
}

/**
 * Masks the saved vocabulary word inside its source lyric line using the exact
 * `surfaceForm` first, then falling back to `lemma`. Works across CJK, Hangul,
 * Arabic, Devanagari, Cyrillic, Thai, and Latin scripts.
 */
export function buildClozeLine(
  lyricLine: string,
  surfaceForm: string,
  lemma: string,
): { maskedLine: string; matched: boolean } {
  const cleanLine = lyricLine.trim();
  if (!cleanLine) return { maskedLine: "", matched: false };

  const fromSurface = maskCandidate(cleanLine, surfaceForm);
  if (fromSurface !== null) {
    return { maskedLine: fromSurface, matched: true };
  }

  if (lemma && lemma !== surfaceForm) {
    const fromLemma = maskCandidate(cleanLine, lemma);
    if (fromLemma !== null) {
      return { maskedLine: fromLemma, matched: true };
    }
  }

  return { maskedLine: cleanLine, matched: false };
}

export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dayDiff(fromDateStr: string, toDateStr: string): number {
  const [fy, fm, fd] = fromDateStr.split("-").map(Number);
  const [ty, tm, td] = toDateStr.split("-").map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return Number.NaN;
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / (24 * 60 * 60 * 1000));
}

export function createEmptyLearningStats(): LearningStats {
  return {
    currentStreak: 0,
    longestStreak: 0,
    lastStudyDate: null,
    totalReviews: 0,
    todayReviews: 0,
    todayDate: null,
    learnerLevel: "beginner",
    levelQuizPasses: 0,
    levelPassedKeys: [],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Computes updated daily streak and review counters using the user's local
 * calendar date (YYYY-MM-DD) so late-night studying never breaks at UTC midnight.
 */
export function computeUpdatedStreak(
  stats: LearningStats,
  localDateStr: string,
  incrementReviews: boolean,
): LearningStats {
  let currentStreak = stats.currentStreak;
  let longestStreak = stats.longestStreak;

  if (!stats.lastStudyDate) {
    currentStreak = 1;
  } else {
    const diff = dayDiff(stats.lastStudyDate, localDateStr);
    if (diff === 0) {
      currentStreak = Math.max(1, currentStreak);
    } else if (diff === 1) {
      currentStreak = Math.max(1, currentStreak) + 1;
    } else if (diff > 1) {
      currentStreak = 1;
    }
    // If diff < 0 (device clock drifted backwards), keep streak unchanged.
  }

  longestStreak = Math.max(longestStreak, currentStreak);

  const isSameReviewDay = stats.todayDate === localDateStr;
  const todayReviews = isSameReviewDay
    ? stats.todayReviews + (incrementReviews ? 1 : 0)
    : incrementReviews
      ? 1
      : 0;

  return {
    ...stats,
    currentStreak,
    longestStreak,
    lastStudyDate:
      stats.lastStudyDate && dayDiff(stats.lastStudyDate, localDateStr) < 0
        ? stats.lastStudyDate
        : localDateStr,
    totalReviews: stats.totalReviews + (incrementReviews ? 1 : 0),
    todayReviews,
    todayDate: localDateStr,
    updatedAt: new Date().toISOString(),
  };
}
