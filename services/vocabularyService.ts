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
import type { SrsCardSnapshot } from "../utils/fsrs";
import type {
  KnownWord,
  LearningStats,
  SrsState,
  UserSongProgress,
  VocabItem,
} from "../types/learning";

export const FREE_VOCAB_LIMIT = 25;

export class VocabLimitError extends Error {
  limit: number;

  constructor(
    message = `Free accounts can save up to ${FREE_VOCAB_LIMIT} words. Upgrade to Pro for unlimited vocabulary.`,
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

function rowToSongProgress(row: Record<string, any>): UserSongProgress {
  return {
    id: String(row.id),
    songKey: String(row.song_key ?? ""),
    trackTitle: String(row.track_title ?? ""),
    artistName: String(row.artist_name ?? ""),
    targetLanguage: sanitizeTargetLanguage(row.target_language),
    difficultyLabel: String(row.difficulty_label ?? ""),
    cefrLevel: String(row.cefr_level ?? ""),
    keyWordTerms: Array.isArray(row.key_word_terms)
      ? row.key_word_terms.map((t: unknown) => String(t ?? "")).filter(Boolean)
      : [],
    bestQuizScore: Number(row.best_quiz_score ?? 0) || 0,
    quizTotal: Number(row.quiz_total ?? 0) || 0,
    quizAttempts: Number(row.quiz_attempts ?? 0) || 0,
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
    difficulty_label: progress.difficultyLabel,
    cefr_level: progress.cefrLevel,
    key_word_terms: progress.keyWordTerms,
    best_quiz_score: progress.bestQuizScore,
    quiz_total: progress.quizTotal,
    quiz_attempts: progress.quizAttempts,
    last_studied_at: progress.lastStudiedAt,
    updated_at: progress.updatedAt,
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
    return msg.slice(idx + "VOCAB_LIMIT_REACHED:".length).trim();
  }
  return `Free accounts can save up to ${FREE_VOCAB_LIMIT} words. Upgrade to Pro for unlimited vocabulary.`;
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
  async loadLocalState(userId: string): Promise<LocalLearningState> {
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
          ? (parsedProgress as UserSongProgress[])
          : [],
        stats:
          parsedStats && typeof parsedStats === "object"
            ? { ...createEmptyLearningStats(), ...parsedStats }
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

  async saveLocalVocab(userId: string, vocab: VocabItem[]): Promise<void> {
    try {
      await AsyncStorage.setItem(vocabCacheKey(userId), JSON.stringify(vocab));
    } catch (e) {
      console.warn("[VOCAB] Failed to persist local vocab cache:", e);
    }
  },

  async saveLocalKnownWords(
    userId: string,
    knownWords: KnownWord[],
  ): Promise<void> {
    try {
      await AsyncStorage.setItem(
        knownWordsCacheKey(userId),
        JSON.stringify(knownWords),
      );
    } catch (e) {
      console.warn("[VOCAB] Failed to persist local known words cache:", e);
    }
  },

  async saveLocalSongProgress(
    userId: string,
    songProgress: UserSongProgress[],
  ): Promise<void> {
    try {
      await AsyncStorage.setItem(
        songProgressCacheKey(userId),
        JSON.stringify(songProgress),
      );
    } catch (e) {
      console.warn("[VOCAB] Failed to persist local song progress cache:", e);
    }
  },

  async saveLocalStats(userId: string, stats: LearningStats): Promise<void> {
    try {
      await AsyncStorage.setItem(statsCacheKey(userId), JSON.stringify(stats));
    } catch (e) {
      console.warn("[VOCAB] Failed to persist local stats cache:", e);
    }
  },

  async enqueueSyncOp(userId: string, op: VocabSyncOp): Promise<void> {
    try {
      const raw = await AsyncStorage.getItem(queueCacheKey(userId));
      const queue: VocabSyncOp[] = raw ? JSON.parse(raw) : [];
      queue.push(op);
      await AsyncStorage.setItem(queueCacheKey(userId), JSON.stringify(queue));
    } catch (e) {
      console.warn("[VOCAB] Failed to enqueue offline sync op:", e);
    }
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
        .select("*")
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

  async flushSyncQueue(userId: string): Promise<{ remaining: number }> {
    let queue: VocabSyncOp[] = [];
    try {
      const raw = await AsyncStorage.getItem(queueCacheKey(userId));
      queue = raw ? JSON.parse(raw) : [];
    } catch {
      return { remaining: 0 };
    }
    if (queue.length === 0) return { remaining: 0 };

    const remaining: VocabSyncOp[] = [];
    for (let i = 0; i < queue.length; i++) {
      const op = queue[i]!;
      try {
        await this.executeSyncOp(userId, op);
      } catch (err) {
        if (err instanceof VocabLimitError) {
          continue;
        }
        if (isLikelyNetworkError(err)) {
          remaining.push(...queue.slice(i));
          break;
        }
        console.warn("[VOCAB] Dropping failed sync op:", err);
      }
    }

    try {
      if (remaining.length === 0) {
        await AsyncStorage.removeItem(queueCacheKey(userId));
      } else {
        await AsyncStorage.setItem(
          queueCacheKey(userId),
          JSON.stringify(remaining),
        );
      }
    } catch (e) {
      console.warn("[VOCAB] Failed to update sync queue:", e);
    }

    return { remaining: remaining.length };
  },

  async fetchRemoteState(userId: string): Promise<LocalLearningState> {
    const [vocabRes, knownRes, progressRes, statsRes] = await Promise.all([
      supabase
        .from("user_vocabulary")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
      supabase
        .from("user_known_words")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
      supabase
        .from("user_song_progress")
        .select("*")
        .eq("user_id", userId)
        .order("last_studied_at", { ascending: false }),
      supabase
        .from("user_learning_stats")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle(),
    ]);

    if (vocabRes.error) throw vocabRes.error;
    if (statsRes.error) throw statsRes.error;

    const vocab = (vocabRes.data ?? []).map((row) => rowToVocabItem(row));
    // Tolerate Phase 2A tables not yet pushed during rolling deploys.
    const knownWords = knownRes.error
      ? []
      : (knownRes.data ?? []).map((row) => rowToKnownWord(row));
    const songProgress = progressRes.error
      ? []
      : (progressRes.data ?? []).map((row) => rowToSongProgress(row));
    const stats = statsRes.data
      ? rowToLearningStats(statsRes.data)
      : createEmptyLearningStats();

    await Promise.all([
      this.saveLocalVocab(userId, vocab),
      ...(knownRes.error ? [] : [this.saveLocalKnownWords(userId, knownWords)]),
      ...(progressRes.error
        ? []
        : [this.saveLocalSongProgress(userId, songProgress)]),
      this.saveLocalStats(userId, stats),
    ]);

    return { vocab, knownWords, songProgress, stats };
  },
};
