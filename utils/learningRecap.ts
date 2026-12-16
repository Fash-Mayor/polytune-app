import type { TargetLanguageCode } from "../constants/languages";
import type {
  KnownWord,
  LearningRecapSummary,
  LearningStats,
  RecapTimeframe,
  RecapTopTrack,
  UserSongProgress,
  VocabItem,
} from "../types/learning";
import {
  buildCanonicalSongKey,
  buildWordMasteryIndex,
  computeSongMasteryFromKeyWords,
  isVocabItemKnown,
  type WordMasteryIndex,
} from "./songMastery";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function isInSameLocalMonth(isoDate: string | null | undefined, now: Date): boolean {
  if (!isoDate) return false;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return false;
  return (
    parsed.getFullYear() === now.getFullYear() &&
    parsed.getMonth() === now.getMonth()
  );
}

export type ComputeLearningRecapInput = {
  timeframe: RecapTimeframe;
  vocab: readonly VocabItem[];
  knownWords: readonly KnownWord[];
  songProgress: readonly UserSongProgress[];
  stats: LearningStats;
  wordMasteryIndex?: WordMasteryIndex;
  now?: Date;
};

/**
 * Pure client-side aggregator computing Spotify Wrapped-style Monthly or
 * All-Time learning recap statistics from local/synced learning state.
 */
export function computeLearningRecap(
  input: ComputeLearningRecapInput,
): LearningRecapSummary {
  const now = input.now ?? new Date();
  const isMonth = input.timeframe === "month";
  const periodLabel = isMonth
    ? `${MONTH_NAMES[now.getMonth()]} ${now.getFullYear()}`
    : "All-Time";

  const scopedVocab = isMonth
    ? input.vocab.filter((v) => isInSameLocalMonth(v.createdAt, now))
    : [...input.vocab];

  const scopedKnownWords = isMonth
    ? input.knownWords.filter((k) => isInSameLocalMonth(k.createdAt, now))
    : [...input.knownWords];

  const scopedProgress = isMonth
    ? input.songProgress.filter((p) => isInSameLocalMonth(p.lastStudiedAt, now))
    : [...input.songProgress];

  // Unique words learned & known in scope (deduplicated across vocab & knownWords)
  const learnedSet = new Set<string>();
  const knownSet = new Set<string>();
  for (const item of scopedVocab) {
    const key = `${item.normalizedTerm}::${item.targetLanguage}`;
    learnedSet.add(key);
    if (isVocabItemKnown(item)) {
      knownSet.add(key);
    }
  }
  for (const kw of scopedKnownWords) {
    const key = `${kw.normalizedTerm}::${kw.targetLanguage}`;
    learnedSet.add(key);
    knownSet.add(key);
  }

  // Unique songs studied in scope (lessons + songs with saved flashcards)
  const songKeys = new Set<string>();
  for (const p of scopedProgress) {
    songKeys.add(p.songKey);
  }
  for (const item of scopedVocab) {
    if (item.songTitle) {
      songKeys.add(
        buildCanonicalSongKey(
          item.songTitle,
          item.songArtist || "Unknown Artist",
          item.targetLanguage,
        ),
      );
    }
  }

  const quizzesCompleted = scopedProgress.reduce(
    (sum, p) => sum + Math.max(0, p.quizAttempts),
    0,
  );

  // Pick top mastered track from scoped songProgress (falling back to vocab-only tracks)
  const masteryIndex =
    input.wordMasteryIndex ??
    buildWordMasteryIndex(input.vocab, input.knownWords);
  let topTrack: RecapTopTrack | null = null;
  let bestRank = -1;

  for (const p of scopedProgress) {
    const breakdown = computeSongMasteryFromKeyWords(
      p.keyWordTerms,
      p.targetLanguage,
      input.vocab,
      input.knownWords,
      masteryIndex,
    );
    const quizPct =
      p.quizTotal > 0 ? Math.round((p.bestQuizScore / p.quizTotal) * 100) : 0;
    // Prioritize mastery, then best quiz score, then key word richness.
    const rank = breakdown.masteryPercent * 1000 + quizPct * 10 + breakdown.totalKeyWords;
    if (rank > bestRank) {
      bestRank = rank;
      topTrack = {
        trackTitle: p.trackTitle,
        artistName: p.artistName,
        masteryPercent: breakdown.masteryPercent,
        cefrLevel: p.cefrLevel,
        bestQuizScore: p.bestQuizScore,
        quizTotal: p.quizTotal,
      };
    }
  }

  if (!topTrack && scopedVocab.length > 0) {
    const grouped = new Map<
      string,
      { title: string; artist: string; total: number; known: number }
    >();
    for (const item of scopedVocab) {
      if (!item.songTitle) continue;
      const key = `${item.songTitle.toLowerCase()}::${item.songArtist.toLowerCase()}`;
      const entry = grouped.get(key) ?? {
        title: item.songTitle,
        artist: item.songArtist || "Unknown Artist",
        total: 0,
        known: 0,
      };
      entry.total += 1;
      if (isVocabItemKnown(item)) entry.known += 1;
      grouped.set(key, entry);
    }

    let bestBucketRank = -1;
    for (const bucket of grouped.values()) {
      const pct = Math.round((bucket.known / Math.max(1, bucket.total)) * 100);
      const rank = bucket.total * 1000 + pct;
      if (rank > bestBucketRank) {
        bestBucketRank = rank;
        topTrack = {
          trackTitle: bucket.title,
          artistName: bucket.artist,
          masteryPercent: pct,
          cefrLevel: "",
          bestQuizScore: 0,
          quizTotal: 0,
        };
      }
    }
  }

  // Determine most-studied target language
  const langCounts = new Map<TargetLanguageCode, number>();
  for (const item of scopedVocab) {
    langCounts.set(
      item.targetLanguage,
      (langCounts.get(item.targetLanguage) ?? 0) + 1,
    );
  }
  for (const p of scopedProgress) {
    langCounts.set(
      p.targetLanguage,
      (langCounts.get(p.targetLanguage) ?? 0) + 2,
    );
  }
  let topLanguage: TargetLanguageCode | null = null;
  let maxLangScore = 0;
  for (const [code, count] of langCounts.entries()) {
    if (count > maxLangScore) {
      maxLangScore = count;
      topLanguage = code;
    }
  }

  return {
    timeframe: input.timeframe,
    periodLabel,
    wordsLearned: learnedSet.size,
    knownWordsCount: knownSet.size,
    songsStudied: songKeys.size,
    quizzesCompleted,
    totalReviews: input.stats.totalReviews,
    currentStreak: input.stats.currentStreak,
    longestStreak: input.stats.longestStreak,
    topTrack,
    topLanguage,
  };
}
