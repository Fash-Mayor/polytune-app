import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../utils/supabase";
import {
  sanitizeTargetLanguage,
  type TargetLanguageCode,
} from "../constants/languages";
import {
  createEmptyLearningStats,
  normalizeTerm,
} from "../utils/cloze";
import {
  normalizeSourceLanguageCode,
  sanitizeLearnerLevel,
} from "../utils/learnerLevel";
import type { SrsCardSnapshot } from "../utils/fsrs";
import type {
  KnownWord,
  LearnerLevel,
  LearningStats,
  SongLevelScore,
  SrsState,
  UserSongProgress,
  VocabItem,
} from "../types/learning";

export const FREE_VOCAB_LIMIT = 25;
export const REMOTE_SYNC_PAGE_SIZE = 1000;
export const MAX_REMOTE_SYNC_PAGES = 100;
export const LOCAL_PERSIST_DEBOUNCE_MS = 250;
export const FULL_SYNC_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const USER_VOCAB_SELECT_COLUMNS =
  "id,term,normalized_term,surface_form,reading,phonetic,ipa,part_of_speech,meaning,nuance,is_phrase,manually_known,target_language,source_language,song_title,song_artist,lyric_line,lyric_romanised,lyric_translation,srs_state,stability,difficulty,reps,lapses,due_at,last_reviewed_at,created_at,updated_at";
const USER_KNOWN_WORDS_SELECT_COLUMNS =
  "id,term,normalized_term,target_language,created_at";
const USER_SONG_PROGRESS_SELECT_COLUMNS =
  "id,song_key,track_title,artist_name,target_language,learner_level,source_language,difficulty_label,cefr_level,key_word_terms,best_quiz_score,quiz_total,quiz_attempts,level_scores,last_studied_at,created_at,updated_at";
const USER_LEARNING_STATS_SELECT_COLUMNS =
  "current_streak,longest_streak,last_study_date,total_reviews,today_reviews,today_date,learner_level,level_quiz_passes,level_passed_keys,updated_at";

export class VocabLimitError extends Error {
  limit: number;

  constructor(
    message = `Free accounts can save up to ${FREE_VOCAB_LIMIT} words. Unlock PolyTune Encore for unlimited vocabulary.`,
    limit = FREE_VOCAB_LIMIT,
  ) {
    super(message);
    this.name = "VocabLimitError";
    this.limit = limit;
  }
}

export type VocabSyncOp =
  | { op: "save_vocab"; item: VocabItem }
  | {
      op: "update_review";
      normalizedTerm: string;
      targetLanguage: TargetLanguageCode;
      schedule: SrsCardSnapshot;
      updatedAt: string;
    }
  | {
      op: "set_vocab_known";
      normalizedTerm: string;
      targetLanguage: TargetLanguageCode;
      manuallyKnown: boolean;
      updatedAt: string;
    }
  | {
      op: "delete_vocab";
      normalizedTerm: string;
      targetLanguage: TargetLanguageCode;
    }
  | { op: "add_known_word"; item: KnownWord }
  | {
      op: "remove_known_word";
      normalizedTerm: string;
      targetLanguage: TargetLanguageCode;
    }
  | { op: "upsert_song_progress"; progress: UserSongProgress }
  | { op: "upsert_stats"; stats: LearningStats };

function vocabCacheKey(userId: string): string {
  return `@polytune:vocab:${userId}`;
}

function knownWordsCacheKey(userId: string): string {
  return `@polytune:known_words:${userId}`;
}

function songProgressCacheKey(userId: string): string {
  return `@polytune:song_progress:${userId}`;
}

function statsCacheKey(userId: string): string {
  return `@polytune:learning_stats:${userId}`;
}

function queueCacheKey(userId: string): string {
  return `@polytune:vocab_sync_queue:${userId}`;
}

function syncMetaCacheKey(userId: string): string {
  return `@polytune:learning_sync_meta:${userId}`;
}

export type LocalSaveOptions = {
  immediate?: boolean;
  debounceMs?: number;
};

export type LearningSyncMetadata = {
  vocabUpdatedAt: string | null;
  knownWordsCreatedAt: string | null;
  songProgressUpdatedAt: string | null;
  statsUpdatedAt: string | null;
  lastFullSyncAt: number | null;
};

export type RemoteSyncMode = "full" | "delta";

export type FetchRemoteStateOptions = {
  mode?: RemoteSyncMode;
  existingState?: LocalLearningState;
  getCurrentState?: () => LocalLearningState;
  pageSize?: number;
};

export type RemoteSyncResult = LocalLearningState & {
  mode: RemoteSyncMode;
  changed: {
    vocab: boolean;
    knownWords: boolean;
    songProgress: boolean;
    stats: boolean;
  };
};

type PendingLocalWrite = {
  userId: string;
  timer: ReturnType<typeof setTimeout> | null;
  serialize: () => string;
  errorLabel: string;
};

const pendingLocalWrites = new Map<string, PendingLocalWrite>();
const localWriteChains = new Map<string, Promise<void>>();
const localWriteUsers = new Map<string, string>();
const queueWriteChains = new Map<string, Promise<void>>();
const inFlightQueueFlush = new Map<
  string,
  Promise<{ remaining: number; flushed: number }>
>();

function enqueueLocalWrite(
  storageKey: string,
  userId: string,
  serialize: () => string,
  errorLabel: string,
): Promise<void> {
  const prev = localWriteChains.get(storageKey) ?? Promise.resolve();
  localWriteUsers.set(storageKey, userId);
  const next = prev
    .then(async () => {
      try {
        const payload = serialize();
        await AsyncStorage.setItem(storageKey, payload);
      } catch (e) {
        console.warn(errorLabel, e);
      }
    })
    .finally(() => {
      if (localWriteChains.get(storageKey) === next) {
        localWriteChains.delete(storageKey);
        localWriteUsers.delete(storageKey);
      }
    });
  localWriteChains.set(storageKey, next);
  return next;
}

