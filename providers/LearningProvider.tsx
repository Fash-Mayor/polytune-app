import React, {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState } from "react-native";
import { useAuth } from "../hooks/useAuth";
import { usePurchases } from "../hooks/usePurchases";
import { usePreferences } from "../hooks/usePreferences";
import { useTheme } from "../hooks/useTheme";
import type { TargetLanguageCode } from "../constants/languages";
import { clearDeepDiveSessionCache } from "../services/deepDiveService";
import { ReminderService } from "../services/reminderService";
import { clearSongLessonMemoryCache } from "../services/songLessonService";
import {
  FREE_VOCAB_LIMIT,
  VocabularyService,
  VocabLimitError,
  type RemoteSyncMode,
} from "../services/vocabularyService";

export const FOREGROUND_SYNC_THROTTLE_MS = 90_000;

type SyncReason = "mount" | "foreground" | "manual";
import {
  computeUpdatedStreak,
  createEmptyLearningStats,
  getLocalDateString,
  normalizeTerm,
} from "../utils/cloze";
import { scheduleCard, sortDueCards } from "../utils/fsrs";
import {
  buildCanonicalSongKey,
  buildWordMasteryIndex,
  getWordMasteryStatusFromIndex,
  isVocabItemKnown,
  type WordMasteryIndex,
} from "../utils/songMastery";
import {
  DEFAULT_LEARNER_LEVEL,
  normalizeSourceLanguageCode,
  QUIZ_DRAW_SIZE,
  QUIZ_PASS_THRESHOLD_PERCENT,
  sanitizeLearnerLevel,
} from "../utils/learnerLevel";
import type {
  KnownWord,
  LearnerLevel,
  LearningStats,
  SaveVocabInput,
  SongLesson,
  SrsRating,
  UserSongProgress,
  VocabItem,
  WordMasteryStatus,
} from "../types/learning";

type UpsertSongLessonProgressInput = {
  trackTitle: string;
  artistName: string;
  targetLanguage: TargetLanguageCode;
  lesson: SongLesson;
};

type RecordSongQuizResultInput = UpsertSongLessonProgressInput & {
  score: number;
  total: number;
};

type LearningContextValue = {
  vocab: VocabItem[];
  knownWords: KnownWord[];
  songProgress: UserSongProgress[];
  dueCards: VocabItem[];
  dueCount: number;
  totalKnownCount: number;
  wordMasteryIndex: WordMasteryIndex;
  stats: LearningStats;
  learnerLevel: LearnerLevel;
  levelQuizPasses: number;
  isLoading: boolean;
  freeVocabLimit: number;
  setLearnerLevel: (level: LearnerLevel) => Promise<void>;
  isWordSaved: (term: string, targetLanguage: TargetLanguageCode) => boolean;
  isWordKnown: (term: string, targetLanguage: TargetLanguageCode) => boolean;
  getWordStatus: (
    term: string,
    targetLanguage: TargetLanguageCode,
  ) => WordMasteryStatus;
  saveVocab: (input: SaveVocabInput) => Promise<VocabItem>;
  saveVocabBatch: (
    inputs: SaveVocabInput[],
  ) => Promise<{ savedCount: number; hitLimit: boolean }>;
  toggleWordKnown: (
    term: string,
    targetLanguage: TargetLanguageCode,
  ) => Promise<boolean>;
  deleteVocab: (id: string) => Promise<void>;
  submitReview: (id: string, rating: SrsRating) => Promise<void>;
  getSongProgress: (
    trackTitle: string,
    artistName: string,
    targetLanguage: TargetLanguageCode,
  ) => UserSongProgress | null;
  upsertSongLessonProgress: (
    input: UpsertSongLessonProgressInput,
  ) => Promise<UserSongProgress | null>;
  recordSongQuizResult: (
    input: RecordSongQuizResultInput,
  ) => Promise<UserSongProgress | null>;
  recordStudyActivity: () => Promise<void>;
  refresh: () => Promise<void>;
};

export const LearningContext = createContext<LearningContextValue | null>(null);

