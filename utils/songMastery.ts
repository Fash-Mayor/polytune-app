import type { TargetLanguageCode } from "../constants/languages";
import type { LyricLine } from "../types/lyrics";
import type {
  KnownWord,
  SongMasteryBreakdown,
  SongQuizQuestion,
  VocabItem,
  WordMasteryStatus,
} from "../types/learning";
import { normalizeTerm } from "./cloze";
import { isCardFsrsMastered } from "./fsrs";

const POST_SONG_NUDGE_MIN_LINES = 6;
const POST_SONG_NUDGE_MIN_END_MS = 30_000;
const POST_SONG_NUDGE_PROGRESS_RATIO = 0.8;

function normalizeSongSegment(value: string): string {
  return value
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .slice(0, 200);
}

/**
 * Collision-free, synchronous canonical song key shared identically between
 * the frontend (AsyncStorage, user_song_progress) and the song-lesson Edge Function.
 */
export function buildCanonicalSongKey(
  trackTitle: string,
  artistName: string,
  targetLanguage: TargetLanguageCode | string,
): string {
  const normTitle = normalizeSongSegment(trackTitle);
  const normArtist = normalizeSongSegment(artistName);
  const normLang = targetLanguage.trim().toLowerCase();
  return `v1::${encodeURIComponent(normTitle)}::${encodeURIComponent(normArtist)}::${normLang}`;
}

/**
 * Combines intuitive syllable phonetics + technical IPA cleanly without dangling separators.
 * Example: "sah-RAHNG-heh · /sa.ɾaŋ.ɦɛ/"
 */
export function formatPhoneticDisplay(
  phonetic?: string | null,
  ipa?: string | null,
): string {
  const cleanPhonetic = (phonetic ?? "").trim();
  const cleanIpa = (ipa ?? "").trim();
  if (cleanPhonetic && cleanIpa) {
    return `${cleanPhonetic} · ${cleanIpa}`;
  }
  return cleanPhonetic || cleanIpa;
}

/**
 * Builds clean primary + secondary pronunciation lines for flashcards & cards
 * without repeating identical reading/phonetic text.
 */
export function formatPronunciationLines(params: {
  reading?: string | null;
  phonetic?: string | null;
  ipa?: string | null;
}): { phoneticLine: string; readingLine: string } {
  const phoneticLine = formatPhoneticDisplay(params.phonetic, params.ipa);
  const cleanReading = (params.reading ?? "").trim();
  const cleanPhonetic = (params.phonetic ?? "").trim();

  if (!cleanReading) {
    return { phoneticLine, readingLine: "" };
  }
  if (
    cleanPhonetic &&
    cleanReading.toLowerCase() === cleanPhonetic.toLowerCase()
  ) {
    return { phoneticLine, readingLine: "" };
  }
  return { phoneticLine, readingLine: cleanReading };
}

export function isVocabItemKnown(
  item: Pick<VocabItem, "manuallyKnown" | "reps" | "stability">,
): boolean {
  return Boolean(item.manuallyKnown) || isCardFsrsMastered(item);
}

export type WordMasteryIndex = Map<string, WordMasteryStatus>;

/**
 * Builds an O(V + K) lookup map for instant O(1) word mastery queries.
 * Matches `getWordMasteryStatus` precedence: `vocab` entries override `knownWords`,
 * and earlier `vocab` entries take precedence when surface forms collide.
 */
export function buildWordMasteryIndex(
  vocab: readonly VocabItem[],
  knownWords: readonly KnownWord[],
): WordMasteryIndex {
  const index: WordMasteryIndex = new Map();

  for (const kw of knownWords) {
    if (!kw.normalizedTerm) continue;
    index.set(`${kw.normalizedTerm}::${kw.targetLanguage}`, "known");
  }

  for (let i = vocab.length - 1; i >= 0; i--) {
    const v = vocab[i]!;
    const status: WordMasteryStatus = isVocabItemKnown(v) ? "known" : "learning";
    if (v.normalizedTerm) {
      index.set(`${v.normalizedTerm}::${v.targetLanguage}`, status);
    }
    if (v.surfaceForm) {
      const normSurface = normalizeTerm(v.surfaceForm);
      if (normSurface && normSurface !== v.normalizedTerm) {
        index.set(`${normSurface}::${v.targetLanguage}`, status);
      }
    }
  }

  return index;
}