function persistLocalJson<T>(
  storageKey: string,
  userId: string,
  getValue: () => T,
  errorLabel: string,
  options?: LocalSaveOptions,
): Promise<void> {
  const existing = pendingLocalWrites.get(storageKey);
  if (existing?.timer) {
    clearTimeout(existing.timer);
  }

  if (options?.immediate) {
    pendingLocalWrites.delete(storageKey);
    return enqueueLocalWrite(
      storageKey,
      userId,
      () => JSON.stringify(getValue()),
      errorLabel,
    );
  }

  const debounceMs = Math.max(
    0,
    options?.debounceMs ?? LOCAL_PERSIST_DEBOUNCE_MS,
  );
  const serialize = () => JSON.stringify(getValue());
  const timer = setTimeout(() => {
    pendingLocalWrites.delete(storageKey);
    void enqueueLocalWrite(storageKey, userId, serialize, errorLabel);
  }, debounceMs);

  pendingLocalWrites.set(storageKey, {
    userId,
    timer,
    serialize,
    errorLabel,
  });
  return Promise.resolve();
}

function withQueueLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const prev = queueWriteChains.get(userId) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  queueWriteChains.set(userId, tail);
  void tail.finally(() => {
    if (queueWriteChains.get(userId) === tail) {
      queueWriteChains.delete(userId);
    }
  });
  return run;
}

export function parseIsoTimestampParts(
  value: string | null | undefined,
): { epochMs: number; subMsMicros: number } | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const epochMs = Date.parse(trimmed);
  if (!Number.isFinite(epochMs)) return null;
  const fracMatch = trimmed.match(/\.(\d+)/);
  const frac = fracMatch ? fracMatch[1]!.padEnd(6, "0") : "000000";
  const subMsMicros = Number(frac.slice(3, 6)) || 0;
  return { epochMs, subMsMicros };
}

export function pickLaterIsoTimestamp(
  a: string | null | undefined,
  b: string | null | undefined,
): string | null {
  const pa = parseIsoTimestampParts(a);
  const pb = parseIsoTimestampParts(b);
  if (!pa && !pb) return null;
  if (!pa) return b!.trim();
  if (!pb) return a!.trim();
  if (pa.epochMs !== pb.epochMs) {
    return pa.epochMs > pb.epochMs ? a!.trim() : b!.trim();
  }
  return pa.subMsMicros >= pb.subMsMicros ? a!.trim() : b!.trim();
}

function computeMaxIsoTimestamp(
  values: Array<string | null | undefined>,
  initial: string | null = null,
): string | null {
  let max = initial;
  for (const val of values) {
    max = pickLaterIsoTimestamp(max, val);
  }
  return max;
}

function compareIsoDesc(a: string, b: string): number {
  const pa = parseIsoTimestampParts(a);
  const pb = parseIsoTimestampParts(b);
  if (pa && pb) {
    if (pa.epochMs !== pb.epochMs) return pb.epochMs - pa.epochMs;
    if (pa.subMsMicros !== pb.subMsMicros) return pb.subMsMicros - pa.subMsMicros;
    return 0;
  }
  if (pb) return 1;
  if (pa) return -1;
  return b.localeCompare(a);
}

export function mergeVocabItems(
  existing: VocabItem[],
  incoming: VocabItem[],
): VocabItem[] {
  const byKey = new Map<string, VocabItem>();
  for (const item of existing) {
    byKey.set(`${item.normalizedTerm}::${item.targetLanguage}`, item);
  }
  for (const item of incoming) {
    byKey.set(`${item.normalizedTerm}::${item.targetLanguage}`, item);
  }
  return Array.from(byKey.values()).sort((a, b) => {
    const cmp = compareIsoDesc(a.createdAt, b.createdAt);
    return cmp !== 0 ? cmp : b.id.localeCompare(a.id);
  });
}

export function mergeKnownWords(
  existing: KnownWord[],
  incoming: KnownWord[],
): KnownWord[] {
  const byKey = new Map<string, KnownWord>();
  for (const item of existing) {
    byKey.set(`${item.normalizedTerm}::${item.targetLanguage}`, item);
  }
  for (const item of incoming) {
    byKey.set(`${item.normalizedTerm}::${item.targetLanguage}`, item);
  }
  return Array.from(byKey.values()).sort((a, b) => {
    const cmp = compareIsoDesc(a.createdAt, b.createdAt);
    return cmp !== 0 ? cmp : b.id.localeCompare(a.id);
  });
}

export function mergeSongProgress(
  existing: UserSongProgress[],
  incoming: UserSongProgress[],
): UserSongProgress[] {
  const byKey = new Map<string, UserSongProgress>();
  for (const item of existing) {
    byKey.set(item.songKey, item);
  }
  for (const item of incoming) {
    byKey.set(item.songKey, item);
  }
  return Array.from(byKey.values()).sort((a, b) => {
    const cmp = compareIsoDesc(a.lastStudiedAt, b.lastStudiedAt);
    return cmp !== 0 ? cmp : b.id.localeCompare(a.id);
  });
}

