import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePostHog } from "posthog-react-native";
import { useTheme } from "../../hooks/useTheme";
import { usePurchases } from "../../hooks/usePurchases";
import { useLearning } from "../../hooks/useLearning";
import { useAuth } from "../../hooks/useAuth";
import {
  getTargetLanguageMeta,
  type TargetLanguageCode,
} from "../../constants/languages";
import {
  SongLessonEncoreRequiredError,
  SongLessonLyricsRequiredError,
  SongLessonQuotaError,
  SongLessonRegenQuotaError,
  SongLessonService,
} from "../../services/songLessonService";
import { SpeechService } from "../../services/speechService";
import { VocabLimitError } from "../../services/vocabularyService";
import { PronunciationPlayButtons } from "../learn/PronunciationPlayButtons";
import { normalizeTerm } from "../../utils/cloze";
import { formatPronunciationLines } from "../../utils/songMastery";
import {
  LEARNER_LEVEL_META,
  QUIZ_DRAW_SIZE,
  sampleQuizQuestions,
} from "../../utils/learnerLevel";
import type {
  LearnerLevel,
  SongLesson,
  SongLessonKeyWord,
  SongLessonQuota,
  SongLessonRegenQuota,
  SongQuizQuestion,
} from "../../types/learning";

export type SongLessonSnapshot = {
  trackTitle: string;
  artistName: string;
  targetLanguage: TargetLanguageCode;
  learnerLevel?: LearnerLevel;
  lyricsLines?: string[];
};

type SongLessonModalProps = {
  visible: boolean;
  initialTab?: "briefing" | "quiz";
  snapshot: SongLessonSnapshot | null;
  showPlaybackControl?: boolean;
  isPlaying?: boolean;
  onTogglePlayback?: () => void;
  onClose: () => void;
};

function renderClozePrompt(
  prompt: string,
  accentColor: string,
): React.ReactNode {
  const parts = prompt.split("_____");
  if (parts.length <= 1) return prompt;
  return parts.map((segment, index) => (
    <React.Fragment key={`quiz-cloze-${index}`}>
      {segment}
      {index < parts.length - 1 ? (
        <Text
          className="font-outfit-bold"
          style={{ color: accentColor, textDecorationLine: "underline" }}
        >
          {" _____ "}
        </Text>
      ) : null}
    </React.Fragment>
  ));
}