function makeTempId(): string {
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function extractKeyWordTermsFromLesson(lesson: SongLesson): string[] {
  const unique = new Set<string>();
  for (const kw of lesson.keyWords) {
    const norm = normalizeTerm(kw.lemma || kw.surface);
    if (norm) unique.add(norm);
  }
  return Array.from(unique);
}

export function LearningProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { isPro } = usePurchases();
  const { studyReminder, preferencesLoaded } = usePreferences();
  const { accentColor, isDiscoMode } = useTheme();
  const notifColorRef = useRef("#22C55E");
  notifColorRef.current = isDiscoMode ? "#22C55E" : accentColor;
  const [foregroundTick, setForegroundTick] = useState(0);
  const userId = user?.id ?? null;

  const [vocab, setVocab] = useState<VocabItem[]>([]);
  const [knownWords, setKnownWords] = useState<KnownWord[]>([]);
  const [songProgress, setSongProgress] = useState<UserSongProgress[]>([]);
  const [stats, setStats] = useState<LearningStats>(createEmptyLearningStats);
  const [isLoading, setIsLoading] = useState(false);

  const vocabRef = useRef<VocabItem[]>(vocab);
  vocabRef.current = vocab;
  const knownWordsRef = useRef<KnownWord[]>(knownWords);
  knownWordsRef.current = knownWords;
  const songProgressRef = useRef<UserSongProgress[]>(songProgress);
  songProgressRef.current = songProgress;
  const statsRef = useRef<LearningStats>(stats);
  statsRef.current = stats;
  const activeUserIdRef = useRef<string | null>(userId);
  activeUserIdRef.current = userId;
  const lastSyncedAtRef = useRef<number>(0);
  const syncInFlightRef = useRef<{
    userId: string;
    mode: RemoteSyncMode;
    promise: Promise<void>;
  } | null>(null);

  const syncWithServer = useCallback(
    async (uid: string, options?: { reason?: SyncReason }): Promise<void> => {
      const reason: SyncReason = options?.reason ?? "foreground";
      const isManual = reason === "manual";
      const requestedMode: RemoteSyncMode = isManual ? "full" : "delta";

      while (syncInFlightRef.current && syncInFlightRef.current.userId === uid) {
        const current = syncInFlightRef.current;
        if (!isManual || current.mode === "full") {
          return current.promise;
        }
        await current.promise;
        if (activeUserIdRef.current !== uid) return;
      }

      const entry: {
        userId: string;
        mode: RemoteSyncMode;
        promise: Promise<void>;
      } = {
        userId: uid,
        mode: requestedMode,
        promise: Promise.resolve(),
      };

      const runSync = (async () => {
        try {
          const { remaining } = await VocabularyService.flushSyncQueue(uid);
          if (remaining > 0) return;

          if (
            reason === "foreground" &&
            lastSyncedAtRef.current > 0 &&
            Date.now() - lastSyncedAtRef.current < FOREGROUND_SYNC_THROTTLE_MS
          ) {
            return;
          }

          const remote = await VocabularyService.fetchRemoteState(uid, {
            mode: requestedMode,
            getCurrentState: () => ({
              vocab: vocabRef.current,
              knownWords: knownWordsRef.current,
              songProgress: songProgressRef.current,
              stats: statsRef.current,
            }),
          });

          if (activeUserIdRef.current !== uid) return;

          if (remote.changed.vocab) {
            vocabRef.current = remote.vocab;
            setVocab(remote.vocab);
          }
          if (remote.changed.knownWords) {
            knownWordsRef.current = remote.knownWords;
            setKnownWords(remote.knownWords);
          }
          if (remote.changed.songProgress) {
            songProgressRef.current = remote.songProgress;
            setSongProgress(remote.songProgress);
          }
          if (remote.changed.stats) {
            statsRef.current = remote.stats;
            setStats(remote.stats);
          }

          lastSyncedAtRef.current = Date.now();
        } catch (e) {
          // Offline or transient failure — keep local cache intact.
          console.warn("[LEARNING] Background sync skipped:", e);
        } finally {
          if (syncInFlightRef.current === entry) {
            syncInFlightRef.current = null;
          }
        }
      })();

      entry.promise = runSync;
      syncInFlightRef.current = entry;
      return runSync;
    },
    [],
  );

  useEffect(() => {
    lastSyncedAtRef.current = 0;
    syncInFlightRef.current = null;

    if (!userId) {
      const emptyStats = createEmptyLearningStats();
      vocabRef.current = [];
      knownWordsRef.current = [];
      songProgressRef.current = [];
      statsRef.current = emptyStats;
      setVocab([]);
      setKnownWords([]);
      setSongProgress([]);
      setStats(emptyStats);
      setIsLoading(false);
      clearDeepDiveSessionCache();
      clearSongLessonMemoryCache();
      return;
    }

    let cancelled = false;
    setIsLoading(true);

    (async () => {
      const local = await VocabularyService.loadLocalState(userId);
      if (cancelled) return;
      vocabRef.current = local.vocab;
      knownWordsRef.current = local.knownWords;
      songProgressRef.current = local.songProgress;
      statsRef.current = local.stats;
      setVocab(local.vocab);
      setKnownWords(local.knownWords);
      setSongProgress(local.songProgress);
      setStats(local.stats);
      setIsLoading(false);

      await syncWithServer(userId, { reason: "mount" });
    })();

    let prevAppState = AppState.currentState;
    const sub = AppState.addEventListener("change", (nextState) => {
      const wasActive = prevAppState === "active";
      prevAppState = nextState;

      if (nextState === "background" || nextState === "inactive") {
        void VocabularyService.flushLocalWrites(userId);
        return;
      }

      if (!wasActive && nextState === "active") {
        void syncWithServer(userId, { reason: "foreground" });
      }
    });

    return () => {
      cancelled = true;
      sub.remove();
      void VocabularyService.flushLocalWrites(userId);
    };
  }, [userId, syncWithServer]);

  const wordMasteryIndex = useMemo(
    () => buildWordMasteryIndex(vocab, knownWords),
    [vocab, knownWords],
  );

  const songProgressByKey = useMemo(() => {
    const map = new Map<string, UserSongProgress>();
    for (const p of songProgress) {
      map.set(p.songKey, p);
    }
    return map;
  }, [songProgress]);

  const savedLookup = useMemo(() => {
    const set = new Set<string>();
    for (const item of vocab) {
      set.add(`${item.normalizedTerm}::${item.targetLanguage}`);
    }
    return set;
  }, [vocab]);

  const isWordSaved = useCallback(
    (term: string, targetLanguage: TargetLanguageCode) => {
      const norm = normalizeTerm(term);
      if (!norm) return false;
      return savedLookup.has(`${norm}::${targetLanguage}`);
    },
    [savedLookup],
  );

  const getWordStatus = useCallback(
    (term: string, targetLanguage: TargetLanguageCode): WordMasteryStatus =>
      getWordMasteryStatusFromIndex(term, targetLanguage, wordMasteryIndex),
    [wordMasteryIndex],
  );

  const isWordKnown = useCallback(
    (term: string, targetLanguage: TargetLanguageCode): boolean =>
      getWordStatus(term, targetLanguage) === "known",
    [getWordStatus],
  );

  const totalKnownCount = useMemo(() => {
    const seen = new Set<string>();
    for (const item of vocab) {
      if (isVocabItemKnown(item)) {
        seen.add(`${item.normalizedTerm}::${item.targetLanguage}`);
      }
    }
    for (const kw of knownWords) {
      seen.add(`${kw.normalizedTerm}::${kw.targetLanguage}`);
    }
    return seen.size;
  }, [vocab, knownWords]);

  const persistStats = useCallback(
    async (uid: string, nextStats: LearningStats) => {
      statsRef.current = nextStats;
      setStats(nextStats);
      void VocabularyService.saveLocalStats(uid, nextStats);
      const op = { op: "upsert_stats" as const, stats: nextStats };
      void VocabularyService.executeSyncOp(uid, op).catch(() =>
        VocabularyService.enqueueSyncOp(uid, op),
      );
    },
    [],
  );

  const setLearnerLevel = useCallback(
    async (nextLevel: LearnerLevel) => {
      const sanitized = sanitizeLearnerLevel(nextLevel);
      if (sanitized === statsRef.current.learnerLevel) return;

      clearDeepDiveSessionCache();
      const nextStats: LearningStats = {
        ...statsRef.current,
        learnerLevel: sanitized,
        levelQuizPasses: 0,
        levelPassedKeys: [],
        updatedAt: new Date().toISOString(),
      };

      if (!userId) {
        statsRef.current = nextStats;
        setStats(nextStats);
        return;
      }

      await persistStats(userId, nextStats);
    },
    [userId, persistStats],
  );

  const recordStudyActivity = useCallback(async () => {
    if (!userId) return;
    const todayStr = getLocalDateString();
    if (statsRef.current.lastStudyDate === todayStr) return;
    const nextStats = computeUpdatedStreak(statsRef.current, todayStr, false);
    await persistStats(userId, nextStats);
  }, [userId, persistStats]);

  const saveVocab = useCallback(
    async (input: SaveVocabInput): Promise<VocabItem> => {
      if (!userId) {
        throw new Error("Please sign in to save vocabulary.");
      }

      const cleanTerm = input.term.trim();
      const norm = normalizeTerm(cleanTerm);
      if (!norm) {
        throw new Error("Vocabulary term cannot be empty.");
      }

      const existing = vocabRef.current.find(
        (v) =>
          v.normalizedTerm === norm &&
          v.targetLanguage === input.targetLanguage,
      );
      if (existing) {
        // If the card already existed as manuallyKnown, tapping Save brings it back to Learning.
        if (existing.manuallyKnown) {
          const updatedAt = new Date().toISOString();
          const resumed: VocabItem = {
            ...existing,
            manuallyKnown: false,
            phonetic: existing.phonetic || (input.phonetic ?? "").trim(),
            ipa: existing.ipa || (input.ipa ?? "").trim(),
            updatedAt,
          };
          const nextList = vocabRef.current.map((v) =>
            v.id === existing.id ? resumed : v,
          );
          vocabRef.current = nextList;
          setVocab(nextList);
          await VocabularyService.saveLocalVocab(userId, nextList);
          const op = {
            op: "set_vocab_known" as const,
            normalizedTerm: existing.normalizedTerm,
            targetLanguage: existing.targetLanguage,
            manuallyKnown: false,
            updatedAt,
          };
          VocabularyService.executeSyncOp(userId, op).catch(() =>
            VocabularyService.enqueueSyncOp(userId, op),
          );
          return resumed;
        }
        return existing;
      }

      if (!isPro && vocabRef.current.length >= FREE_VOCAB_LIMIT) {
        throw new VocabLimitError();
      }

      const nowIso = new Date().toISOString();
      const optimistic: VocabItem = {
        id: makeTempId(),
        term: cleanTerm,
        normalizedTerm: norm,
        surfaceForm: (input.surfaceForm ?? cleanTerm).trim() || cleanTerm,
        reading: (input.reading ?? "").trim(),
        phonetic: (input.phonetic ?? "").trim(),
        ipa: (input.ipa ?? "").trim(),
        partOfSpeech: (input.partOfSpeech ?? "").trim(),
        meaning: input.meaning.trim(),
        nuance: (input.nuance ?? "").trim(),
        isPhrase: Boolean(input.isPhrase),
        manuallyKnown: false,
        targetLanguage: input.targetLanguage,
        sourceLanguage: normalizeSourceLanguageCode(input.sourceLanguage),
        songTitle: input.songTitle.trim(),
        songArtist: input.songArtist.trim(),
        lyricLine: input.lyricLine.trim(),
        lyricRomanised: (input.lyricRomanised ?? "").trim(),
        lyricTranslation: (input.lyricTranslation ?? "").trim(),
        srsState: "new",
        stability: 0,
        difficulty: 5,
        reps: 0,
        lapses: 0,
        dueAt: nowIso,
        lastReviewedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      // Clear any previous unsaved known-word mark so the word cleanly enters Learning.
      const wasInKnownWords = knownWordsRef.current.some(
        (k) =>
          k.normalizedTerm === norm &&
          k.targetLanguage === input.targetLanguage,
      );
      if (wasInKnownWords) {
        const nextKnown = knownWordsRef.current.filter(
          (k) =>
            !(
              k.normalizedTerm === norm &&
              k.targetLanguage === input.targetLanguage
            ),
        );
        knownWordsRef.current = nextKnown;
        setKnownWords(nextKnown);
        void VocabularyService.saveLocalKnownWords(userId, nextKnown);
        const rmOp = {
          op: "remove_known_word" as const,
          normalizedTerm: norm,
          targetLanguage: input.targetLanguage,
        };
        VocabularyService.executeSyncOp(userId, rmOp).catch(() =>
          VocabularyService.enqueueSyncOp(userId, rmOp),
        );
      }

      const nextList = [optimistic, ...vocabRef.current];
      vocabRef.current = nextList;
      setVocab(nextList);
      void VocabularyService.saveLocalVocab(userId, nextList);

      const syncUid = userId;
      void VocabularyService.executeSyncOp(syncUid, {
        op: "save_vocab",
        item: optimistic,
      })
        .then((saved) => {
          if (!saved || activeUserIdRef.current !== syncUid) return;
          const reconciled = vocabRef.current.map((item) =>
            item.id === optimistic.id ? saved : item,
          );
          vocabRef.current = reconciled;
          setVocab(reconciled);
          void VocabularyService.saveLocalVocab(syncUid, reconciled);
        })
        .catch((err) => {
          if (err instanceof VocabLimitError) {
            if (activeUserIdRef.current !== syncUid) return;
            const rolledBack = vocabRef.current.filter(
              (item) => item.id !== optimistic.id,
            );
            vocabRef.current = rolledBack;
            setVocab(rolledBack);
            void VocabularyService.saveLocalVocab(syncUid, rolledBack);
            return;
          }
          void VocabularyService.enqueueSyncOp(syncUid, {
            op: "save_vocab",
            item: optimistic,
          });
        });

      return optimistic;
    },
    [userId, isPro],
  );

  const saveVocabBatch = useCallback(
    async (
      inputs: SaveVocabInput[],
    ): Promise<{ savedCount: number; hitLimit: boolean }> => {
      if (!userId) {
        throw new Error("Please sign in to save vocabulary.");
      }
      if (inputs.length === 0) {
        return { savedCount: 0, hitLimit: false };
      }

      const currentVocab = vocabRef.current;
      const vocabByKey = new Map<string, VocabItem>();
      for (const v of currentVocab) {
        vocabByKey.set(`${v.normalizedTerm}::${v.targetLanguage}`, v);
      }
      const knownKeySet = new Set<string>();
      for (const k of knownWordsRef.current) {
        knownKeySet.add(`${k.normalizedTerm}::${k.targetLanguage}`);
      }

      const nowIso = new Date().toISOString();
      const seenBatchKeys = new Set<string>();
      const resumedMap = new Map<string, VocabItem>();
      const resumedOps: Array<{
        op: "set_vocab_known";
        normalizedTerm: string;
        targetLanguage: TargetLanguageCode;
        manuallyKnown: false;
        updatedAt: string;
      }> = [];
      const newItems: VocabItem[] = [];
      const removedKnownKeys = new Set<string>();

      let projectedVocabCount = currentVocab.length;
      let savedCount = 0;
      let hitLimit = false;

      for (const input of inputs) {
        const cleanTerm = input.term.trim();
        const norm = normalizeTerm(cleanTerm);
        if (!norm) continue;

        const key = `${norm}::${input.targetLanguage}`;
        if (seenBatchKeys.has(key)) continue;
        seenBatchKeys.add(key);

        const existing = vocabByKey.get(key);
        if (existing) {
          if (existing.manuallyKnown) {
            const resumed: VocabItem = {
              ...existing,
              manuallyKnown: false,
              phonetic: existing.phonetic || (input.phonetic ?? "").trim(),
              ipa: existing.ipa || (input.ipa ?? "").trim(),
              updatedAt: nowIso,
            };
            resumedMap.set(existing.id, resumed);
            resumedOps.push({
              op: "set_vocab_known",
              normalizedTerm: existing.normalizedTerm,
              targetLanguage: existing.targetLanguage,
              manuallyKnown: false,
              updatedAt: nowIso,
            });
            savedCount += 1;
          }
          continue;
        }

        if (!isPro && projectedVocabCount >= FREE_VOCAB_LIMIT) {
          hitLimit = true;
          break;
        }

        const optimistic: VocabItem = {
          id: makeTempId(),
          term: cleanTerm,
          normalizedTerm: norm,
          surfaceForm: (input.surfaceForm ?? cleanTerm).trim() || cleanTerm,
          reading: (input.reading ?? "").trim(),
          phonetic: (input.phonetic ?? "").trim(),
          ipa: (input.ipa ?? "").trim(),
          partOfSpeech: (input.partOfSpeech ?? "").trim(),
          meaning: input.meaning.trim(),
          nuance: (input.nuance ?? "").trim(),
          isPhrase: Boolean(input.isPhrase),
          manuallyKnown: false,
          targetLanguage: input.targetLanguage,
          sourceLanguage: normalizeSourceLanguageCode(input.sourceLanguage),
          songTitle: input.songTitle.trim(),
          songArtist: input.songArtist.trim(),
          lyricLine: input.lyricLine.trim(),
          lyricRomanised: (input.lyricRomanised ?? "").trim(),
          lyricTranslation: (input.lyricTranslation ?? "").trim(),
          srsState: "new",
          stability: 0,
          difficulty: 5,
          reps: 0,
          lapses: 0,
          dueAt: nowIso,
          lastReviewedAt: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        if (knownKeySet.has(key)) {
          removedKnownKeys.add(key);
        }

        newItems.push(optimistic);
        vocabByKey.set(key, optimistic);
        projectedVocabCount += 1;
        savedCount += 1;
      }

      const syncUid = userId;

      if (removedKnownKeys.size > 0) {
        const nextKnown = knownWordsRef.current.filter(
          (k) =>
            !removedKnownKeys.has(`${k.normalizedTerm}::${k.targetLanguage}`),
        );
        knownWordsRef.current = nextKnown;
        setKnownWords(nextKnown);
        void VocabularyService.saveLocalKnownWords(syncUid, nextKnown);

        for (const key of removedKnownKeys) {
          const [normalizedTerm, targetLang] = key.split("::") as [
            string,
            TargetLanguageCode,
          ];
          const rmOp = {
            op: "remove_known_word" as const,
            normalizedTerm,
            targetLanguage: targetLang,
          };
          void VocabularyService.executeSyncOp(syncUid, rmOp).catch(() =>
            VocabularyService.enqueueSyncOp(syncUid, rmOp),
          );
        }
      }

      if (resumedMap.size > 0 || newItems.length > 0) {
        const updatedExisting =
          resumedMap.size > 0
            ? currentVocab.map((item) => resumedMap.get(item.id) ?? item)
            : currentVocab;
        const nextList =
          newItems.length > 0
            ? [...newItems, ...updatedExisting]
            : updatedExisting;

        vocabRef.current = nextList;
        setVocab(nextList);
        void VocabularyService.saveLocalVocab(syncUid, nextList);

        for (const op of resumedOps) {
          void VocabularyService.executeSyncOp(syncUid, op).catch(() =>
            VocabularyService.enqueueSyncOp(syncUid, op),
          );
        }

        if (newItems.length > 0) {
          void Promise.allSettled(
            newItems.map(async (optimistic) => {
              try {
                const saved = await VocabularyService.executeSyncOp(syncUid, {
                  op: "save_vocab",
                  item: optimistic,
                });
                return { optimisticId: optimistic.id, saved };
              } catch (err) {
                if (err instanceof VocabLimitError) {
                  return {
                    optimisticId: optimistic.id,
                    rollback: true as const,
                  };
                }
                await VocabularyService.enqueueSyncOp(syncUid, {
                  op: "save_vocab",
                  item: optimistic,
                });
                return { optimisticId: optimistic.id };
              }
            }),
          ).then((results) => {
            if (activeUserIdRef.current !== syncUid) return;
            const replacements = new Map<string, VocabItem>();
            const rollbackIds = new Set<string>();
            for (const r of results) {
              if (r.status !== "fulfilled") continue;
              if (r.value.rollback) {
                rollbackIds.add(r.value.optimisticId);
              } else if (r.value.saved) {
                replacements.set(r.value.optimisticId, r.value.saved);
              }
            }
            if (replacements.size === 0 && rollbackIds.size === 0) return;

            const reconciled = vocabRef.current
              .filter((item) => !rollbackIds.has(item.id))
              .map((item) => replacements.get(item.id) ?? item);
            vocabRef.current = reconciled;
            setVocab(reconciled);
            void VocabularyService.saveLocalVocab(syncUid, reconciled);
          });
        }
      }

      return { savedCount, hitLimit };
    },
    [userId, isPro],
  );

  const toggleWordKnown = useCallback(
    async (
      term: string,
      targetLanguage: TargetLanguageCode,
    ): Promise<boolean> => {
      if (!userId) {
        throw new Error("Please sign in to mark known words.");
      }

      const cleanTerm = term.trim();
      const norm = normalizeTerm(cleanTerm);
      if (!norm) return false;

      // Case 1: Word exists in saved Vocab Bank -> toggle manuallyKnown (pauses/resumes Due reviews).
      const existingVocab = vocabRef.current.find(
        (v) => v.normalizedTerm === norm && v.targetLanguage === targetLanguage,
      );
      if (existingVocab) {
        const nextKnownFlag = !existingVocab.manuallyKnown;
        const updatedAt = new Date().toISOString();
        const updatedItem: VocabItem = {
          ...existingVocab,
          manuallyKnown: nextKnownFlag,
          updatedAt,
        };
        const nextList = vocabRef.current.map((item) =>
          item.id === existingVocab.id ? updatedItem : item,
        );
        vocabRef.current = nextList;
        setVocab(nextList);
        await VocabularyService.saveLocalVocab(userId, nextList);

        const op = {
          op: "set_vocab_known" as const,
          normalizedTerm: existingVocab.normalizedTerm,
          targetLanguage: existingVocab.targetLanguage,
          manuallyKnown: nextKnownFlag,
          updatedAt,
        };
        VocabularyService.executeSyncOp(userId, op).catch(() =>
          VocabularyService.enqueueSyncOp(userId, op),
        );
        return isVocabItemKnown(updatedItem);
      }

      // Case 2: Unsaved word -> add/remove in user_known_words (never counts toward 25-word free deck cap).
      const existingKnown = knownWordsRef.current.find(
        (k) => k.normalizedTerm === norm && k.targetLanguage === targetLanguage,
      );
      if (existingKnown) {
        const nextKnown = knownWordsRef.current.filter(
          (k) =>
            !(
              k.normalizedTerm === norm && k.targetLanguage === targetLanguage
            ),
        );
        knownWordsRef.current = nextKnown;
        setKnownWords(nextKnown);
        await VocabularyService.saveLocalKnownWords(userId, nextKnown);

        const op = {
          op: "remove_known_word" as const,
          normalizedTerm: norm,
          targetLanguage,
        };
        VocabularyService.executeSyncOp(userId, op).catch(() =>
          VocabularyService.enqueueSyncOp(userId, op),
        );
        return false;
      }

      const optimisticKnown: KnownWord = {
        id: makeTempId(),
        term: cleanTerm,
        normalizedTerm: norm,
        targetLanguage,
        createdAt: new Date().toISOString(),
      };
      const nextKnown = [optimisticKnown, ...knownWordsRef.current];
      knownWordsRef.current = nextKnown;
      setKnownWords(nextKnown);
      await VocabularyService.saveLocalKnownWords(userId, nextKnown);

      const op = { op: "add_known_word" as const, item: optimisticKnown };
      VocabularyService.executeSyncOp(userId, op).catch(() =>
        VocabularyService.enqueueSyncOp(userId, op),
      );
      return true;
    },
    [userId],
  );

  const deleteVocab = useCallback(
    async (id: string) => {
      if (!userId) return;
      const target = vocabRef.current.find((item) => item.id === id);
      if (!target) return;

      const nextList = vocabRef.current.filter((item) => item.id !== id);
      vocabRef.current = nextList;
      setVocab(nextList);
      void VocabularyService.saveLocalVocab(userId, nextList);

      const op = {
        op: "delete_vocab" as const,
        normalizedTerm: target.normalizedTerm,
        targetLanguage: target.targetLanguage,
      };
      void VocabularyService.executeSyncOp(userId, op).catch(() =>
        VocabularyService.enqueueSyncOp(userId, op),
      );
    },
    [userId],
  );

  const submitReview = useCallback(
    async (id: string, rating: SrsRating) => {
      if (!userId) return;
      const target = vocabRef.current.find((item) => item.id === id);
      if (!target) return;

      const now = new Date();
      const scheduled = scheduleCard(target, rating, now);
      const updatedAt = now.toISOString();

      const updatedItem: VocabItem = {
        ...target,
        srsState: scheduled.srsState,
        stability: scheduled.stability,
        difficulty: scheduled.difficulty,
        reps: scheduled.reps,
        lapses: scheduled.lapses,
        dueAt: scheduled.dueAt,
        lastReviewedAt: scheduled.lastReviewedAt,
        updatedAt,
      };

      const nextList = vocabRef.current.map((item) =>
        item.id === id ? updatedItem : item,
      );
      vocabRef.current = nextList;
      setVocab(nextList);
      void VocabularyService.saveLocalVocab(userId, nextList);

      const nextStats = computeUpdatedStreak(
        statsRef.current,
        getLocalDateString(now),
        true,
      );

      const reviewOp = {
        op: "update_review" as const,
        normalizedTerm: target.normalizedTerm,
        targetLanguage: target.targetLanguage,
        schedule: {
          srsState: scheduled.srsState,
          stability: scheduled.stability,
          difficulty: scheduled.difficulty,
          reps: scheduled.reps,
          lapses: scheduled.lapses,
          dueAt: scheduled.dueAt,
          lastReviewedAt: scheduled.lastReviewedAt,
        },
        updatedAt,
      };

      void persistStats(userId, nextStats);
      void VocabularyService.executeSyncOp(userId, reviewOp).catch(() =>
        VocabularyService.enqueueSyncOp(userId, reviewOp),
      );
    },
    [userId, persistStats],
  );

  const getSongProgress = useCallback(
    (
      trackTitle: string,
      artistName: string,
      targetLanguage: TargetLanguageCode,
    ): UserSongProgress | null => {
      const key = buildCanonicalSongKey(trackTitle, artistName, targetLanguage);
      return songProgressByKey.get(key) ?? null;
    },
    [songProgressByKey],
  );

  const saveSongProgressItem = useCallback(
    async (
      uid: string,
      nextProgress: UserSongProgress,
    ): Promise<UserSongProgress> => {
      const filtered = songProgressRef.current.filter(
        (p) => p.songKey !== nextProgress.songKey,
      );
      const nextList = [nextProgress, ...filtered];
      songProgressRef.current = nextList;
      setSongProgress(nextList);
      await VocabularyService.saveLocalSongProgress(uid, nextList);

      const op = {
        op: "upsert_song_progress" as const,
        progress: nextProgress,
      };
      VocabularyService.executeSyncOp(uid, op).catch(() =>
        VocabularyService.enqueueSyncOp(uid, op),
      );
      return nextProgress;
    },
    [],
  );

  const upsertSongLessonProgress = useCallback(
    async (
      input: UpsertSongLessonProgressInput,
    ): Promise<UserSongProgress | null> => {
      if (!userId) return null;
      const songKey = buildCanonicalSongKey(
        input.trackTitle,
        input.artistName,
        input.targetLanguage,
      );
      const existing = songProgressRef.current.find(
        (p) => p.songKey === songKey,
      );
      const nowIso = new Date().toISOString();
      const keyWordTerms = extractKeyWordTermsFromLesson(input.lesson);
      const activeLevel = sanitizeLearnerLevel(
        input.lesson.learnerLevel ?? statsRef.current.learnerLevel,
      );
      const resolvedSourceLang =
        normalizeSourceLanguageCode(input.lesson.sourceLanguage) ||
        existing?.sourceLanguage ||
        "";
      const quizDrawTotal = Math.min(QUIZ_DRAW_SIZE, input.lesson.quiz.length);

      const nextProgress: UserSongProgress = {
        id: existing?.id ?? makeTempId(),
        songKey,
        trackTitle: input.trackTitle.trim(),
        artistName: input.artistName.trim(),
        targetLanguage: input.targetLanguage,
        learnerLevel: activeLevel,
        sourceLanguage: resolvedSourceLang,
        difficultyLabel: input.lesson.difficulty,
        cefrLevel: input.lesson.cefrLevel,
        keyWordTerms,
        bestQuizScore: existing?.bestQuizScore ?? 0,
        quizTotal: existing?.quizTotal || quizDrawTotal,
        quizAttempts: existing?.quizAttempts ?? 0,
        levelScores: existing?.levelScores ?? {},
        lastStudiedAt: nowIso,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };

      const saved = await saveSongProgressItem(userId, nextProgress);
      void recordStudyActivity();
      return saved;
    },
    [userId, saveSongProgressItem, recordStudyActivity],
  );

  const recordSongQuizResult = useCallback(
    async (
      input: RecordSongQuizResultInput,
    ): Promise<UserSongProgress | null> => {
      if (!userId) return null;
      const songKey = buildCanonicalSongKey(
        input.trackTitle,
        input.artistName,
        input.targetLanguage,
      );
      const existing = songProgressRef.current.find(
        (p) => p.songKey === songKey,
      );
      const now = new Date();
      const nowIso = now.toISOString();
      const keyWordTerms = extractKeyWordTermsFromLesson(input.lesson);
      const activeLevel = sanitizeLearnerLevel(
        input.lesson.learnerLevel ?? statsRef.current.learnerLevel,
      );
      const resolvedSourceLang =
        normalizeSourceLanguageCode(input.lesson.sourceLanguage) ||
        existing?.sourceLanguage ||
        "";

      const prevLevelScore = existing?.levelScores?.[activeLevel];
      const nextLevelScores = {
        ...(existing?.levelScores ?? {}),
        [activeLevel]: {
          bestScore: Math.max(prevLevelScore?.bestScore ?? 0, input.score),
          quizTotal: Math.max(input.total, prevLevelScore?.quizTotal ?? 0),
          attempts: (prevLevelScore?.attempts ?? 0) + 1,
        },
      };

      const nextProgress: UserSongProgress = {
        id: existing?.id ?? makeTempId(),
        songKey,
        trackTitle: input.trackTitle.trim(),
        artistName: input.artistName.trim(),
        targetLanguage: input.targetLanguage,
        learnerLevel: activeLevel,
        sourceLanguage: resolvedSourceLang,
        difficultyLabel: input.lesson.difficulty,
        cefrLevel: input.lesson.cefrLevel,
        keyWordTerms,
        bestQuizScore: Math.max(existing?.bestQuizScore ?? 0, input.score),
        quizTotal: Math.max(input.total, existing?.quizTotal ?? 0),
        quizAttempts: (existing?.quizAttempts ?? 0) + 1,
        levelScores: nextLevelScores,
        lastStudiedAt: nowIso,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };

      const saved = await saveSongProgressItem(userId, nextProgress);

      // Update streak AND 0/30 quiz-pass counter in a single atomic persistStats call
      const todayStr = getLocalDateString(now);
      let nextStats =
        statsRef.current.lastStudyDate === todayStr
          ? statsRef.current
          : computeUpdatedStreak(statsRef.current, todayStr, false);

      const scorePercent =
        input.total > 0 ? Math.round((input.score / input.total) * 100) : 0;
      if (
        scorePercent >= QUIZ_PASS_THRESHOLD_PERCENT &&
        nextStats.learnerLevel === activeLevel
      ) {
        const passKey = input.lesson.revisionId
          ? `${songKey}::${activeLevel}::${input.lesson.revisionId}`
          : `${songKey}::${activeLevel}`;
        if (!nextStats.levelPassedKeys.includes(passKey)) {
          nextStats = {
            ...nextStats,
            levelQuizPasses: nextStats.levelQuizPasses + 1,
            levelPassedKeys: [...nextStats.levelPassedKeys, passKey],
            updatedAt: nowIso,
          };
        }
      }

      if (nextStats !== statsRef.current) {
        await persistStats(userId, nextStats);
      }

      return saved;
    },
    [userId, saveSongProgressItem, persistStats],
  );

  const refresh = useCallback(async () => {
    if (!userId) return;
    await syncWithServer(userId, { reason: "manual" });
  }, [userId, syncWithServer]);

  const dueCards = useMemo(() => sortDueCards(vocab), [vocab]);
  const hasDueCards = dueCards.length > 0;

  // Cancel local Study Habit Nudge only when auth/reminder toggle actually changes.
  useEffect(() => {
    if (!preferencesLoaded) return;
    if (!userId || !studyReminder.enabled) {
      void ReminderService.cancelStudyReminders();
    }
  }, [userId, preferencesLoaded, studyReminder.enabled]);

  // Refresh rolling 14-day schedule whenever the app returns to foreground.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        setForegroundTick((t) => t + 1);
      }
    });
    return () => sub.remove();
  }, []);

  // Debounce re-scheduling enabled reminders so 2,000-card mutations never block JS.
  useEffect(() => {
    if (!preferencesLoaded || !userId || !studyReminder.enabled) return;
    const timer = setTimeout(() => {
      void ReminderService.syncStudyReminderNotification({
        prefs: studyReminder,
        vocab: vocabRef.current,
        stats: statsRef.current,
        accentColor: notifColorRef.current,
      });
    }, 1_500);
    return () => clearTimeout(timer);
  }, [
    userId,
    preferencesLoaded,
    studyReminder,
    hasDueCards,
    vocab.length,
    stats.lastStudyDate,
    stats.currentStreak,
    foregroundTick,
  ]);

  const value = useMemo<LearningContextValue>(
    () => ({
      vocab,
      knownWords,
      songProgress,
      dueCards,
      dueCount: dueCards.length,
      totalKnownCount,
      wordMasteryIndex,
      stats,
      learnerLevel: stats.learnerLevel ?? DEFAULT_LEARNER_LEVEL,
      levelQuizPasses: stats.levelQuizPasses ?? 0,
      isLoading,
      freeVocabLimit: FREE_VOCAB_LIMIT,
      setLearnerLevel,
      isWordSaved,
      isWordKnown,
      getWordStatus,
      saveVocab,
      saveVocabBatch,
      toggleWordKnown,
      deleteVocab,
      submitReview,
      getSongProgress,
      upsertSongLessonProgress,
      recordSongQuizResult,
      recordStudyActivity,
      refresh,
    }),
    [
      vocab,
      knownWords,
      songProgress,
      dueCards,
      totalKnownCount,
      wordMasteryIndex,
      stats,
      isLoading,
      setLearnerLevel,
      isWordSaved,
      isWordKnown,
      getWordStatus,
      saveVocab,
      saveVocabBatch,
      toggleWordKnown,
      deleteVocab,
      submitReview,
      getSongProgress,
      upsertSongLessonProgress,
      recordSongQuizResult,
      recordStudyActivity,
      refresh,
    ],
  );

  return (
    <LearningContext.Provider value={value}>{children}</LearningContext.Provider>
  );
}