async function fetchAllPages<T>(
  fetchPage: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: unknown }>,
  pageSize = REMOTE_SYNC_PAGE_SIZE,
): Promise<{ data: T[]; error: unknown | null }> {
  const all: T[] = [];
  const safePageSize = Math.max(1, Math.floor(pageSize));
  for (let page = 0; page < MAX_REMOTE_SYNC_PAGES; page++) {
    const from = page * safePageSize;
    const to = from + safePageSize - 1;
    const { data, error } = await fetchPage(from, to);
    if (error) {
      return { data: [], error };
    }
    const batch = data ?? [];
    all.push(...batch);
    if (batch.length < safePageSize) {
      return { data: all, error: null };
    }
  }
  console.warn(
    `[VOCAB] Reached max remote sync page cap (${MAX_REMOTE_SYNC_PAGES} pages of ${safePageSize} rows).`,
  );
  return { data: all, error: null };
}

function syncMetaEqual(
  a: LearningSyncMetadata | null,
  b: LearningSyncMetadata,
): boolean {
  if (!a) return false;
  return (
    a.vocabUpdatedAt === b.vocabUpdatedAt &&
    a.knownWordsCreatedAt === b.knownWordsCreatedAt &&
    a.songProgressUpdatedAt === b.songProgressUpdatedAt &&
    a.statsUpdatedAt === b.statsUpdatedAt &&
    a.lastFullSyncAt === b.lastFullSyncAt
  );
}

function sanitizeSrsState(value: unknown): SrsState {
  if (
    value === "new" ||
    value === "learning" ||
    value === "review" ||
    value === "relearning"
  ) {
    return value;
  }
  return "new";
}

function sanitizeLocalVocabItem(raw: Record<string, any>): VocabItem {
  const term = String(raw.term ?? "");
  return {
    id: String(raw.id ?? ""),
    term,
    normalizedTerm: String(raw.normalizedTerm ?? normalizeTerm(term)),
    surfaceForm: String(raw.surfaceForm ?? term),
    reading: String(raw.reading ?? ""),
    phonetic: String(raw.phonetic ?? ""),
    ipa: String(raw.ipa ?? ""),
    partOfSpeech: String(raw.partOfSpeech ?? ""),
    meaning: String(raw.meaning ?? ""),
    nuance: String(raw.nuance ?? ""),
    isPhrase: Boolean(raw.isPhrase),
    manuallyKnown: Boolean(raw.manuallyKnown),
    targetLanguage: sanitizeTargetLanguage(raw.targetLanguage),
    sourceLanguage: normalizeSourceLanguageCode(raw.sourceLanguage),
    songTitle: String(raw.songTitle ?? ""),
    songArtist: String(raw.songArtist ?? ""),
    lyricLine: String(raw.lyricLine ?? ""),
    lyricRomanised: String(raw.lyricRomanised ?? ""),
    lyricTranslation: String(raw.lyricTranslation ?? ""),
    srsState: sanitizeSrsState(raw.srsState),
    stability: Number(raw.stability ?? 0) || 0,
    difficulty: Number(raw.difficulty ?? 5) || 5,
    reps: Number(raw.reps ?? 0) || 0,
    lapses: Number(raw.lapses ?? 0) || 0,
    dueAt: String(raw.dueAt ?? new Date().toISOString()),
    lastReviewedAt: raw.lastReviewedAt ? String(raw.lastReviewedAt) : null,
    createdAt: String(raw.createdAt ?? new Date().toISOString()),
    updatedAt: String(raw.updatedAt ?? new Date().toISOString()),
  };
}