export function SongLessonModal({
  visible,
  initialTab = "briefing",
  snapshot,
  showPlaybackControl = false,
  isPlaying = false,
  onTogglePlayback,
  onClose,
}: SongLessonModalProps) {
  const { accentColor } = useTheme();
  const insets = useSafeAreaInsets();
  const posthog = usePostHog();
  const { user } = useAuth();
  const { isPro, isTrialActive, presentPaywall } = usePurchases();
  const {
    isWordSaved,
    isWordKnown,
    saveVocab,
    saveVocabBatch,
    toggleWordKnown,
    upsertSongLessonProgress,
    recordSongQuizResult,
    stats,
    learnerLevel: settingsLearnerLevel,
    vocab,
    freeVocabLimit,
  } = useLearning();

  const [activeTab, setActiveTab] = useState<"briefing" | "quiz">(initialTab);
  const [loading, setLoading] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [lesson, setLesson] = useState<SongLesson | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [quotaHit, setQuotaHit] = useState(false);
  const [quotaInfo, setQuotaInfo] = useState<SongLessonQuota | null>(null);
  const [regenQuotaInfo, setRegenQuotaInfo] =
    useState<SongLessonRegenQuota | null>(null);
  const [lyricsMissing, setLyricsMissing] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [batchSaving, setBatchSaving] = useState(false);
  const [isPaywallBusy, setIsPaywallBusy] = useState(false);
  const [retryCounter, setRetryCounter] = useState(0);

  // Quiz state + per-revision seen/missed tracking for 5-from-10 fresh draws
  const seenQuestionIdsRef = useRef<Set<string>>(new Set());
  const missedQuestionIdsRef = useRef<Set<string>>(new Set());
  const [shuffledQuiz, setShuffledQuiz] = useState<SongQuizQuestion[]>([]);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [missedFocusTerms, setMissedFocusTerms] = useState<string[]>([]);
  const [quizCompleted, setQuizCompleted] = useState(false);

  const trackTitle = snapshot?.trackTitle ?? "";
  const artistName = snapshot?.artistName ?? "";
  const targetLanguage = snapshot?.targetLanguage ?? "en";
  const activeLearnerLevel = snapshot?.learnerLevel ?? settingsLearnerLevel;
  const canRegenerate = (snapshot?.lyricsLines?.length ?? 0) > 0;
  const langMeta = getTargetLanguageMeta(targetLanguage);

  const resetQuizFromLesson = useCallback(
    (src: SongLesson, resetHistory = false) => {
      if (resetHistory) {
        seenQuestionIdsRef.current = new Set();
        missedQuestionIdsRef.current = new Set();
      }
      const drawn = sampleQuizQuestions(src.quiz, {
        count: QUIZ_DRAW_SIZE,
        previouslySeenIds: seenQuestionIdsRef.current,
        previouslyMissedIds: missedQuestionIdsRef.current,
      });
      for (const q of drawn) {
        seenQuestionIdsRef.current.add(q.id);
      }
      setShuffledQuiz(drawn);
      setQuestionIndex(0);
      setSelectedOption(null);
      setScore(0);
      setMissedFocusTerms([]);
      setQuizCompleted(false);
    },
    [],
  );

  useEffect(() => {
    if (visible) {
      setActiveTab(initialTab);
    } else {
      void SpeechService.stop();
    }
    return () => {
      void SpeechService.stop();
    };
  }, [visible, initialTab]);

  useEffect(() => {
    void SpeechService.stop();
  }, [activeTab]);

  useEffect(() => {
    if (!visible || !snapshot || !trackTitle || !artistName) {
      setLoading(false);
      setLesson(null);
      setErrorMessage(null);
      setQuotaHit(false);
      setLyricsMissing(false);
      setShuffledQuiz([]);
      setQuizCompleted(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);
    setQuotaHit(false);
    setLyricsMissing(false);

    (async () => {
      try {
        const res = await SongLessonService.fetchSongLesson({
          userId: user?.id,
          trackTitle,
          artistName,
          targetLanguage,
          learnerLevel: activeLearnerLevel,
          lyricsLines: snapshot.lyricsLines,
        });
        if (cancelled) return;
        setLesson(res.lesson);
        resetQuizFromLesson(res.lesson, true);
        if (res.quota) setQuotaInfo(res.quota);

        void upsertSongLessonProgress({
          trackTitle,
          artistName,
          targetLanguage,
          lesson: res.lesson,
        });

        posthog?.capture("Song_Lesson_Opened", {
          targetLanguage,
          learnerLevel: activeLearnerLevel,
          cached: res.cached,
          initialTab,
          difficulty: res.lesson.difficulty,
        });
      } catch (err: any) {
        if (cancelled) return;
        if (err instanceof SongLessonQuotaError) {
          setQuotaHit(true);
          if (err.quota) setQuotaInfo(err.quota);
          setErrorMessage(err.message);
          posthog?.capture("Paywall_Hit", {
            reason: "song_lesson_quota_exceeded",
            targetLanguage,
          });
        } else if (err instanceof SongLessonLyricsRequiredError) {
          setLyricsMissing(true);
          setErrorMessage(err.message);
        } else {
          setErrorMessage(
            err?.message ?? "Could not load this Song Lesson right now.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    visible,
    snapshot,
    trackTitle,
    artistName,
    targetLanguage,
    activeLearnerLevel,
    user?.id,
    retryCounter,
    initialTab,
    resetQuizFromLesson,
    upsertSongLessonProgress,
    posthog,
  ]);

  const handleUpgrade = useCallback(
    async (
      retryLessonAfter: boolean,
      feature: "song_lesson" | "lesson_regen" | "vocab" = "song_lesson",
    ) => {
      if (isPaywallBusy) return;
      setIsPaywallBusy(true);
      try {
        const becamePro = await presentPaywall({ feature });
        if (becamePro && retryLessonAfter) {
          setQuotaHit(false);
          setErrorMessage(null);
          setRetryCounter((c) => c + 1);
        }
      } catch (e: any) {
        Alert.alert(
          "Upgrade failed",
          e?.message ?? "Something went wrong. Please try again.",
        );
      } finally {
        setIsPaywallBusy(false);
      }
    },
    [isPaywallBusy, presentPaywall],
  );

  const performRegenerate = useCallback(async () => {
    if (!snapshot || !trackTitle || !artistName || regenerating || loading) {
      return;
    }
    setRegenerating(true);
    try {
      const avoidKeyWords = lesson
        ? lesson.keyWords.map((k) => k.lemma || k.surface).filter(Boolean)
        : [];
      const res = await SongLessonService.fetchSongLesson({
        userId: user?.id,
        trackTitle,
        artistName,
        targetLanguage,
        learnerLevel: activeLearnerLevel,
        lyricsLines: snapshot.lyricsLines,
        regenerate: true,
        avoidKeyWords,
      });

      setLesson(res.lesson);
      resetQuizFromLesson(res.lesson, true);
      if (res.regenQuota) setRegenQuotaInfo(res.regenQuota);
      setActiveTab("briefing");

      void upsertSongLessonProgress({
        trackTitle,
        artistName,
        targetLanguage,
        lesson: res.lesson,
      });

      posthog?.capture("Song_Lesson_Regenerated", {
        targetLanguage,
        learnerLevel: activeLearnerLevel,
        ...(res.regenQuota ? { regenUsed: res.regenQuota.used } : {}),
      });
    } catch (err: any) {
      if (err instanceof SongLessonEncoreRequiredError) {
        posthog?.capture("Paywall_Hit", {
          reason: "song_lesson_regenerate",
          targetLanguage,
        });
        try {
          const becamePro = await presentPaywall({ feature: "lesson_regen" });
          if (becamePro) {
            setRegenerating(false);
            void performRegenerate();
            return;
          }
        } catch (paywallErr: any) {
          Alert.alert(
            "Upgrade failed",
            paywallErr?.message ?? "Something went wrong. Please try again.",
          );
        }
      } else if (err instanceof SongLessonRegenQuotaError) {
        if (err.regenQuota) setRegenQuotaInfo(err.regenQuota);
        if (err.isTrialCap) {
          Alert.alert(
            "Trial Fresh Lesson Limit Reached",
            err.message,
            [
              { text: "Not Now", style: "cancel" },
              {
                text: "Unlock Encore",
                onPress: () => void handleUpgrade(false, "lesson_regen"),
              },
            ],
          );
        } else {
          Alert.alert("Daily Fresh Lesson Limit Reached", err.message);
        }
      } else {
        Alert.alert(
          "Could not generate new lesson",
          err?.message ?? "Please try again in a moment.",
        );
      }
    } finally {
      setRegenerating(false);
    }
  }, [
    snapshot,
    trackTitle,
    artistName,
    regenerating,
    loading,
    lesson,
    user?.id,
    targetLanguage,
    activeLearnerLevel,
    resetQuizFromLesson,
    upsertSongLessonProgress,
    posthog,
    presentPaywall,
  ]);

  const handlePressRegenerate = useCallback(async () => {
    if (!canRegenerate || regenerating || loading) return;
    if (!isPro) {
      posthog?.capture("Paywall_Hit", {
        reason: "song_lesson_regenerate",
        targetLanguage,
      });
      setIsPaywallBusy(true);
      try {
        const becamePro = await presentPaywall({ feature: "lesson_regen" });
        if (becamePro) {
          await performRegenerate();
        }
      } catch (e: any) {
        Alert.alert(
          "Upgrade failed",
          e?.message ?? "Something went wrong. Please try again.",
        );
      } finally {
        setIsPaywallBusy(false);
      }
      return;
    }

    await performRegenerate();
  }, [
    canRegenerate,
    regenerating,
    loading,
    isPro,
    posthog,
    targetLanguage,
    presentPaywall,
    performRegenerate,
  ]);

  const saveKeyWord = useCallback(
    async (kw: SongLessonKeyWord) => {
      const term = kw.lemma || kw.surface;
      await saveVocab({
        term,
        surfaceForm: kw.surface,
        reading: kw.reading,
        phonetic: kw.phonetic,
        ipa: kw.ipa,
        partOfSpeech: kw.partOfSpeech,
        meaning: kw.meaning,
        nuance: lesson?.summary ?? "",
        isPhrase: false,
        targetLanguage,
        sourceLanguage: lesson?.sourceLanguage,
        songTitle: trackTitle,
        songArtist: artistName,
        lyricLine: kw.lyricLine,
      });
    },
    [
      saveVocab,
      lesson?.summary,
      lesson?.sourceLanguage,
      targetLanguage,
      trackTitle,
      artistName,
    ],
  );

  const handleSaveSingleKeyWord = useCallback(
    async (kw: SongLessonKeyWord) => {
      const term = kw.lemma || kw.surface;
      const key = `kw::${term}`;
      setSavingKey(key);
      try {
        await saveKeyWord(kw);
        posthog?.capture("Vocab_Saved", {
          source: "song_lesson",
          targetLanguage,
        });
      } catch (err: any) {
        if (err instanceof VocabLimitError) {
          posthog?.capture("Paywall_Hit", {
            reason: "vocab_limit_reached",
            targetLanguage,
          });
          Alert.alert("Vocab Bank Limit Reached", err.message, [
            { text: "Not Now", style: "cancel" },
            {
              text: "Unlock Encore",
              onPress: () => void handleUpgrade(false, "vocab"),
            },
          ]);
        } else {
          Alert.alert(
            "Save failed",
            err?.message ?? "Could not save this word right now.",
          );
        }
      } finally {
        setSavingKey(null);
      }
    },
    [saveKeyWord, posthog, targetLanguage, handleUpgrade],
  );

  const handleBatchSaveWords = useCallback(
    async (candidates: SongLessonKeyWord[], label: string) => {
      if (batchSaving) return;
      const unsaved = candidates.filter((kw) => {
        const term = kw.lemma || kw.surface;
        return !isWordSaved(term, targetLanguage) && !isWordKnown(term, targetLanguage);
      });
      if (unsaved.length === 0) return;

      setBatchSaving(true);
      try {
        const { savedCount, hitLimit } = await saveVocabBatch(
          unsaved.map((kw) => ({
            term: kw.lemma || kw.surface,
            surfaceForm: kw.surface,
            reading: kw.reading,
            phonetic: kw.phonetic,
            ipa: kw.ipa,
            partOfSpeech: kw.partOfSpeech,
            meaning: kw.meaning,
            nuance: lesson?.summary ?? "",
            isPhrase: false,
            targetLanguage,
            sourceLanguage: lesson?.sourceLanguage,
            songTitle: trackTitle,
            songArtist: artistName,
            lyricLine: kw.lyricLine,
          })),
        );

        if (savedCount > 0) {
          posthog?.capture("Vocab_Batch_Saved", {
            source: label,
            count: savedCount,
            targetLanguage,
          });
        }

        if (hitLimit) {
          const remaining = unsaved.length - savedCount;
          posthog?.capture("Paywall_Hit", {
            reason: "vocab_limit_reached",
            targetLanguage,
          });
          Alert.alert(
            "Free Vocab Cap Reached",
            savedCount > 0
              ? `Saved ${savedCount} ${savedCount === 1 ? "word" : "words"}. Free accounts cap at ${freeVocabLimit} words — unlock PolyTune Encore to save the remaining ${remaining}.`
              : `Free accounts can save up to ${freeVocabLimit} words. Unlock PolyTune Encore for unlimited vocabulary.`,
            [
              { text: "Not Now", style: "cancel" },
              {
                text: "Unlock Encore",
                onPress: () => void handleUpgrade(false, "vocab"),
              },
            ],
          );
        }
      } catch (err: any) {
        Alert.alert(
          "Save failed",
          err?.message ?? "Could not save words right now.",
        );
      } finally {
        setBatchSaving(false);
      }
    },
    [
      batchSaving,
      isWordSaved,
      isWordKnown,
      targetLanguage,
      saveVocabBatch,
      lesson?.summary,
      lesson?.sourceLanguage,
      trackTitle,
      artistName,
      posthog,
      freeVocabLimit,
      handleUpgrade,
    ],
  );

  const handleToggleKnown = useCallback(
    async (term: string) => {
      try {
        await toggleWordKnown(term, targetLanguage);
      } catch (err: any) {
        Alert.alert(
          "Update failed",
          err?.message ?? "Could not update word status.",
        );
      }
    },
    [toggleWordKnown, targetLanguage],
  );

  const unsavedKeyWords = useMemo(() => {
    if (!lesson) return [];
    return lesson.keyWords.filter((kw) => {
      const term = kw.lemma || kw.surface;
      return !isWordSaved(term, targetLanguage) && !isWordKnown(term, targetLanguage);
    });
  }, [lesson, isWordSaved, isWordKnown, targetLanguage]);

  const missedSavableKeyWords = useMemo(() => {
    if (!lesson || missedFocusTerms.length === 0) return [];
    const missedNorms = new Set(missedFocusTerms.map((t) => normalizeTerm(t)));
    return lesson.keyWords.filter((kw) => {
      const lemmaNorm = normalizeTerm(kw.lemma || kw.surface);
      const surfaceNorm = normalizeTerm(kw.surface);
      const matched = missedNorms.has(lemmaNorm) || missedNorms.has(surfaceNorm);
      if (!matched) return false;
      const term = kw.lemma || kw.surface;
      return !isWordSaved(term, targetLanguage);
    });
  }, [lesson, missedFocusTerms, isWordSaved, targetLanguage]);

  const currentQuestion = shuffledQuiz[questionIndex] ?? null;

  const handleSelectOption = useCallback(
    (optionIdx: number) => {
      if (!currentQuestion || selectedOption !== null) return;
      setSelectedOption(optionIdx);
      if (optionIdx === currentQuestion.correctIndex) {
        setScore((s) => s + 1);
      } else {
        missedQuestionIdsRef.current.add(currentQuestion.id);
        if (currentQuestion.focusTerm) {
          setMissedFocusTerms((prev) => [...prev, currentQuestion.focusTerm]);
        }
      }
    },
    [currentQuestion, selectedOption],
  );

  const handleNextQuestion = useCallback(() => {
    if (!lesson || shuffledQuiz.length === 0) return;
    if (questionIndex + 1 < shuffledQuiz.length) {
      setQuestionIndex((i) => i + 1);
      setSelectedOption(null);
      return;
    }

    setQuizCompleted(true);
    const total = shuffledQuiz.length;
    void recordSongQuizResult({
      trackTitle,
      artistName,
      targetLanguage,
      lesson,
      score,
      total,
    });
    posthog?.capture("Song_Quiz_Completed", {
      score,
      total,
      targetLanguage,
      difficulty: lesson.difficulty,
    });
  }, [
    lesson,
    shuffledQuiz.length,
    questionIndex,
    recordSongQuizResult,
    trackTitle,
    artistName,
    targetLanguage,
    score,
    posthog,
  ]);

  const handleRetakeQuiz = useCallback(() => {
    if (!lesson) return;
    resetQuizFromLesson(lesson);
  }, [lesson, resetQuizFromLesson]);

  const scorePercent = useMemo(() => {
    if (shuffledQuiz.length === 0) return 0;
    return Math.round((score / shuffledQuiz.length) * 100);
  }, [score, shuffledQuiz.length]);

  let regenNotice: string | null = null;
  if (isPro && regenQuotaInfo && regenQuotaInfo.limit > 0) {
    const isTrialRegen = regenQuotaInfo.isTrial ?? isTrialActive;
    const remaining = Math.max(0, regenQuotaInfo.limit - regenQuotaInfo.used);
    if (remaining <= 1) {
      regenNotice =
        remaining === 0
          ? isTrialRegen
            ? "No trial fresh lessons left today"
            : "No fresh lessons left today"
          : isTrialRegen
            ? "1 trial fresh lesson left today"
            : "1 fresh lesson left today";
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View
        className="justify-end flex-1 bg-black/80"
        style={{
          paddingHorizontal: 12,
          paddingTop: insets.top + 16,
          paddingBottom: Math.max(insets.bottom + 12, 20),
        }}
      >
        <Pressable className="flex-1" onPress={onClose} />

        <View
          className="w-full overflow-hidden border rounded-3xl border-mine-border bg-mine-card"
          style={{ maxHeight: "90%" }}
        >
          {/* Header */}
          <View className="px-5 pt-5 pb-3 border-b border-mine-border">
            <View className="flex-row items-center">
              <View
                className="items-center justify-center w-10 h-10 mr-3 rounded-full"
                style={{ backgroundColor: `${accentColor}22` }}
              >
                <MaterialCommunityIcons
                  name="school-outline"
                  size={20}
                  color={accentColor}
                />
              </View>

              <View className="flex-1 min-w-0 pr-2">
                <View className="flex-row flex-wrap items-center gap-1.5">
                  <Text className="text-base font-outfit-bold text-mine-white">
                    Song Lesson
                  </Text>
                  <View
                    className="px-2 py-0.5 rounded-md"
                    style={{ backgroundColor: `${accentColor}22` }}
                  >
                    <Text
                      className="text-[11px] font-outfit-bold"
                      style={{ color: accentColor }}
                    >
                      {langMeta.shortLabel}
                    </Text>
                  </View>
                  {lesson ? (
                    <View className="px-2 py-0.5 rounded-md bg-mine-bg border border-mine-border">
                      <Text className="text-[10px] font-outfit-bold text-mine-muted">
                        {LEARNER_LEVEL_META[activeLearnerLevel].label} ·{" "}
                        {lesson.cefrLevel}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text
                  className="text-xs font-sans text-mine-muted mt-0.5"
                  numberOfLines={1}
                >
                  {trackTitle} — {artistName}
                </Text>
              </View>

              {showPlaybackControl && onTogglePlayback ? (
                <TouchableOpacity
                  onPress={onTogglePlayback}
                  className="items-center justify-center mr-2 border rounded-full w-9 h-9 border-mine-border bg-mine-input"
                  accessibilityLabel={isPlaying ? "Pause song" : "Resume song"}
                >
                  <MaterialCommunityIcons
                    name={isPlaying ? "pause" : "play"}
                    size={18}
                    color="#FFFFFF"
                  />
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                onPress={onClose}
                className="items-center justify-center border rounded-full w-9 h-9 border-mine-border bg-mine-input"
                accessibilityLabel="Close Song Lesson"
              >
                <MaterialCommunityIcons name="close" size={18} color="#A1A1AA" />
              </TouchableOpacity>
            </View>

            {/* 2-tab switcher once lesson is ready */}
            {lesson ? (
              <View className="flex-row p-1 mt-3 border rounded-2xl border-mine-border bg-mine-bg">
                <TouchableOpacity
                  onPress={() => setActiveTab("briefing")}
                  activeOpacity={0.8}
                  className="flex-1 py-2 rounded-xl items-center"
                  style={
                    activeTab === "briefing"
                      ? { backgroundColor: `${accentColor}24` }
                      : undefined
                  }
                >
                  <Text
                    className="text-xs font-outfit-bold"
                    style={{
                      color: activeTab === "briefing" ? accentColor : "#A1A1AA",
                    }}
                  >
                    Briefing ({lesson.keyWords.length})
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setActiveTab("quiz")}
                  activeOpacity={0.8}
                  className="flex-1 py-2 rounded-xl items-center"
                  style={
                    activeTab === "quiz"
                      ? { backgroundColor: `${accentColor}24` }
                      : undefined
                  }
                >
                  <Text
                    className="text-xs font-outfit-bold"
                    style={{
                      color: activeTab === "quiz" ? accentColor : "#A1A1AA",
                    }}
                  >
                    Quiz ({shuffledQuiz.length})
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>

          <ScrollView
            contentContainerStyle={{ padding: 20, paddingBottom: 28 }}
            showsVerticalScrollIndicator={false}
          >
            {loading ? (
              <View className="items-center py-12">
                <ActivityIndicator size="large" color={accentColor} />
                <Text className="mt-3 text-sm font-sans text-mine-muted text-center">
                  Building your Song Lesson & Quiz in {langMeta.name}...
                </Text>
              </View>
            ) : quotaHit ? (
              <View className="items-center px-4 py-6 border rounded-2xl border-mine-border bg-mine-bg">
                <MaterialCommunityIcons
                  name="star-outline"
                  size={36}
                  color={accentColor}
                />
                <Text className="mt-3 text-lg text-center font-outfit-bold text-mine-white">
                  Weekly free Song Lessons used
                </Text>
                <Text className="mt-1.5 text-sm text-center font-sans text-mine-muted">
                  {errorMessage ??
                    "Free accounts include 2 new Song Lessons & Quizzes per week. Unlock PolyTune Encore for unlimited Song Lessons — already studied songs stay free to revisit."}
                </Text>
                <TouchableOpacity
                  onPress={() => void handleUpgrade(true, "song_lesson")}
                  disabled={isPaywallBusy}
                  className="px-6 py-3 mt-5 rounded-pill"
                  style={{
                    backgroundColor: accentColor,
                    opacity: isPaywallBusy ? 0.65 : 1,
                  }}
                >
                  <Text className="text-sm font-outfit-bold text-mine-bg">
                    {isPaywallBusy ? "Loading..." : "Unlock Encore"}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : errorMessage ? (
              <View className="items-center px-4 py-6 border rounded-2xl border-mine-border bg-mine-bg">
                <MaterialCommunityIcons
                  name="alert-circle-outline"
                  size={32}
                  color={lyricsMissing ? accentColor : "#F87171"}
                />
                <Text
                  className={`mt-2.5 text-sm text-center font-sans ${
                    lyricsMissing ? "text-mine-muted" : "text-red-400"
                  }`}
                >
                  {errorMessage}
                </Text>
                {!lyricsMissing ? (
                  <TouchableOpacity
                    onPress={() => setRetryCounter((c) => c + 1)}
                    className="px-5 py-2.5 mt-4 border rounded-pill border-mine-border bg-mine-input"
                  >
                    <Text className="text-sm font-outfit-semibold text-mine-white">
                      Try Again
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : lesson && activeTab === "briefing" ? (
              <>
                {/* Song Summary */}
                <View className="p-4 mb-5 border rounded-2xl border-mine-border bg-mine-bg">
                  <Text className="text-xs tracking-wider uppercase font-outfit-bold text-mine-muted">
                    Song Overview
                  </Text>
                  <Text className="mt-1.5 text-sm leading-6 font-sans text-mine-white">
                    {lesson.summary}
                  </Text>
                  {!isPro ? (
                    <Text className="mt-2.5 text-[11px] font-sans text-mine-dim">
                      Vocab Bank: {vocab.length}/{freeVocabLimit} saved · Marking words
                      “Known” never uses flashcard slots
                    </Text>
                  ) : null}
                </View>

                {/* Key Words Header */}
                <View className="flex-row items-center justify-between mb-2.5">
                  <Text className="text-xs tracking-wider uppercase font-outfit-bold text-mine-muted">
                    Key Vocabulary ({lesson.keyWords.length})
                  </Text>
                  {unsavedKeyWords.length > 0 ? (
                    <TouchableOpacity
                      onPress={() =>
                        void handleBatchSaveWords(unsavedKeyWords, "song_lesson_all")
                      }
                      disabled={batchSaving}
                      className="flex-row items-center px-2.5 py-1 border rounded-pill"
                      style={{
                        borderColor: `${accentColor}77`,
                        backgroundColor: `${accentColor}1C`,
                      }}
                    >
                      {batchSaving ? (
                        <ActivityIndicator size="small" color={accentColor} />
                      ) : (
                        <>
                          <MaterialCommunityIcons
                            name="bookmark-plus-outline"
                            size={13}
                            color={accentColor}
                          />
                          <Text
                            className="ml-1 text-[11px] font-outfit-bold"
                            style={{ color: accentColor }}
                          >
                            Save All ({unsavedKeyWords.length})
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  ) : null}
                </View>

                <View className="gap-2.5 mb-5">
                  {lesson.keyWords.map((kw, idx) => {
                    const term = kw.lemma || kw.surface;
                    const saved = isWordSaved(term, targetLanguage);
                    const known = isWordKnown(term, targetLanguage);
                    const busy = savingKey === `kw::${term}`;
                    const pron = formatPronunciationLines({
                      reading: kw.reading,
                      phonetic: kw.phonetic,
                      ipa: kw.ipa,
                    });

                    return (
                      <View
                        key={`${kw.surface}-${idx}`}
                        className="p-3.5 border rounded-2xl border-mine-border bg-mine-input"
                      >
                        <View className="flex-row items-start justify-between gap-2">
                          <View className="flex-1 min-w-0">
                            <View className="flex-row flex-wrap items-center gap-1.5">
                              <Text className="text-base font-outfit-bold text-mine-white">
                                {kw.surface}
                              </Text>
                              {kw.lemma && kw.lemma !== kw.surface ? (
                                <Text className="text-xs font-sans text-mine-muted">
                                  ({kw.lemma})
                                </Text>
                              ) : null}
                              {kw.partOfSpeech ? (
                                <View className="px-1.5 py-0.5 rounded bg-mine-bg">
                                  <Text className="text-[10px] font-outfit-semibold text-mine-muted">
                                    {kw.partOfSpeech}
                                  </Text>
                                </View>
                              ) : null}
                            </View>

                            {pron.phoneticLine ? (
                              <Text
                                className="mt-1 text-xs font-outfit-medium"
                                style={{ color: accentColor }}
                              >
                                {pron.phoneticLine}
                              </Text>
                            ) : null}
                            {pron.readingLine ? (
                              <Text className="mt-0.5 text-[11px] font-sans text-mine-muted">
                                {pron.readingLine}
                              </Text>
                            ) : null}

                            <Text className="mt-1.5 text-sm font-sans text-mine-white">
                              {kw.meaning}
                            </Text>
                            {kw.lyricLine ? (
                              <Text className="mt-1 text-xs italic font-sans text-mine-muted">
                                “{kw.lyricLine}”
                              </Text>
                            ) : null}
                          </View>
                        </View>

                        <View className="flex-row flex-wrap items-center justify-between gap-2 mt-3 pt-2.5 border-t border-mine-border/60">
                          <PronunciationPlayButtons
                            id={`sl-kw-${idx}-${kw.surface}`}
                            text={kw.surface || kw.lemma}
                            sourceLanguage={lesson.sourceLanguage}
                            contextText={kw.lyricLine}
                            pauseMusic={isPlaying}
                            size="sm"
                          />

                          <View className="flex-row items-center gap-2">
                            <TouchableOpacity
                              onPress={() => void handleToggleKnown(term)}
                              activeOpacity={0.78}
                              className="flex-row items-center px-2.5 py-1.5 border rounded-pill"
                              style={
                                known
                                  ? {
                                      borderColor: "#10B981",
                                      backgroundColor: "#10B98122",
                                    }
                                  : {
                                      borderColor: "#3F3F46",
                                      backgroundColor: "#1E1E1E",
                                    }
                              }
                            >
                              <MaterialCommunityIcons
                                name={known ? "check-decagram" : "check-circle-outline"}
                                size={14}
                                color={known ? "#10B981" : "#A1A1AA"}
                              />
                              <Text
                                className="ml-1 text-xs font-outfit-semibold"
                                style={{ color: known ? "#10B981" : "#A1A1AA" }}
                              >
                                {known ? "Known" : "I know this"}
                              </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              onPress={() => void handleSaveSingleKeyWord(kw)}
                              disabled={saved || busy}
                              activeOpacity={0.8}
                              className="flex-row items-center px-3 py-1.5 border rounded-pill"
                              style={{
                                borderColor: saved ? accentColor : `${accentColor}77`,
                                backgroundColor: saved
                                  ? `${accentColor}22`
                                  : "#121212",
                              }}
                            >
                              {busy ? (
                                <ActivityIndicator size="small" color={accentColor} />
                              ) : (
                                <>
                                  <MaterialCommunityIcons
                                    name={saved ? "check" : "plus"}
                                    size={14}
                                    color={saved ? accentColor : "#FFFFFF"}
                                  />
                                  <Text
                                    className="ml-1 text-xs font-outfit-semibold"
                                    style={{
                                      color: saved ? accentColor : "#FFFFFF",
                                    }}
                                  >
                                    {saved ? "Saved" : "Save"}
                                  </Text>
                                </>
                              )}
                            </TouchableOpacity>
                          </View>
                        </View>
                      </View>
                    );
                  })}
                </View>

                {/* Core Grammar Patterns */}
                <Text className="mb-2.5 text-xs tracking-wider uppercase font-outfit-bold text-mine-muted">
                  Core Grammar & Nuance
                </Text>
                <View className="gap-2.5 mb-6">
                  {lesson.grammarPatterns.map((gp, idx) => (
                    <View
                      key={`gp-${idx}`}
                      className="p-4 border rounded-2xl bg-mine-bg"
                      style={{ borderColor: `${accentColor}55` }}
                    >
                      <Text
                        className="text-sm font-outfit-bold"
                        style={{ color: accentColor }}
                      >
                        {gp.pattern}
                      </Text>
                      <Text className="mt-1.5 text-sm leading-5 font-sans text-mine-white">
                        {gp.explanation}
                      </Text>
                      {gp.exampleFromSong ? (
                        <View className="mt-2.5 pt-2.5 border-t border-mine-border/70">
                          <Text className="text-xs font-outfit-semibold text-mine-white">
                            “{gp.exampleFromSong}”
                          </Text>
                          {gp.exampleTranslation ? (
                            <Text className="mt-0.5 text-xs font-sans text-mine-muted">
                              {gp.exampleTranslation}
                            </Text>
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  ))}
                </View>

                {/* Jump to Quiz CTA */}
                <TouchableOpacity
                  onPress={() => setActiveTab("quiz")}
                  activeOpacity={0.85}
                  className="flex-row items-center justify-center py-4 rounded-2xl"
                  style={{ backgroundColor: accentColor }}
                >
                  <MaterialCommunityIcons
                    name="lightning-bolt"
                    size={18}
                    color="#121212"
                  />
                  <Text className="ml-1.5 text-sm font-outfit-bold text-[#121212]">
                    Start Quiz ({shuffledQuiz.length} Questions)
                  </Text>
                </TouchableOpacity>

                {canRegenerate ? (
                  <TouchableOpacity
                    onPress={() => void handlePressRegenerate()}
                    disabled={regenerating || isPaywallBusy}
                    activeOpacity={0.82}
                    className="flex-row items-center justify-center py-3.5 mt-3 border rounded-2xl border-mine-border bg-mine-input"
                    style={{
                      opacity: regenerating || isPaywallBusy ? 0.6 : 1,
                    }}
                  >
                    {regenerating ? (
                      <>
                        <ActivityIndicator size="small" color={accentColor} />
                        <Text className="ml-2 text-xs font-outfit-semibold text-mine-white">
                          Generating fresh lesson & quiz...
                        </Text>
                      </>
                    ) : (
                      <>
                        <MaterialCommunityIcons
                          name="creation"
                          size={16}
                          color={accentColor}
                        />
                        <Text className="ml-1.5 text-xs font-outfit-semibold text-mine-white">
                          New Lesson & Quiz
                        </Text>
                        {!isPro ? (
                          <View
                            className="flex-row items-center px-1.5 py-0.5 ml-2 rounded-md"
                            style={{ backgroundColor: `${accentColor}26` }}
                          >
                            <MaterialCommunityIcons
                              name="crown"
                              size={10}
                              color={accentColor}
                            />
                            <Text
                              className="ml-0.5 text-[10px] font-outfit-bold"
                              style={{ color: accentColor }}
                            >
                              ENCORE
                            </Text>
                          </View>
                        ) : null}
                      </>
                    )}
                  </TouchableOpacity>
                ) : (
                  <Text className="mt-3 text-xs text-center font-sans text-mine-dim">
                    Play this song in Now Playing to generate a fresh lesson
                  </Text>
                )}

                {regenNotice ? (
                  <Text className="mt-2 text-[11px] text-center font-sans text-mine-muted">
                    {regenNotice}
                  </Text>
                ) : null}

                {!isPro && quotaInfo ? (
                  <Text className="mt-4 text-xs text-center font-sans text-mine-muted">
                    Free new Song Lessons used this week: {quotaInfo.used}/
                    {quotaInfo.limit}
                  </Text>
                ) : null}
              </>
            ) : lesson && activeTab === "quiz" ? (
              quizCompleted ? (
                /* Quiz Summary View */
                <View className="items-center py-4">
                  <View
                    className="items-center justify-center w-20 h-20 border rounded-full"
                    style={{
                      backgroundColor: `${accentColor}1F`,
                      borderColor: accentColor,
                    }}
                  >
                    <MaterialCommunityIcons
                      name="trophy-outline"
                      size={40}
                      color={accentColor}
                    />
                  </View>

                  <Text className="mt-5 text-2xl text-center font-outfit-bold text-mine-white">
                    {scorePercent >= 80
                      ? "Nailed It!"
                      : scorePercent >= 60
                        ? "Great Progress!"
                        : "Nice Warm-Up!"}
                  </Text>
                  <Text className="mt-1.5 text-sm text-center font-sans text-mine-muted">
                    You scored {score} out of {shuffledQuiz.length} ({scorePercent}
                    %) on {trackTitle}.
                  </Text>

                  <View className="flex-row w-full gap-3 mt-6">
                    <View className="items-center flex-1 p-4 border rounded-2xl border-mine-border bg-mine-bg">
                      <MaterialCommunityIcons
                        name="check-decagram"
                        size={22}
                        color={accentColor}
                      />
                      <Text className="mt-2 text-xl font-outfit-bold text-mine-white">
                        {score}/{shuffledQuiz.length}
                      </Text>
                      <Text className="text-xs text-mine-muted">Score</Text>
                    </View>

                    <View className="items-center flex-1 p-4 border rounded-2xl border-mine-border bg-mine-bg">
                      <MaterialCommunityIcons
                        name="fire"
                        size={22}
                        color="#F97316"
                      />
                      <Text className="mt-2 text-xl font-outfit-bold text-mine-white">
                        {Math.max(1, stats.currentStreak)}
                      </Text>
                      <Text className="text-xs text-mine-muted">Day Streak</Text>
                    </View>
                  </View>

                  {missedSavableKeyWords.length > 0 ? (
                    <TouchableOpacity
                      onPress={() =>
                        void handleBatchSaveWords(
                          missedSavableKeyWords,
                          "quiz_missed_words",
                        )
                      }
                      disabled={batchSaving}
                      activeOpacity={0.85}
                      className="flex-row items-center justify-center w-full py-3.5 mt-5 border rounded-2xl"
                      style={{
                        borderColor: accentColor,
                        backgroundColor: `${accentColor}1E`,
                      }}
                    >
                      {batchSaving ? (
                        <ActivityIndicator size="small" color={accentColor} />
                      ) : (
                        <>
                          <MaterialCommunityIcons
                            name="bookmark-plus-outline"
                            size={18}
                            color={accentColor}
                          />
                          <Text
                            className="ml-2 text-sm font-outfit-bold"
                            style={{ color: accentColor }}
                          >
                            Save Missed Words to Deck (
                            {missedSavableKeyWords.length})
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  ) : null}

                  <View className="flex-row w-full gap-3 mt-5">
                    <TouchableOpacity
                      onPress={handleRetakeQuiz}
                      activeOpacity={0.8}
                      className="flex-row items-center justify-center flex-1 py-3.5 border rounded-2xl border-mine-border bg-mine-input"
                    >
                      <MaterialCommunityIcons
                        name="refresh"
                        size={17}
                        color="#FFFFFF"
                      />
                      <Text className="ml-1.5 text-sm font-outfit-semibold text-mine-white">
                        Retake
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={onClose}
                      activeOpacity={0.85}
                      className="items-center justify-center flex-1 py-3.5 rounded-2xl"
                      style={{ backgroundColor: accentColor }}
                    >
                      <Text className="text-sm font-outfit-bold text-[#121212]">
                        Done
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {canRegenerate ? (
                    <TouchableOpacity
                      onPress={() => void handlePressRegenerate()}
                      disabled={regenerating || isPaywallBusy}
                      activeOpacity={0.82}
                      className="flex-row items-center justify-center w-full py-3.5 mt-3 border rounded-2xl border-mine-border bg-mine-input"
                      style={{
                        opacity: regenerating || isPaywallBusy ? 0.6 : 1,
                      }}
                    >
                      {regenerating ? (
                        <>
                          <ActivityIndicator size="small" color={accentColor} />
                          <Text className="ml-2 text-xs font-outfit-semibold text-mine-white">
                            Generating fresh lesson & quiz...
                          </Text>
                        </>
                      ) : (
                        <>
                          <MaterialCommunityIcons
                            name="creation"
                            size={16}
                            color={accentColor}
                          />
                          <Text className="ml-1.5 text-xs font-outfit-semibold text-mine-white">
                            New Lesson & Quiz
                          </Text>
                          {!isPro ? (
                            <View
                              className="flex-row items-center px-1.5 py-0.5 ml-2 rounded-md"
                              style={{ backgroundColor: `${accentColor}26` }}
                            >
                              <MaterialCommunityIcons
                                name="crown"
                                size={10}
                                color={accentColor}
                              />
                              <Text
                                className="ml-0.5 text-[10px] font-outfit-bold"
                                style={{ color: accentColor }}
                              >
                                ENCORE
                              </Text>
                            </View>
                          ) : null}
                        </>
                      )}
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : currentQuestion ? (
                /* Active Quiz Question */
                <View>
                  <View className="flex-row items-center justify-between mb-2">
                    <Text className="text-xs font-outfit-bold text-mine-muted">
                      Question {questionIndex + 1} of {shuffledQuiz.length}
                    </Text>
                    <View className="px-2.5 py-0.5 rounded-full bg-mine-bg border border-mine-border">
                      <Text className="text-[11px] font-outfit-semibold text-mine-muted">
                        {currentQuestion.type === "cloze"
                          ? "Fill the Lyric"
                          : "Meaning & Nuance"}
                      </Text>
                    </View>
                  </View>

                  <View className="h-1.5 mb-5 overflow-hidden rounded-full bg-mine-bg">
                    <View
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.round(
                          ((questionIndex + (selectedOption !== null ? 1 : 0)) /
                            Math.max(1, shuffledQuiz.length)) *
                            100,
                        )}%`,
                        backgroundColor: accentColor,
                      }}
                    />
                  </View>

                  {/* Question Prompt Card */}
                  <View className="p-4 mb-4 border rounded-2xl border-mine-border bg-mine-bg">
                    <Text className="text-lg leading-7 font-outfit-bold text-mine-white">
                      {currentQuestion.type === "cloze"
                        ? renderClozePrompt(currentQuestion.prompt, accentColor)
                        : currentQuestion.prompt}
                    </Text>
                    {currentQuestion.lyricContext ? (
                      <View className="flex-row items-start gap-1.5 mt-3 pt-2.5 border-t border-mine-border/60">
                        <MaterialCommunityIcons
                          name="music-note"
                          size={14}
                          color={accentColor}
                        />
                        <Text className="flex-1 text-xs leading-5 font-sans text-mine-muted">
                          {currentQuestion.lyricContext}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {/* 4 Options */}
                  <View className="gap-2.5">
                    {currentQuestion.options.map((opt, idx) => {
                      const answered = selectedOption !== null;
                      const isCorrect = idx === currentQuestion.correctIndex;
                      const isPicked = idx === selectedOption;

                      let borderColor = "#3F3F46";
                      let backgroundColor = "#2A2A2A";
                      let textColor = "#FFFFFF";

                      if (answered) {
                        if (isCorrect) {
                          borderColor = "#10B981";
                          backgroundColor = "#10B98122";
                          textColor = "#6EE7B7";
                        } else if (isPicked) {
                          borderColor = "#EF4444";
                          backgroundColor = "#EF444422";
                          textColor = "#FCA5A5";
                        } else {
                          borderColor = "#2E2E33";
                          backgroundColor = "#1E1E1E";
                          textColor = "#71717A";
                        }
                      }

                      return (
                        <TouchableOpacity
                          key={`opt-${idx}`}
                          disabled={answered}
                          onPress={() => handleSelectOption(idx)}
                          activeOpacity={0.8}
                          className="flex-row items-center justify-between px-4 py-3.5 border rounded-2xl"
                          style={{ borderColor, backgroundColor }}
                        >
                          <Text
                            className="flex-1 text-sm font-outfit-semibold"
                            style={{ color: textColor }}
                          >
                            {opt}
                          </Text>
                          {answered && isCorrect ? (
                            <MaterialCommunityIcons
                              name="check-circle-outline"
                              size={18}
                              color="#10B981"
                            />
                          ) : answered && isPicked ? (
                            <MaterialCommunityIcons
                              name="close"
                              size={18}
                              color="#EF4444"
                            />
                          ) : null}
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {/* Feedback & Next */}
                  {selectedOption !== null ? (
                    <View className="mt-4">
                      <View
                        className="p-3.5 mb-4 border rounded-2xl bg-mine-bg"
                        style={{
                          borderColor:
                            selectedOption === currentQuestion.correctIndex
                              ? "#10B98166"
                              : "#EF444466",
                        }}
                      >
                        <Text
                          className="text-xs font-outfit-bold"
                          style={{
                            color:
                              selectedOption === currentQuestion.correctIndex
                                ? "#10B981"
                                : "#F87171",
                          }}
                        >
                          {selectedOption === currentQuestion.correctIndex
                            ? "Correct!"
                            : "Not quite — here's why:"}
                        </Text>
                        <Text className="mt-1 text-xs leading-5 font-sans text-mine-white">
                          {currentQuestion.explanation}
                        </Text>
                      </View>

                      <TouchableOpacity
                        onPress={handleNextQuestion}
                        activeOpacity={0.85}
                        className="flex-row items-center justify-center py-4 rounded-2xl"
                        style={{ backgroundColor: accentColor }}
                      >
                        <Text className="text-sm font-outfit-bold text-[#121212]">
                          {questionIndex + 1 < shuffledQuiz.length
                            ? "Next Question"
                            : "See Results"}
                        </Text>
                        <MaterialCommunityIcons
                          name="chevron-right"
                          size={18}
                          color="#121212"
                        />
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </View>
              ) : null
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