export function getWordMasteryStatusFromIndex(
  term: string,
  targetLanguage: TargetLanguageCode,
  index: WordMasteryIndex,
): WordMasteryStatus {
  const norm = normalizeTerm(term);
  if (!norm) return "unseen";
  return index.get(`${norm}::${targetLanguage}`) ?? "unseen";
}

export function getWordMasteryStatus(
  term: string,
  targetLanguage: TargetLanguageCode,
  vocab: readonly VocabItem[],
  knownWords: readonly KnownWord[],
): WordMasteryStatus {
  const norm = normalizeTerm(term);
  if (!norm) return "unseen";

  const vocabMatch = vocab.find(
    (v) =>
      v.targetLanguage === targetLanguage &&
      (v.normalizedTerm === norm || normalizeTerm(v.surfaceForm) === norm),
  );
  if (vocabMatch) {
    return isVocabItemKnown(vocabMatch) ? "known" : "learning";
  }

  const knownMatch = knownWords.some(
    (k) => k.targetLanguage === targetLanguage && k.normalizedTerm === norm,
  );
  return knownMatch ? "known" : "unseen";
}

export function isTermKnown(
  term: string,
  targetLanguage: TargetLanguageCode,
  vocab: readonly VocabItem[],
  knownWords: readonly KnownWord[],
): boolean {
  return (
    getWordMasteryStatus(term, targetLanguage, vocab, knownWords) === "known"
  );
}

export function computeSongMasteryFromKeyWords(
  keyWordTerms: readonly string[],
  targetLanguage: TargetLanguageCode,
  vocab: readonly VocabItem[],
  knownWords: readonly KnownWord[],
  masteryIndex?: WordMasteryIndex,
): SongMasteryBreakdown {
  const uniqueTerms = Array.from(
    new Set(keyWordTerms.map((t) => normalizeTerm(t)).filter(Boolean)),
  );
  const totalKeyWords = uniqueTerms.length;
  if (totalKeyWords === 0) {
    return {
      knownCount: 0,
      learningCount: 0,
      totalKeyWords: 0,
      masteryPercent: 0,
    };
  }

  const index = masteryIndex ?? buildWordMasteryIndex(vocab, knownWords);
  let knownCount = 0;
  let learningCount = 0;

  for (const term of uniqueTerms) {
    const status = index.get(`${term}::${targetLanguage}`) ?? "unseen";
    if (status === "known") {
      knownCount += 1;
    } else if (status === "learning") {
      learningCount += 1;
    }
  }

  return {
    knownCount,
    learningCount,
    totalKeyWords,
    masteryPercent: Math.round((knownCount / totalKeyWords) * 100),
  };
}

function isAsciiTerm(text: string): boolean {
  return /^[A-Za-z0-9'-]+(?:\s+[A-Za-z0-9'-]+)*$/.test(text);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function termAppearsInText(
  haystackLower: string,
  haystackRaw: string,
  candidate: string,
): boolean {
  const clean = candidate.trim();
  if (!clean) return false;
  if (isAsciiTerm(clean)) {
    if (clean.length < 2) return false;
    const regex = new RegExp(`\\b${escapeRegExp(clean)}\\b`, "i");
    return regex.test(haystackRaw);
  }
  return (
    haystackRaw.includes(clean) || haystackLower.includes(clean.toLowerCase())
  );
}

/**
 * Lightweight O(V * L) local recognition check for songs that do not yet have
 * an unlocked Song Lesson — memoized per track/vocab change, never run on playback ticks.
 */