function rowToVocabItem(row: Record<string, any>): VocabItem {
  return {
    id: String(row.id),
    term: String(row.term ?? ""),
    normalizedTerm: String(
      row.normalized_term ?? normalizeTerm(String(row.term ?? "")),
    ),
    surfaceForm: String(row.surface_form ?? row.term ?? ""),
    reading: String(row.reading ?? ""),
    phonetic: String(row.phonetic ?? ""),
    ipa: String(row.ipa ?? ""),
    partOfSpeech: String(row.part_of_speech ?? ""),
    meaning: String(row.meaning ?? ""),
    nuance: String(row.nuance ?? ""),
    isPhrase: Boolean(row.is_phrase),
    manuallyKnown: Boolean(row.manually_known),
    targetLanguage: sanitizeTargetLanguage(row.target_language),
    sourceLanguage: normalizeSourceLanguageCode(row.source_language),
    songTitle: String(row.song_title ?? ""),
    songArtist: String(row.song_artist ?? ""),
    lyricLine: String(row.lyric_line ?? ""),
    lyricRomanised: String(row.lyric_romanised ?? ""),
    lyricTranslation: String(row.lyric_translation ?? ""),
    srsState: sanitizeSrsState(row.srs_state),
    stability: Number(row.stability ?? 0) || 0,
    difficulty: Number(row.difficulty ?? 5) || 5,
    reps: Number(row.reps ?? 0) || 0,
    lapses: Number(row.lapses ?? 0) || 0,
    dueAt: String(row.due_at ?? new Date().toISOString()),
    lastReviewedAt: row.last_reviewed_at ? String(row.last_reviewed_at) : null,
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

function vocabItemToDbRow(userId: string, item: VocabItem) {
  return {
    user_id: userId,
    term: item.term,
    normalized_term: item.normalizedTerm,
    surface_form: item.surfaceForm,
    reading: item.reading,
    phonetic: item.phonetic,
    ipa: item.ipa,
    part_of_speech: item.partOfSpeech,
    meaning: item.meaning,
    nuance: item.nuance,
    is_phrase: item.isPhrase,
    manually_known: item.manuallyKnown,
    target_language: item.targetLanguage,
    source_language: item.sourceLanguage,
    song_title: item.songTitle,
    song_artist: item.songArtist,
    lyric_line: item.lyricLine,
    lyric_romanised: item.lyricRomanised,
    lyric_translation: item.lyricTranslation,
    srs_state: item.srsState,
    stability: item.stability,
    difficulty: item.difficulty,
    reps: item.reps,
    lapses: item.lapses,
    due_at: item.dueAt,
    last_reviewed_at: item.lastReviewedAt,
    updated_at: item.updatedAt,
  };
}

function rowToKnownWord(row: Record<string, any>): KnownWord {
  const term = String(row.term ?? "");
  return {
    id: String(row.id),
    term,
    normalizedTerm: String(row.normalized_term ?? normalizeTerm(term)),
    targetLanguage: sanitizeTargetLanguage(row.target_language),
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

function sanitizeLevelScores(
  raw: unknown,
): Partial<Record<LearnerLevel, SongLevelScore>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Partial<Record<LearnerLevel, SongLevelScore>> = {};
  for (const level of ["beginner", "intermediate", "advanced"] as const) {
    const entry = (raw as Record<string, any>)[level];
    if (!entry || typeof entry !== "object") continue;
    result[level] = {
      bestScore: Number(entry.bestScore ?? 0) || 0,
      quizTotal: Number(entry.quizTotal ?? 0) || 0,
      attempts: Number(entry.attempts ?? 0) || 0,
    };
  }
  return result;
}

function sanitizeLocalSongProgress(raw: Record<string, any>): UserSongProgress {
  return {
    id: String(raw.id ?? ""),
    songKey: String(raw.songKey ?? ""),
    trackTitle: String(raw.trackTitle ?? ""),
    artistName: String(raw.artistName ?? ""),
    targetLanguage: sanitizeTargetLanguage(raw.targetLanguage),
    learnerLevel: sanitizeLearnerLevel(raw.learnerLevel),
    sourceLanguage: normalizeSourceLanguageCode(raw.sourceLanguage),
    difficultyLabel: String(raw.difficultyLabel ?? ""),
    cefrLevel: String(raw.cefrLevel ?? ""),
    keyWordTerms: Array.isArray(raw.keyWordTerms)
      ? raw.keyWordTerms.map((t: unknown) => String(t ?? "")).filter(Boolean)
      : [],
    bestQuizScore: Number(raw.bestQuizScore ?? 0) || 0,
    quizTotal: Number(raw.quizTotal ?? 0) || 0,
    quizAttempts: Number(raw.quizAttempts ?? 0) || 0,
    levelScores: sanitizeLevelScores(raw.levelScores),
    lastStudiedAt: String(raw.lastStudiedAt ?? new Date().toISOString()),
    createdAt: String(raw.createdAt ?? new Date().toISOString()),
    updatedAt: String(raw.updatedAt ?? new Date().toISOString()),
  };
}

function rowToSongProgress(row: Record<string, any>): UserSongProgress {
  return {
    id: String(row.id),
    songKey: String(row.song_key ?? ""),
    trackTitle: String(row.track_title ?? ""),
    artistName: String(row.artist_name ?? ""),
    targetLanguage: sanitizeTargetLanguage(row.target_language),
    learnerLevel: sanitizeLearnerLevel(row.learner_level),
    sourceLanguage: normalizeSourceLanguageCode(row.source_language),
    difficultyLabel: String(row.difficulty_label ?? ""),
    cefrLevel: String(row.cefr_level ?? ""),
    keyWordTerms: Array.isArray(row.key_word_terms)
      ? row.key_word_terms.map((t: unknown) => String(t ?? "")).filter(Boolean)
      : [],
    bestQuizScore: Number(row.best_quiz_score ?? 0) || 0,
    quizTotal: Number(row.quiz_total ?? 0) || 0,
    quizAttempts: Number(row.quiz_attempts ?? 0) || 0,
    levelScores: sanitizeLevelScores(row.level_scores),
    lastStudiedAt: String(row.last_studied_at ?? new Date().toISOString()),
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

function songProgressToDbRow(userId: string, progress: UserSongProgress) {
  return {
    user_id: userId,
    song_key: progress.songKey,
    track_title: progress.trackTitle,
    artist_name: progress.artistName,
    target_language: progress.targetLanguage,
    learner_level: progress.learnerLevel,
    source_language: progress.sourceLanguage,
    difficulty_label: progress.difficultyLabel,
    cefr_level: progress.cefrLevel,
    key_word_terms: progress.keyWordTerms,
    best_quiz_score: progress.bestQuizScore,
    quiz_total: progress.quizTotal,
    quiz_attempts: progress.quizAttempts,
    level_scores: progress.levelScores,
    last_studied_at: progress.lastStudiedAt,
    updated_at: progress.updatedAt,
  };
}

function sanitizeLearningStats(raw: Record<string, any>): LearningStats {
  const base = createEmptyLearningStats();
  return {
    currentStreak: Number(raw.currentStreak ?? base.currentStreak) || 0,
    longestStreak: Number(raw.longestStreak ?? base.longestStreak) || 0,
    lastStudyDate: raw.lastStudyDate ? String(raw.lastStudyDate) : null,
    totalReviews: Number(raw.totalReviews ?? base.totalReviews) || 0,
    todayReviews: Number(raw.todayReviews ?? base.todayReviews) || 0,
    todayDate: raw.todayDate ? String(raw.todayDate) : null,
    learnerLevel: sanitizeLearnerLevel(raw.learnerLevel),
    levelQuizPasses: Math.max(0, Number(raw.levelQuizPasses ?? 0) || 0),
    levelPassedKeys: Array.isArray(raw.levelPassedKeys)
      ? raw.levelPassedKeys.map((k: unknown) => String(k ?? "")).filter(Boolean)
      : [],
    updatedAt: String(raw.updatedAt ?? base.updatedAt),
  };
}

function rowToLearningStats(row: Record<string, any>): LearningStats {
  return {
    currentStreak: Number(row.current_streak ?? 0) || 0,
    longestStreak: Number(row.longest_streak ?? 0) || 0,
    lastStudyDate: row.last_study_date ? String(row.last_study_date) : null,
    totalReviews: Number(row.total_reviews ?? 0) || 0,
    todayReviews: Number(row.today_reviews ?? 0) || 0,
    todayDate: row.today_date ? String(row.today_date) : null,
    learnerLevel: sanitizeLearnerLevel(row.learner_level),
    levelQuizPasses: Math.max(0, Number(row.level_quiz_passes ?? 0) || 0),
    levelPassedKeys: Array.isArray(row.level_passed_keys)
      ? row.level_passed_keys.map((k: unknown) => String(k ?? "")).filter(Boolean)
      : [],
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

export function isVocabLimitDbError(error: unknown): boolean {
  const msg =
    typeof error === "object" && error !== null && "message" in error
      ? String((error as { message?: unknown }).message ?? "")
      : String(error ?? "");
  return msg.includes("VOCAB_LIMIT_REACHED");
}

function extractVocabLimitMessage(error: unknown): string {
  const msg =
    typeof error === "object" && error !== null && "message" in error
      ? String((error as { message?: unknown }).message ?? "")
      : "";
  const idx = msg.indexOf("VOCAB_LIMIT_REACHED:");
  if (idx !== -1) {
    return msg
      .slice(idx + "VOCAB_LIMIT_REACHED:".length)
      .trim()
      .replace(/Upgrade to Pro/gi, "Unlock PolyTune Encore")
      .replace(/PolyTune Pro/gi, "PolyTune Encore");
  }
  return `Free accounts can save up to ${FREE_VOCAB_LIMIT} words. Unlock PolyTune Encore for unlimited vocabulary.`;
}

function isLikelyNetworkError(error: unknown): boolean {
  const msg =
    typeof error === "object" && error !== null && "message" in error
      ? String((error as { message?: unknown }).message ?? "")
      : String(error ?? "");
  return /network|fetch failed|failed to fetch|timeout|ECONN|offline/i.test(msg);
}

export type LocalLearningState = {
  vocab: VocabItem[];
  knownWords: KnownWord[];
  songProgress: UserSongProgress[];
  stats: LearningStats;
};

export const VocabularyService = {
  async flushLocalWrites(userId?: string): Promise<void> {
    const toFlush: Array<[string, PendingLocalWrite]> = [];
    for (const [key, entry] of pendingLocalWrites.entries()) {
      if (!userId || entry.userId === userId) {
        toFlush.push([key, entry]);
      }
    }
    for (const [key, entry] of toFlush) {
      if (entry.timer) {
        clearTimeout(entry.timer);
      }
      pendingLocalWrites.delete(key);
      void enqueueLocalWrite(key, entry.userId, entry.serialize, entry.errorLabel);
    }

    const inFlight: Promise<void>[] = [];
    for (const [key, promise] of localWriteChains.entries()) {
      if (!userId || localWriteUsers.get(key) === userId) {
        inFlight.push(promise);
      }
    }
    if (inFlight.length > 0) {
      await Promise.all(inFlight);
    }
  },

  async loadSyncMetadata(userId: string): Promise<LearningSyncMetadata | null> {
    try {
      const pending = localWriteChains.get(syncMetaCacheKey(userId));
      if (pending) {
        await pending;
      }
      const raw = await AsyncStorage.getItem(syncMetaCacheKey(userId));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<LearningSyncMetadata> | null;
      if (!parsed || typeof parsed !== "object") return null;
      return {
        vocabUpdatedAt:
          typeof parsed.vocabUpdatedAt === "string" ? parsed.vocabUpdatedAt : null,
        knownWordsCreatedAt:
          typeof parsed.knownWordsCreatedAt === "string"
            ? parsed.knownWordsCreatedAt
            : null,
        songProgressUpdatedAt:
          typeof parsed.songProgressUpdatedAt === "string"
            ? parsed.songProgressUpdatedAt
            : null,
        statsUpdatedAt:
          typeof parsed.statsUpdatedAt === "string" ? parsed.statsUpdatedAt : null,
        lastFullSyncAt:
          typeof parsed.lastFullSyncAt === "number" &&
          Number.isFinite(parsed.lastFullSyncAt)
            ? parsed.lastFullSyncAt
            : null,
      };
    } catch (e) {
      console.warn("[VOCAB] Failed to read sync metadata:", e);
      return null;
    }
  },

  async saveSyncMetadata(
    userId: string,
    meta: LearningSyncMetadata,
  ): Promise<void> {
    await enqueueLocalWrite(
      syncMetaCacheKey(userId),
      userId,
      () => JSON.stringify(meta),
      "[VOCAB] Failed to persist sync metadata:",
    );
  },

  async loadLocalState(userId: string): Promise<LocalLearningState> {
    await this.flushLocalWrites(userId);
    try {
      const [rawVocab, rawKnown, rawProgress, rawStats] = await Promise.all([
        AsyncStorage.getItem(vocabCacheKey(userId)),
        AsyncStorage.getItem(knownWordsCacheKey(userId)),
        AsyncStorage.getItem(songProgressCacheKey(userId)),
        AsyncStorage.getItem(statsCacheKey(userId)),
      ]);

      const parsedVocab = rawVocab ? JSON.parse(rawVocab) : [];
      const parsedKnown = rawKnown ? JSON.parse(rawKnown) : [];
      const parsedProgress = rawProgress ? JSON.parse(rawProgress) : [];
      const parsedStats = rawStats ? JSON.parse(rawStats) : null;

      return {
        vocab: Array.isArray(parsedVocab)
          ? parsedVocab.map((item) => sanitizeLocalVocabItem(item))
          : [],
        knownWords: Array.isArray(parsedKnown)
          ? (parsedKnown as KnownWord[])
          : [],
        songProgress: Array.isArray(parsedProgress)
          ? parsedProgress.map((item) => sanitizeLocalSongProgress(item))
          : [],
        stats:
          parsedStats && typeof parsedStats === "object"
            ? sanitizeLearningStats(parsedStats)
            : createEmptyLearningStats(),
      };
    } catch (e) {
      console.warn("[VOCAB] Failed to read local cache:", e);
      return {
        vocab: [],
        knownWords: [],
        songProgress: [],
        stats: createEmptyLearningStats(),
      };
    }
  },

  saveLocalVocab(
    userId: string,
    vocab: VocabItem[],
    options?: LocalSaveOptions,
  ): Promise<void> {
    return persistLocalJson(
      vocabCacheKey(userId),
      userId,
      () => vocab,
      "[VOCAB] Failed to persist local vocab cache:",
      options,
    );
  },

  saveLocalKnownWords(
    userId: string,
    knownWords: KnownWord[],
    options?: LocalSaveOptions,
  ): Promise<void> {
    return persistLocalJson(
      knownWordsCacheKey(userId),
      userId,
      () => knownWords,
      "[VOCAB] Failed to persist local known words cache:",
      options,
    );
  },

  saveLocalSongProgress(
    userId: string,
    songProgress: UserSongProgress[],
    options?: LocalSaveOptions,
  ): Promise<void> {
    return persistLocalJson(
      songProgressCacheKey(userId),
      userId,
      () => songProgress,
      "[VOCAB] Failed to persist local song progress cache:",
      options,
    );
  },

  saveLocalStats(
    userId: string,
    stats: LearningStats,
    options?: LocalSaveOptions,
  ): Promise<void> {
    return persistLocalJson(
      statsCacheKey(userId),
      userId,
      () => stats,
      "[VOCAB] Failed to persist local stats cache:",
      options,
    );
  },

  async enqueueSyncOp(userId: string, op: VocabSyncOp): Promise<void> {
    await withQueueLock(userId, async () => {
      try {
        const raw = await AsyncStorage.getItem(queueCacheKey(userId));
        const queue: VocabSyncOp[] = raw ? JSON.parse(raw) : [];
        queue.push(op);
        await AsyncStorage.setItem(queueCacheKey(userId), JSON.stringify(queue));
      } catch (e) {
        console.warn("[VOCAB] Failed to enqueue offline sync op:", e);
      }
    });
  },

  async executeSyncOp(
    userId: string,
    op: VocabSyncOp,
  ): Promise<VocabItem | null> {
    if (op.op === "save_vocab") {
      const { data, error } = await supabase
        .from("user_vocabulary")
        .upsert([vocabItemToDbRow(userId, op.item)], {
          onConflict: "user_id,normalized_term,target_language",
        })
        .select(USER_VOCAB_SELECT_COLUMNS)
        .single();
      if (error) {
        if (isVocabLimitDbError(error)) {
          throw new VocabLimitError(extractVocabLimitMessage(error));
        }
        throw error;
      }
      return data ? rowToVocabItem(data) : null;
    }

    if (op.op === "update_review") {
      const { error } = await supabase
        .from("user_vocabulary")
        .update({
          srs_state: op.schedule.srsState,
          stability: op.schedule.stability,
          difficulty: op.schedule.difficulty,
          reps: op.schedule.reps,
          lapses: op.schedule.lapses,
          due_at: op.schedule.dueAt,
          last_reviewed_at: op.schedule.lastReviewedAt,
          updated_at: op.updatedAt,
        })
        .eq("user_id", userId)
        .eq("normalized_term", op.normalizedTerm)
        .eq("target_language", op.targetLanguage);
      if (error) throw error;
      return null;
    }

    if (op.op === "set_vocab_known") {
      const { error } = await supabase
        .from("user_vocabulary")
        .update({
          manually_known: op.manuallyKnown,
          updated_at: op.updatedAt,
        })
        .eq("user_id", userId)
        .eq("normalized_term", op.normalizedTerm)
        .eq("target_language", op.targetLanguage);
      if (error) throw error;
      return null;
    }

    if (op.op === "delete_vocab") {
      const { error } = await supabase
        .from("user_vocabulary")
        .delete()
        .eq("user_id", userId)
        .eq("normalized_term", op.normalizedTerm)
        .eq("target_language", op.targetLanguage);
      if (error) throw error;
      return null;
    }

    if (op.op === "add_known_word") {
      const { error } = await supabase.from("user_known_words").upsert(
        [
          {
            user_id: userId,
            term: op.item.term,
            normalized_term: op.item.normalizedTerm,
            target_language: op.item.targetLanguage,
          },
        ],
        { onConflict: "user_id,normalized_term,target_language" },
      );
      if (error) throw error;
      return null;
    }

    if (op.op === "remove_known_word") {
      const { error } = await supabase
        .from("user_known_words")
        .delete()
        .eq("user_id", userId)
        .eq("normalized_term", op.normalizedTerm)
        .eq("target_language", op.targetLanguage);
      if (error) throw error;
      return null;
    }

    if (op.op === "upsert_song_progress") {
      const { error } = await supabase
        .from("user_song_progress")
        .upsert([songProgressToDbRow(userId, op.progress)], {
          onConflict: "user_id,song_key",
        });
      if (error) throw error;
      return null;
    }

    if (op.op === "upsert_stats") {
      const { error } = await supabase.from("user_learning_stats").upsert(
        [
          {
            user_id: userId,
            current_streak: op.stats.currentStreak,
            longest_streak: op.stats.longestStreak,
            last_study_date: op.stats.lastStudyDate,
            total_reviews: op.stats.totalReviews,
            today_reviews: op.stats.todayReviews,
            today_date: op.stats.todayDate,
            learner_level: op.stats.learnerLevel,
            level_quiz_passes: op.stats.levelQuizPasses,
            level_passed_keys: op.stats.levelPassedKeys,
            updated_at: op.stats.updatedAt,
          },
        ],
        { onConflict: "user_id" },
      );
      if (error) throw error;
      return null;
    }

    return null;
  },

  flushSyncQueue(
    userId: string,
  ): Promise<{ remaining: number; flushed: number }> {
    const existing = inFlightQueueFlush.get(userId);
    if (existing) {
      return existing;
    }

    const run = (async () => {
      const queue = await withQueueLock(userId, async () => {
        try {
          const raw = await AsyncStorage.getItem(queueCacheKey(userId));
          const parsed = raw ? JSON.parse(raw) : [];
          return Array.isArray(parsed) ? (parsed as VocabSyncOp[]) : [];
        } catch {
          return [] as VocabSyncOp[];
        }
      });

      if (queue.length === 0) {
        return { remaining: 0, flushed: 0 };
      }

      const remainingFromBatch: VocabSyncOp[] = [];
      let flushed = 0;
      for (let i = 0; i < queue.length; i++) {
        const op = queue[i]!;
        try {
          await this.executeSyncOp(userId, op);
          flushed += 1;
        } catch (err) {
          if (err instanceof VocabLimitError) {
            continue;
          }
          if (isLikelyNetworkError(err)) {
            remainingFromBatch.push(...queue.slice(i));
            break;
          }
          console.warn("[VOCAB] Dropping failed sync op:", err);
        }
      }

      const finalRemaining = await withQueueLock(userId, async () => {
        try {
          const latestRaw = await AsyncStorage.getItem(queueCacheKey(userId));
          const latestParsed = latestRaw ? JSON.parse(latestRaw) : [];
          const latestQueue = Array.isArray(latestParsed)
            ? (latestParsed as VocabSyncOp[])
            : [];
          const appendedDuringFlush = latestQueue.slice(queue.length);
          const nextQueue = [...remainingFromBatch, ...appendedDuringFlush];

          if (nextQueue.length === 0) {
            await AsyncStorage.removeItem(queueCacheKey(userId));
          } else {
            await AsyncStorage.setItem(
              queueCacheKey(userId),
              JSON.stringify(nextQueue),
            );
          }
          return nextQueue.length;
        } catch (e) {
          console.warn("[VOCAB] Failed to update sync queue:", e);
          return remainingFromBatch.length;
        }
      });

      return { remaining: finalRemaining, flushed };
    })();

    inFlightQueueFlush.set(userId, run);
    return run.finally(() => {
      if (inFlightQueueFlush.get(userId) === run) {
        inFlightQueueFlush.delete(userId);
      }
    });
  },

  async fetchRemoteState(
    userId: string,
    options?: FetchRemoteStateOptions,
  ): Promise<RemoteSyncResult> {
    const requestedMode: RemoteSyncMode = options?.mode ?? "full";
    const pageSize = options?.pageSize ?? REMOTE_SYNC_PAGE_SIZE;
    const prevMeta = await this.loadSyncMetadata(userId);

    const canDelta =
      requestedMode === "delta" &&
      prevMeta?.lastFullSyncAt != null &&
      Date.now() - prevMeta.lastFullSyncAt < FULL_SYNC_MAX_AGE_MS;
    const effectiveMode: RemoteSyncMode = canDelta ? "delta" : "full";

    const [vocabRes, knownRes, progressRes, statsRes] = await Promise.all([
      fetchAllPages<Record<string, any>>((from, to) => {
        const baseQuery = supabase
          .from("user_vocabulary")
          .select(USER_VOCAB_SELECT_COLUMNS)
          .eq("user_id", userId);
        if (effectiveMode === "delta" && prevMeta?.vocabUpdatedAt) {
          return baseQuery
            .gt("updated_at", prevMeta.vocabUpdatedAt)
            .order("updated_at", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to);
        }
        return baseQuery
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to);
      }, pageSize),
      fetchAllPages<Record<string, any>>((from, to) => {
        const baseQuery = supabase
          .from("user_known_words")
          .select(USER_KNOWN_WORDS_SELECT_COLUMNS)
          .eq("user_id", userId);
        if (effectiveMode === "delta" && prevMeta?.knownWordsCreatedAt) {
          return baseQuery
            .gt("created_at", prevMeta.knownWordsCreatedAt)
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to);
        }
        return baseQuery
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to);
      }, pageSize),
      fetchAllPages<Record<string, any>>((from, to) => {
        const baseQuery = supabase
          .from("user_song_progress")
          .select(USER_SONG_PROGRESS_SELECT_COLUMNS)
          .eq("user_id", userId);
        if (effectiveMode === "delta" && prevMeta?.songProgressUpdatedAt) {
          return baseQuery
            .gt("updated_at", prevMeta.songProgressUpdatedAt)
            .order("updated_at", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to);
        }
        return baseQuery
          .order("last_studied_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to);
      }, pageSize),
      (() => {
        const baseQuery = supabase
          .from("user_learning_stats")
          .select(USER_LEARNING_STATS_SELECT_COLUMNS)
          .eq("user_id", userId);
        if (effectiveMode === "delta" && prevMeta?.statsUpdatedAt) {
          return baseQuery
            .gt("updated_at", prevMeta.statsUpdatedAt)
            .maybeSingle();
        }
        return baseQuery.maybeSingle();
      })(),
    ]);

    if (vocabRes.error) throw vocabRes.error;
    if (statsRes.error) throw statsRes.error;

    const needsBaseState =
      effectiveMode === "delta" ||
      Boolean(knownRes.error) ||
      Boolean(progressRes.error);

    const baseState: LocalLearningState = needsBaseState
      ? (options?.getCurrentState?.() ??
        options?.existingState ??
        (await this.loadLocalState(userId)))
      : {
          vocab: [],
          knownWords: [],
          songProgress: [],
          stats: createEmptyLearningStats(),
        };

    const fetchedVocab = vocabRes.data.map((row) => rowToVocabItem(row));
    const fetchedKnown = knownRes.error
      ? []
      : knownRes.data.map((row) => rowToKnownWord(row));
    const fetchedProgress = progressRes.error
      ? []
      : progressRes.data.map((row) => rowToSongProgress(row));
    const fetchedStats = statsRes.data
      ? rowToLearningStats(statsRes.data as Record<string, any>)
      : null;

    let vocab: VocabItem[];
    let knownWords: KnownWord[];
    let songProgress: UserSongProgress[];
    let stats: LearningStats;

    const changed = {
      vocab: false,
      knownWords: false,
      songProgress: false,
      stats: false,
    };

    if (effectiveMode === "full") {
      vocab = fetchedVocab;
      changed.vocab = true;

      if (knownRes.error) {
        knownWords = baseState.knownWords;
      } else {
        knownWords = fetchedKnown;
        changed.knownWords = true;
      }

      if (progressRes.error) {
        songProgress = baseState.songProgress;
      } else {
        songProgress = fetchedProgress;
        changed.songProgress = true;
      }

      stats = fetchedStats ?? createEmptyLearningStats();
      changed.stats = true;
    } else {
      if (fetchedVocab.length > 0) {
        vocab = mergeVocabItems(baseState.vocab, fetchedVocab);
        changed.vocab = true;
      } else {
        vocab = baseState.vocab;
      }

      if (!knownRes.error && fetchedKnown.length > 0) {
        knownWords = mergeKnownWords(baseState.knownWords, fetchedKnown);
        changed.knownWords = true;
      } else {
        knownWords = baseState.knownWords;
      }

      if (!progressRes.error && fetchedProgress.length > 0) {
        songProgress = mergeSongProgress(baseState.songProgress, fetchedProgress);
        changed.songProgress = true;
      } else {
        songProgress = baseState.songProgress;
      }

      if (fetchedStats) {
        stats = fetchedStats;
        changed.stats = true;
      } else {
        stats = baseState.stats;
      }
    }

    const nextMeta: LearningSyncMetadata = {
      vocabUpdatedAt: computeMaxIsoTimestamp(
        fetchedVocab.map((v) => v.updatedAt),
        effectiveMode === "delta" ? (prevMeta?.vocabUpdatedAt ?? null) : null,
      ),
      knownWordsCreatedAt: knownRes.error
        ? (prevMeta?.knownWordsCreatedAt ?? null)
        : computeMaxIsoTimestamp(
            fetchedKnown.map((k) => k.createdAt),
            effectiveMode === "delta"
              ? (prevMeta?.knownWordsCreatedAt ?? null)
              : null,
          ),
      songProgressUpdatedAt: progressRes.error
        ? (prevMeta?.songProgressUpdatedAt ?? null)
        : computeMaxIsoTimestamp(
            fetchedProgress.map((p) => p.updatedAt),
            effectiveMode === "delta"
              ? (prevMeta?.songProgressUpdatedAt ?? null)
              : null,
          ),
      statsUpdatedAt: statsRes.data
        ? pickLaterIsoTimestamp(
            effectiveMode === "delta"
              ? (prevMeta?.statsUpdatedAt ?? null)
              : null,
            String((statsRes.data as Record<string, any>).updated_at ?? ""),
          )
        : effectiveMode === "delta"
          ? (prevMeta?.statsUpdatedAt ?? null)
          : null,
      lastFullSyncAt:
        effectiveMode === "full" && !knownRes.error && !progressRes.error
          ? Date.now()
          : (prevMeta?.lastFullSyncAt ?? null),
    };

    const persistPromises: Promise<void>[] = [];
    if (changed.vocab) {
      persistPromises.push(
        this.saveLocalVocab(userId, vocab, { immediate: true }),
      );
    }
    if (changed.knownWords) {
      persistPromises.push(
        this.saveLocalKnownWords(userId, knownWords, { immediate: true }),
      );
    }
    if (changed.songProgress) {
      persistPromises.push(
        this.saveLocalSongProgress(userId, songProgress, { immediate: true }),
      );
    }
    if (changed.stats) {
      persistPromises.push(
        this.saveLocalStats(userId, stats, { immediate: true }),
      );
    }
    if (effectiveMode === "full" || !syncMetaEqual(prevMeta, nextMeta)) {
      persistPromises.push(this.saveSyncMetadata(userId, nextMeta));
    }

    if (persistPromises.length > 0) {
      await Promise.all(persistPromises);
    }

    return {
      vocab,
      knownWords,
      songProgress,
      stats,
      mode: effectiveMode,
      changed,
    };
  },
};