export function countRecognizedWordsInLyrics(
  lyricsData: readonly LyricLine[] | null | undefined,
  targetLanguage: TargetLanguageCode,
  vocab: readonly VocabItem[],
  knownWords: readonly KnownWord[],
): { knownMatches: number; learningMatches: number } {
  if (!lyricsData || lyricsData.length === 0) {
    return { knownMatches: 0, learningMatches: 0 };
  }

  const haystackRaw = lyricsData.map((line) => line.o ?? "").join("\n");
  if (!haystackRaw.trim()) {
    return { knownMatches: 0, learningMatches: 0 };
  }
  const haystackLower = haystackRaw.toLowerCase();

  const seenNormalized = new Set<string>();
  let knownMatches = 0;
  let learningMatches = 0;

  for (const item of vocab) {
    if (item.targetLanguage !== targetLanguage || item.isPhrase) continue;
    if (seenNormalized.has(item.normalizedTerm)) continue;
    const matched =
      termAppearsInText(haystackLower, haystackRaw, item.surfaceForm) ||
      (item.term !== item.surfaceForm &&
        termAppearsInText(haystackLower, haystackRaw, item.term));
    if (!matched) continue;
    seenNormalized.add(item.normalizedTerm);
    if (isVocabItemKnown(item)) {
      knownMatches += 1;
    } else {
      learningMatches += 1;
    }
  }

  for (const kw of knownWords) {
    if (kw.targetLanguage !== targetLanguage) continue;
    if (seenNormalized.has(kw.normalizedTerm)) continue;
    if (termAppearsInText(haystackLower, haystackRaw, kw.term)) {
      seenNormalized.add(kw.normalizedTerm);
      knownMatches += 1;
    }
  }

  return { knownMatches, learningMatches };
}

/**
 * Shuffles a 4-option quiz question while remapping `correctIndex` cleanly
 * so retakes feel fresh and answers never bias toward option A.
 */
export function shuffleQuizOptions(
  question: SongQuizQuestion,
  rng: () => number = Math.random,
): SongQuizQuestion {
  const indexed = question.options.map((text, idx) => ({
    text,
    isCorrect: idx === question.correctIndex,
  }));

  for (let i = indexed.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = indexed[i]!;
    indexed[i] = indexed[j]!;
    indexed[j] = tmp;
  }

  const nextCorrect = indexed.findIndex((item) => item.isCorrect);
  return {
    ...question,
    options: [
      indexed[0]!.text,
      indexed[1]!.text,
      indexed[2]!.text,
      indexed[3]!.text,
    ],
    correctIndex: nextCorrect >= 0 ? nextCorrect : 0,
  };
}

export type PostSongNudgeCheckParams = {
  isSynced: boolean;
  fetchingLyrics: boolean;
  lyricsData: readonly LyricLine[] | null | undefined;
  playbackPositionMs: number;
  lyricsVisible: boolean;
  modalOpen: boolean;
  dismissedForSong: boolean;
  alreadyQuizzed: boolean;
};

/**
 * Pure guard predicate deciding whether to display the gentle dismissible
 * "Take Quiz" banner once a synced song crosses 80% of its lyric timeline.
 */
export function shouldShowPostSongQuizNudge(
  params: PostSongNudgeCheckParams,
): boolean {
  if (
    !params.isSynced ||
    params.fetchingLyrics ||
    !params.lyricsVisible ||
    params.modalOpen ||
    params.dismissedForSong ||
    params.alreadyQuizzed
  ) {
    return false;
  }

  const lines = params.lyricsData;
  if (!lines || lines.length < POST_SONG_NUDGE_MIN_LINES) {
    return false;
  }

  const lastLineTimeMs = lines[lines.length - 1]?.timeMs ?? 0;
  if (lastLineTimeMs < POST_SONG_NUDGE_MIN_END_MS) {
    return false;
  }

  return (
    params.playbackPositionMs >= lastLineTimeMs * POST_SONG_NUDGE_PROGRESS_RATIO
  );
}
