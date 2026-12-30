import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { showAppAlert } from "../../utils/appAlert";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useLearning } from "../../hooks/useLearning";
import { usePreferences } from "../../hooks/usePreferences";
import { useTheme } from "../../hooks/useTheme";
import { usePurchases } from "../../hooks/usePurchases";
import {
  getTargetLanguageMeta,
  type TargetLanguageCode,
} from "../../constants/languages";
import {
  getSourceLanguageDisplay,
  LEARNER_LEVEL_META,
  resolveVocabSourceLanguage,
} from "../../utils/learnerLevel";
import { formatInterval, isCardDue, isCardFsrsMastered } from "../../utils/fsrs";
import {
  buildCanonicalSongKey,
  computeSongMasteryFromKeyWords,
  formatPronunciationLines,
  isVocabItemKnown,
} from "../../utils/songMastery";
import { FlashcardReviewModal } from "../../components/learn/FlashcardReviewModal";
import { LearningRecapModal } from "../../components/learn/LearningRecapModal";
import { PronunciationPlayButtons } from "../../components/learn/PronunciationPlayButtons";
import { StudyReminderModal } from "../../components/settings/StudyReminderModal";
import { SpeechService } from "../../services/speechService";
import {
  SongLessonModal,
  type SongLessonSnapshot,
} from "../../components/now-playing/SongLessonModal";
import type {
  SrsRating,
  UserSongProgress,
  VocabItem,
} from "../../types/learning";

type StudiedSongCardModel = {
  songKey: string;
  trackTitle: string;
  artistName: string;
  targetLanguage: TargetLanguageCode;
  hasLesson: boolean;
  difficultyLabel: string;
  cefrLevel: string;
  knownCount: number;
  learningCount: number;
  totalTracked: number;
  masteryPercent: number;
  bestQuizScore: number;
  quizTotal: number;
  quizAttempts: number;
  progressRow: UserSongProgress | null;
};

function getDueBadge(
  item: VocabItem,
  nowMs: number,
): {
  label: string;
  tone: "due" | "known" | "later";
} {
  if (isVocabItemKnown(item)) {
    return { label: "Known", tone: "known" };
  }
  const dueMs = Date.parse(item.dueAt);
  if (!Number.isFinite(dueMs) || dueMs <= nowMs) {
    return { label: "Due", tone: "due" };
  }
  const remainingMs = Math.max(0, dueMs - nowMs);
  return { label: `in ${formatInterval(remainingMs)}`, tone: "later" };
}

type VocabCardRowProps = {
  item: VocabItem;
  isExpanded: boolean;
  accentColor: string;
  nowMs: number;
  onToggleExpand: (id: string) => void;
  onDelete: (item: VocabItem) => void;
  onToggleKnown: (item: VocabItem) => void;
};

const VocabCardRow = React.memo(function VocabCardRow({
  item,
  isExpanded,
  accentColor,
  nowMs,
  onToggleExpand,
  onDelete,
  onToggleKnown,
}: VocabCardRowProps) {
  const { colors } = useTheme();
  const langMeta = getTargetLanguageMeta(item.targetLanguage);
  const sourceCode = resolveVocabSourceLanguage(item);
  const sourceDisplay = sourceCode ? getSourceLanguageDisplay(sourceCode) : null;
  const badge = getDueBadge(item, nowMs);
  const fsrsMastered = isCardFsrsMastered(item);
  const pron = formatPronunciationLines({
    reading: item.reading,
    phonetic: item.phonetic,
    ipa: item.ipa,
  });

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={() => onToggleExpand(item.id)}
      className="mb-3 rounded-2xl border border-mine-border bg-mine-surface p-4"
    >
      <View className="flex-row items-start justify-between gap-3">
        <View className="flex-1">
          <View className="flex-row flex-wrap items-baseline gap-2">
            <Text className="text-lg font-outfit-bold text-mine-white">
              {item.term}
            </Text>
            {pron.readingLine ? (
              <Text className="text-xs font-sans text-mine-muted">
                {pron.readingLine}
              </Text>
            ) : null}
          </View>
          {pron.phoneticLine ? (
            <Text
              className="mt-0.5 text-xs font-outfit-medium"
              style={{ color: accentColor }}
            >
              {pron.phoneticLine}
            </Text>
          ) : null}
          <Text className="mt-1 text-sm leading-5 text-mine-white">
            {item.meaning}
          </Text>
        </View>

        <View className="flex-row items-center gap-2">
          <View
            className="flex-row items-center gap-1 rounded-full px-2.5 py-1"
            style={
              badge.tone === "known"
                ? { backgroundColor: "#10B98124" }
                : badge.tone === "due"
                  ? { backgroundColor: `${accentColor}26` }
                  : { backgroundColor: colors.card }
            }
          >
            {badge.tone === "known" ? (
              <MaterialCommunityIcons
                name="check-decagram"
                size={12}
                color="#10B981"
              />
            ) : null}
            <Text
              className="text-[11px] font-outfit-bold"
              style={{
                color:
                  badge.tone === "known"
                    ? "#10B981"
                    : badge.tone === "due"
                      ? accentColor
                      : "#A1A1AA",
              }}
            >
              {badge.label}
            </Text>
          </View>

          <TouchableOpacity
            onPress={() => onDelete(item)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            className="h-8 w-8 items-center justify-center rounded-full bg-mine-card"
            accessibilityLabel={`Delete ${item.term}`}
          >
            <MaterialCommunityIcons
              name="trash-can-outline"
              size={16}
              color="#A1A1AA"
            />
          </TouchableOpacity>
        </View>
      </View>

      {/* Compact meta footer */}
      <View className="mt-3 flex-row flex-wrap items-center gap-2">
        <View className="rounded-md bg-mine-card px-2 py-0.5">
          <Text className="text-[11px] font-outfit-semibold text-mine-muted">
            {sourceDisplay && sourceDisplay.code !== item.targetLanguage
              ? `${sourceDisplay.shortLabel} → ${langMeta.shortLabel}`
              : langMeta.shortLabel}
          </Text>
        </View>
        {item.isPhrase ? (
          <View className="rounded-md bg-mine-card px-2 py-0.5">
            <Text className="text-[11px] font-outfit-medium text-mine-muted">
              Line
            </Text>
          </View>
        ) : item.partOfSpeech ? (
          <View className="rounded-md bg-mine-card px-2 py-0.5">
            <Text className="text-[11px] font-outfit-medium text-mine-muted">
              {item.partOfSpeech}
            </Text>
          </View>
        ) : null}
        <View className="flex-1 flex-row items-center gap-1">
          <MaterialCommunityIcons
            name="music-note"
            size={12}
            color="#71717A"
          />
          <Text numberOfLines={1} className="flex-1 text-xs text-mine-dim">
            {item.songTitle} — {item.songArtist}
          </Text>
        </View>
        <MaterialCommunityIcons
          name={isExpanded ? "chevron-up" : "chevron-down"}
          size={16}
          color="#71717A"
        />
      </View>

      {/* Expanded lyric, pronunciation, nuance & manual Known toggle */}
      {isExpanded ? (
        <View className="mt-3 border-t border-mine-border pt-3 gap-2.5">
          <View className="flex-row items-center justify-between">
            <Text className="text-[10px] tracking-widest font-outfit-bold text-mine-dim">
              PRONUNCIATION
            </Text>
            <PronunciationPlayButtons
              id={`vb-${item.id}`}
              text={item.isPhrase ? item.lyricLine : item.term}
              contextText={item.lyricLine}
              pauseMusic
              size="sm"
            />
          </View>

          {item.lyricLine ? (
            <View>
              <Text className="text-[10px] tracking-widest font-outfit-bold text-mine-dim">
                LYRIC CONTEXT
              </Text>
              <Text className="mt-1 text-sm font-outfit-medium text-mine-white">
                {item.lyricLine}
              </Text>
              {item.lyricRomanised ? (
                <Text className="mt-0.5 text-xs text-mine-muted">
                  {item.lyricRomanised}
                </Text>
              ) : null}
              {item.lyricTranslation &&
              item.lyricTranslation !== item.meaning ? (
                <Text className="mt-1 text-xs text-mine-muted">
                  “{item.lyricTranslation}”
                </Text>
              ) : null}
            </View>
          ) : null}

          {item.nuance ? (
            <View>
              <Text className="text-[10px] tracking-widest font-outfit-bold text-mine-dim">
                GRAMMAR & NUANCE
              </Text>
              <Text className="mt-1 text-xs leading-5 text-mine-muted">
                {item.nuance}
              </Text>
            </View>
          ) : null}

          <View className="flex-row items-center justify-between pt-2 border-t border-mine-border/60">
            <Text className="text-[11px] text-mine-dim flex-1 pr-2">
              {item.manuallyKnown
                ? "Marked Known · Paused from Due reviews"
                : fsrsMastered
                  ? `Mastered via FSRS · ${item.reps} reviews`
                  : `State: ${item.srsState} · Reviews: ${item.reps}`}
            </Text>

            <TouchableOpacity
              onPress={() => onToggleKnown(item)}
              activeOpacity={0.8}
              className="flex-row items-center px-3 py-1.5 border rounded-pill"
              style={
                item.manuallyKnown
                  ? {
                      borderColor: "#10B981",
                      backgroundColor: "#10B98122",
                    }
                  : {
                      borderColor: colors.border,
                      backgroundColor: colors.card,
                    }
              }
            >
              <MaterialCommunityIcons
                name={item.manuallyKnown ? "refresh" : "check-circle-outline"}
                size={13}
                color={item.manuallyKnown ? "#10B981" : colors.text}
              />
              <Text
                className="ml-1 text-xs font-outfit-semibold"
                style={{
                  color: item.manuallyKnown ? "#10B981" : colors.text,
                }}
              >
                {item.manuallyKnown ? "Resume Learning" : "Mark Known"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </TouchableOpacity>
  );
});

type SongCardRowProps = {
  item: StudiedSongCardModel;
  accentColor: string;
  onOpenLesson: (song: StudiedSongCardModel, tab: "briefing" | "quiz") => void;
};

const SongCardRow = React.memo(function SongCardRow({
  item,
  accentColor,
  onOpenLesson,
}: SongCardRowProps) {
  const { colors } = useTheme();
  const langMeta = getTargetLanguageMeta(item.targetLanguage);
  const quizPct =
    item.quizTotal > 0
      ? Math.round((item.bestQuizScore / item.quizTotal) * 100)
      : 0;

  return (
    <View className="mb-3 rounded-2xl border border-mine-border bg-mine-surface p-4">
      <View className="flex-row items-start justify-between gap-2">
        <View className="flex-1 min-w-0">
          <Text
            className="text-base font-outfit-bold text-mine-white"
            numberOfLines={1}
          >
            {item.trackTitle}
          </Text>
          <Text
            className="text-xs font-sans text-mine-muted mt-0.5"
            numberOfLines={1}
          >
            {item.artistName}
          </Text>
        </View>

        <View className="flex-row items-center gap-1.5">
          <View
            className="rounded-md px-2 py-0.5"
            style={{ backgroundColor: `${accentColor}22` }}
          >
            <Text
              className="text-[11px] font-outfit-bold"
              style={{ color: accentColor }}
            >
              {langMeta.shortLabel}
            </Text>
          </View>
          {item.progressRow?.learnerLevel || item.cefrLevel ? (
            <View className="rounded-md bg-mine-card border border-mine-border px-2 py-0.5">
              <Text className="text-[10px] font-outfit-bold text-mine-muted">
                {[
                  item.progressRow?.learnerLevel
                    ? LEARNER_LEVEL_META[item.progressRow.learnerLevel].label
                    : "",
                  item.cefrLevel,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      {/* Mastery progress bar */}
      <View className="mt-3.5">
        <View className="flex-row items-center justify-between mb-1.5">
          <Text className="text-xs font-outfit-semibold text-mine-white">
            {item.masteryPercent}% Mastered
          </Text>
          <Text className="text-xs font-sans text-mine-muted">
            {item.knownCount}/{item.totalTracked}{" "}
            {item.hasLesson ? "key words known" : "saved words known"}
          </Text>
        </View>
        <View className="h-2 overflow-hidden rounded-full bg-mine-card">
          <View
            className="h-full rounded-full"
            style={{
              width: `${Math.min(100, Math.max(0, item.masteryPercent))}%`,
              backgroundColor:
                item.masteryPercent >= 80 ? "#10B981" : accentColor,
            }}
          />
        </View>
      </View>

      {/* Quiz score + actions */}
      {item.hasLesson ? (
        <View className="mt-3.5 pt-3 border-t border-mine-border/70 flex-row items-center justify-between gap-2">
          <View className="flex-row items-center gap-1.5 flex-1">
            <MaterialCommunityIcons
              name="trophy-outline"
              size={15}
              color={item.quizAttempts > 0 ? accentColor : "#71717A"}
            />
            <Text
              className="text-xs font-outfit-medium text-mine-muted"
              numberOfLines={1}
            >
              {item.quizAttempts > 0
                ? `Best Quiz: ${item.bestQuizScore}/${item.quizTotal} (${quizPct}%)`
                : "Quiz not taken yet"}
            </Text>
          </View>

          <View className="flex-row items-center gap-2">
            <TouchableOpacity
              onPress={() => onOpenLesson(item, "briefing")}
              activeOpacity={0.8}
              className="px-3 py-1.5 border rounded-pill border-mine-border bg-mine-card"
            >
              <Text className="text-xs font-outfit-semibold text-mine-white">
                Lesson
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => onOpenLesson(item, "quiz")}
              activeOpacity={0.85}
              className="px-3 py-1.5 rounded-pill"
              style={{ backgroundColor: accentColor }}
            >
              <Text
                className="text-xs font-outfit-bold"
                style={{ color: colors.onAccent }}
              >
                {item.quizAttempts > 0 ? "Retake Quiz" : "Take Quiz"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <View className="mt-3 pt-2.5 border-t border-mine-border/60 flex-row items-center gap-1.5">
          <MaterialCommunityIcons
            name="school-outline"
            size={14}
            color="#71717A"
          />
          <Text className="text-xs font-sans text-mine-dim flex-1">
            Play this song to unlock its full Song Lesson & Quiz
          </Text>
        </View>
      )}
    </View>
  );
});

export default function LearnScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const posthog = usePostHog();
  const { accentColor, colors } = useTheme();
  const { studyReminder, dismissReminderPrompt } = usePreferences();
  const { isPro, isPaidPro, isTrialActive, presentPaywall } = usePurchases();
  const {
    vocab,
    knownWords,
    songProgress,
    dueCards,
    dueCount,
    totalKnownCount,
    wordMasteryIndex,
    stats,
    isLoading,
    freeVocabLimit,
    toggleWordKnown,
    deleteVocab,
    submitReview,
    refresh,
  } = useLearning();

  const [activeSection, setActiveSection] = useState<"vocab" | "songs">("vocab");
  const [selectedLang, setSelectedLang] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [reviewModalVisible, setReviewModalVisible] = useState(false);
  const [reviewCards, setReviewCards] = useState<VocabItem[]>([]);
  const [isPracticeAll, setIsPracticeAll] = useState(false);
  const [lessonModalSnapshot, setLessonModalSnapshot] =
    useState<SongLessonSnapshot | null>(null);
  const [lessonModalTab, setLessonModalTab] = useState<"briefing" | "quiz">(
    "briefing",
  );
  const [showRecapModal, setShowRecapModal] = useState(false);
  const [showReminderModal, setShowReminderModal] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [paywallBusy, setPaywallBusy] = useState(false);

  const availableLanguages = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of vocab) {
      const sourceCode = resolveVocabSourceLanguage(item) || "other";
      counts.set(sourceCode, (counts.get(sourceCode) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([code, count]) => ({
        ...getSourceLanguageDisplay(code),
        code,
        count,
      }))
      .sort((a, b) => {
        if (a.code === "other") return 1;
        if (b.code === "other") return -1;
        return b.count - a.count;
      });
  }, [vocab]);

  useEffect(() => {
    if (
      selectedLang !== "all" &&
      !availableLanguages.some((l) => l.code === selectedLang)
    ) {
      setSelectedLang("all");
    }
  }, [availableLanguages, selectedLang]);

  useEffect(() => {
    return () => {
      void SpeechService.stop();
    };
  }, []);

  const filteredVocab = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return vocab.filter((item) => {
      if (selectedLang !== "all") {
        const itemSource = resolveVocabSourceLanguage(item) || "other";
        if (itemSource !== selectedLang) return false;
      }
      if (!q) return true;
      return (
        item.term.toLowerCase().includes(q) ||
        item.surfaceForm.toLowerCase().includes(q) ||
        item.reading.toLowerCase().includes(q) ||
        item.phonetic.toLowerCase().includes(q) ||
        item.ipa.toLowerCase().includes(q) ||
        item.meaning.toLowerCase().includes(q) ||
        item.songTitle.toLowerCase().includes(q) ||
        item.songArtist.toLowerCase().includes(q) ||
        item.lyricLine.toLowerCase().includes(q)
      );
    });
  }, [vocab, selectedLang, searchQuery]);

  const studiedSongs = useMemo<StudiedSongCardModel[]>(() => {
    const models: StudiedSongCardModel[] = [];
    const seenKeys = new Set<string>();

    // 1. Songs with unlocked Song Lessons / Quizzes (full Mastery + Lesson/Quiz actions)
    for (const p of songProgress) {
      seenKeys.add(p.songKey);
      const breakdown = computeSongMasteryFromKeyWords(
        p.keyWordTerms,
        p.targetLanguage,
        vocab,
        knownWords,
        wordMasteryIndex,
      );
      const activeLevelScore = p.levelScores?.[p.learnerLevel];
      models.push({
        songKey: p.songKey,
        trackTitle: p.trackTitle,
        artistName: p.artistName,
        targetLanguage: p.targetLanguage,
        hasLesson: true,
        difficultyLabel: p.difficultyLabel,
        cefrLevel: p.cefrLevel,
        knownCount: breakdown.knownCount,
        learningCount: breakdown.learningCount,
        totalTracked: breakdown.totalKeyWords,
        masteryPercent: breakdown.masteryPercent,
        bestQuizScore: activeLevelScore?.bestScore ?? p.bestQuizScore,
        quizTotal: activeLevelScore?.quizTotal ?? p.quizTotal,
        quizAttempts: activeLevelScore?.attempts ?? p.quizAttempts,
        progressRow: p,
      });
    }

    // 2. Songs from Phase 1 Deep Dive that have saved vocab cards but no Song Lesson yet
    const vocabBySong = new Map<
      string,
      {
        trackTitle: string;
        artistName: string;
        targetLanguage: TargetLanguageCode;
        items: VocabItem[];
      }
    >();
    for (const item of vocab) {
      if (!item.songTitle) continue;
      const key = buildCanonicalSongKey(
        item.songTitle,
        item.songArtist || "Unknown Artist",
        item.targetLanguage,
      );
      if (seenKeys.has(key)) continue;
      const bucket = vocabBySong.get(key) ?? {
        trackTitle: item.songTitle,
        artistName: item.songArtist || "Unknown Artist",
        targetLanguage: item.targetLanguage,
        items: [],
      };
      bucket.items.push(item);
      vocabBySong.set(key, bucket);
    }

    for (const [songKey, bucket] of vocabBySong.entries()) {
      const knownCount = bucket.items.filter((v) => isVocabItemKnown(v)).length;
      const totalTracked = bucket.items.length;
      models.push({
        songKey,
        trackTitle: bucket.trackTitle,
        artistName: bucket.artistName,
        targetLanguage: bucket.targetLanguage,
        hasLesson: false,
        difficultyLabel: "",
        cefrLevel: "",
        knownCount,
        learningCount: totalTracked - knownCount,
        totalTracked,
        masteryPercent:
          totalTracked > 0 ? Math.round((knownCount / totalTracked) * 100) : 0,
        bestQuizScore: 0,
        quizTotal: 0,
        quizAttempts: 0,
        progressRow: null,
      });
    }

    return models;
  }, [songProgress, vocab, knownWords, wordMasteryIndex]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);

  const handleOpenPaywall = useCallback(
    async (feature: "general" | "vocab" | "pronunciation" = "general") => {
      if (paywallBusy) return;
      setPaywallBusy(true);
      try {
        await presentPaywall({ feature });
      } catch (err: any) {
        showAppAlert(
          "Upgrade unavailable",
          err?.message ??
            "Subscriptions are not configured on this build yet. Please try again later.",
        );
      } finally {
        setPaywallBusy(false);
      }
    },
    [paywallBusy, presentPaywall],
  );

  const handleStartDueReview = useCallback(() => {
    if (dueCards.length === 0) return;
    posthog?.capture("srs_review_started", {
      mode: "due",
      card_count: dueCards.length,
    });
    setIsPracticeAll(false);
    setReviewCards(dueCards);
    setReviewModalVisible(true);
  }, [dueCards, posthog]);

  const handleStartPracticeAll = useCallback(() => {
    const activeCards = vocab.filter((v) => !v.manuallyKnown);
    const deck = activeCards.length > 0 ? activeCards : vocab;
    if (deck.length === 0) return;
    posthog?.capture("srs_review_started", {
      mode: "practice_all",
      card_count: deck.length,
    });
    setIsPracticeAll(true);
    setReviewCards(deck);
    setReviewModalVisible(true);
  }, [vocab, posthog]);

  const handleRateCard = useCallback(
    async (card: VocabItem, rating: SrsRating) => {
      await submitReview(card.id, rating);
      posthog?.capture("srs_card_rated", {
        rating,
        srs_state: card.srsState,
        is_phrase: card.isPhrase,
        target_language: card.targetLanguage,
      });
    },
    [posthog, submitReview],
  );

  const handleToggleKnownVocab = useCallback(
    async (item: VocabItem) => {
      try {
        await toggleWordKnown(item.term, item.targetLanguage);
      } catch (err: any) {
        showAppAlert(
          "Update failed",
          err?.message ?? "Could not update word status right now.",
        );
      }
    },
    [toggleWordKnown],
  );

  const handleOpenSongLesson = useCallback(
    (song: StudiedSongCardModel, tab: "briefing" | "quiz") => {
      setLessonModalTab(tab);
      setLessonModalSnapshot({
        trackTitle: song.trackTitle,
        artistName: song.artistName,
        targetLanguage: song.targetLanguage,
        learnerLevel: song.progressRow?.learnerLevel,
      });
    },
    [],
  );

  const confirmDelete = useCallback(
    (item: VocabItem) => {
      showAppAlert(
        "Remove from Vocab Bank?",
        `Delete "${item.term}" and its spaced repetition history?`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete",
            style: "destructive",
            onPress: () => {
              void deleteVocab(item.id);
              posthog?.capture("vocab_deleted", {
                target_language: item.targetLanguage,
                is_phrase: item.isPhrase,
              });
            },
          },
        ],
      );
    },
    [deleteVocab, posthog],
  );

  const nowMs = useMemo(() => Date.now(), [vocab]);

  const handleToggleExpand = useCallback((id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  }, []);

  const showFreeLimitBanner = !isPro && vocab.length >= freeVocabLimit - 5;

  const renderVocabItem = useCallback(
    ({ item }: { item: VocabItem }) => (
      <VocabCardRow
        item={item}
        isExpanded={expandedId === item.id}
        accentColor={accentColor}
        nowMs={nowMs}
        onToggleExpand={handleToggleExpand}
        onDelete={confirmDelete}
        onToggleKnown={handleToggleKnownVocab}
      />
    ),
    [
      accentColor,
      confirmDelete,
      expandedId,
      handleToggleExpand,
      handleToggleKnownVocab,
      nowMs,
    ],
  );

  const renderSongItem = useCallback(
    ({ item }: { item: StudiedSongCardModel }) => (
      <SongCardRow
        item={item}
        accentColor={accentColor}
        onOpenLesson={handleOpenSongLesson}
      />
    ),
    [accentColor, handleOpenSongLesson],
  );

  const listHeader = useMemo(
    () => (
      <View>
        {/* Title row */}
        <View className="flex-row items-center justify-between">
          <Text
            className="text-[28px] font-outfit-bold"
            style={{ color: accentColor }}
          >
            Learn
          </Text>

          <View className="flex-row items-center gap-2">
            <TouchableOpacity
              onPress={() => setShowRecapModal(true)}
              activeOpacity={0.8}
              className="flex-row items-center gap-1 rounded-full border border-mine-border bg-mine-surface px-3 py-1.5"
              accessibilityLabel="Share your Learning Recap"
            >
              <MaterialCommunityIcons
                name="share-variant-outline"
                size={14}
                color={accentColor}
              />
              <Text className="text-xs font-outfit-semibold text-mine-white">
                Recap
              </Text>
            </TouchableOpacity>

            {isPaidPro ? (
              <View
                className="flex-row items-center gap-1 rounded-full px-3 py-1"
                style={{ backgroundColor: `${accentColor}24` }}
              >
                <MaterialCommunityIcons
                  name="crown-outline"
                  size={14}
                  color={accentColor}
                />
                <Text
                  className="text-xs font-outfit-bold"
                  style={{ color: accentColor }}
                >
                  ENCORE
                </Text>
              </View>
            ) : isTrialActive ? (
              <TouchableOpacity
                onPress={() => void handleOpenPaywall("general")}
                disabled={paywallBusy}
                activeOpacity={0.8}
                className="flex-row items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5"
              >
                <MaterialCommunityIcons
                  name="crown-outline"
                  size={14}
                  color="#34D399"
                />
                <Text className="text-xs font-outfit-bold text-emerald-400">
                  TRIAL
                </Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={() => void handleOpenPaywall("general")}
                disabled={paywallBusy}
                activeOpacity={0.8}
                className="flex-row items-center gap-1 rounded-full border border-mine-border bg-mine-surface px-3 py-1.5"
              >
                <MaterialCommunityIcons
                  name="crown-outline"
                  size={14}
                  color={accentColor}
                />
                <Text className="text-xs font-outfit-semibold text-mine-white">
                  {paywallBusy ? "Opening..." : "Go Encore"}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        <Text className="mt-1.5 text-sm leading-5 font-outfit-medium text-mine-muted">
          Turn every song you love into lasting vocabulary & mastery.
        </Text>

        {/* Known + Songs quick strip */}
        {totalKnownCount > 0 || studiedSongs.length > 0 ? (
          <View className="mt-3 flex-row flex-wrap items-center gap-2">
            <View
              className="flex-row items-center gap-1.5 rounded-full px-3 py-1 border"
              style={{
                borderColor: "#10B98155",
                backgroundColor: "#10B98116",
              }}
            >
              <MaterialCommunityIcons
                name="check-decagram"
                size={13}
                color="#10B981"
              />
              <Text className="text-xs font-outfit-semibold text-emerald-400">
                {totalKnownCount} Known{" "}
                {totalKnownCount === 1 ? "Word" : "Words"}
              </Text>
            </View>
            <View className="flex-row items-center gap-1.5 rounded-full px-3 py-1 border border-mine-border bg-mine-surface">
              <MaterialCommunityIcons
                name="school-outline"
                size={13}
                color={accentColor}
              />
              <Text className="text-xs font-outfit-semibold text-mine-white">
                {songProgress.length}{" "}
                {songProgress.length === 1 ? "Lesson" : "Lessons"} Studied
              </Text>
            </View>
          </View>
        ) : null}

        {/* Stats summary bar */}
        <View className="mt-4 flex-row gap-3">
          <View className="flex-1 items-center rounded-2xl border border-mine-border bg-mine-surface py-3.5 px-2">
            <MaterialCommunityIcons
              name="fire"
              size={20}
              color={stats.currentStreak > 0 ? "#F97316" : "#71717A"}
            />
            <Text className="mt-1.5 text-xl font-outfit-bold text-mine-white">
              {stats.currentStreak}
            </Text>
            <Text className="text-[11px] text-mine-muted">Day Streak</Text>
          </View>

          <View className="flex-1 items-center rounded-2xl border border-mine-border bg-mine-surface py-3.5 px-2">
            <MaterialCommunityIcons
              name="cards-outline"
              size={20}
              color={dueCount > 0 ? accentColor : "#71717A"}
            />
            <Text className="mt-1.5 text-xl font-outfit-bold text-mine-white">
              {dueCount}
            </Text>
            <Text className="text-[11px] text-mine-muted">Due Today</Text>
          </View>

          <View className="flex-1 items-center rounded-2xl border border-mine-border bg-mine-surface py-3.5 px-2">
            <MaterialCommunityIcons
              name="bookmark-outline"
              size={20}
              color="#E4E4E7"
            />
            <Text className="mt-1.5 text-xl font-outfit-bold text-mine-white">
              {isPro ? vocab.length : `${vocab.length}/${freeVocabLimit}`}
            </Text>
            <Text className="text-[11px] text-mine-muted">
              {isPro ? "Saved" : "Free Cards"}
            </Text>
          </View>
        </View>

        {/* One-time dismissible Study Reminders opt-in banner once >= 3 words saved */}
        {vocab.length >= 3 &&
        !studyReminder.enabled &&
        !studyReminder.promptDismissed ? (
          <View className="mt-3 flex-row items-center justify-between rounded-2xl border border-mine-border bg-mine-surface px-4 py-3">
            <View className="flex-row items-center flex-1 pr-2">
              <View
                className="items-center justify-center w-8 h-8 mr-2.5 rounded-full"
                style={{ backgroundColor: `${accentColor}20` }}
              >
                <MaterialCommunityIcons
                  name="bell-ring-outline"
                  size={16}
                  color={accentColor}
                />
              </View>
              <View className="flex-1">
                <Text className="text-xs font-outfit-bold text-mine-white">
                  Stay consistent with gentle nudges
                </Text>
                <Text className="mt-0.5 text-[11px] text-mine-muted">
                  Only reminds you when flashcards are due or your streak is at risk.
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={() => setShowReminderModal(true)}
              activeOpacity={0.82}
              className="px-3 py-1.5 rounded-pill mr-1.5"
              style={{ backgroundColor: `${accentColor}24` }}
            >
              <Text
                className="text-xs font-outfit-bold"
                style={{ color: accentColor }}
              >
                Set Time
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={dismissReminderPrompt}
              hitSlop={8}
              accessibilityLabel="Dismiss study reminder prompt"
            >
              <MaterialCommunityIcons name="close" size={16} color="#71717A" />
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Free vocab cap nudge */}
        {showFreeLimitBanner ? (
          <TouchableOpacity
            onPress={() => void handleOpenPaywall("vocab")}
            disabled={paywallBusy}
            activeOpacity={0.85}
            className="mt-3 flex-row items-center justify-between rounded-2xl border px-4 py-3"
            style={{
              borderColor: `${accentColor}66`,
              backgroundColor: `${accentColor}16`,
            }}
          >
            <View className="flex-1 pr-3">
              <Text className="text-xs font-outfit-bold text-mine-white">
                {vocab.length >= freeVocabLimit
                  ? `You've reached the ${freeVocabLimit}-word free limit`
                  : `${freeVocabLimit - vocab.length} free vocab ${
                      freeVocabLimit - vocab.length === 1 ? "slot" : "slots"
                    } left`}
              </Text>
              <Text className="mt-0.5 text-xs text-mine-muted">
                Unlock PolyTune Encore for unlimited vocabulary, Song Lessons & Deep
                Dives.
              </Text>
            </View>
            <MaterialCommunityIcons
              name="chevron-right"
              size={20}
              color={accentColor}
            />
          </TouchableOpacity>
        ) : null}

        {/* Review CTA */}
        {vocab.length > 0 ? (
          <View className="mt-4">
            {dueCount > 0 ? (
              <TouchableOpacity
                onPress={handleStartDueReview}
                activeOpacity={0.85}
                className="flex-row items-center justify-center gap-2 rounded-2xl py-4"
                style={{ backgroundColor: accentColor }}
              >
                <MaterialCommunityIcons
                  name="play-circle-outline"
                  size={22}
                  color={colors.onAccent}
                />
                <Text
                  className="text-base font-outfit-bold"
                  style={{ color: colors.onAccent }}
                >
                  Review Due Cards ({dueCount})
                </Text>
              </TouchableOpacity>
            ) : (
              <View className="flex-row items-center justify-between rounded-2xl border border-mine-border bg-mine-surface px-4 py-3.5">
                <View className="flex-1 pr-3">
                  <Text className="text-sm font-outfit-bold text-mine-white">
                    All caught up!
                  </Text>
                  <Text className="mt-0.5 text-xs text-mine-muted">
                    No cards are due right now. Want an extra round?
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={handleStartPracticeAll}
                  activeOpacity={0.8}
                  className="rounded-xl border px-3.5 py-2"
                  style={{
                    borderColor: accentColor,
                    backgroundColor: `${accentColor}1F`,
                  }}
                >
                  <Text
                    className="text-xs font-outfit-bold"
                    style={{ color: accentColor }}
                  >
                    Practice All
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        ) : null}

        {/* 2-tab Segmented Switcher: Vocabulary | Songs */}
        <View className="flex-row p-1 mt-5 mb-4 border rounded-2xl border-mine-border bg-mine-surface">
          <TouchableOpacity
            onPress={() => setActiveSection("vocab")}
            activeOpacity={0.8}
            className="flex-1 py-2.5 rounded-xl items-center"
            style={
              activeSection === "vocab"
                ? { backgroundColor: `${accentColor}24` }
                : undefined
            }
          >
            <Text
              className="text-xs font-outfit-bold"
              style={{
                color: activeSection === "vocab" ? accentColor : "#A1A1AA",
              }}
            >
              Vocabulary ({vocab.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setActiveSection("songs")}
            activeOpacity={0.8}
            className="flex-1 py-2.5 rounded-xl items-center"
            style={
              activeSection === "songs"
                ? { backgroundColor: `${accentColor}24` }
                : undefined
            }
          >
            <Text
              className="text-xs font-outfit-bold"
              style={{
                color: activeSection === "songs" ? accentColor : "#A1A1AA",
              }}
            >
              Songs ({studiedSongs.length})
            </Text>
          </TouchableOpacity>
        </View>

        {/* Vocab Bank Search & Language Filter Controls */}
        {activeSection === "vocab" && vocab.length > 0 ? (
          <View className="mb-3">
            <View className="flex-row items-center rounded-xl border border-mine-border bg-mine-input px-3.5 py-2.5">
              <MaterialCommunityIcons
                name="magnify"
                size={18}
                color="#71717A"
              />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search words, phonetics, meanings, or songs..."
                placeholderTextColor="#71717A"
                className="ml-2 flex-1 text-sm text-mine-white"
                autoCapitalize="none"
                autoCorrect={false}
              />
              {searchQuery.length > 0 ? (
                <TouchableOpacity
                  onPress={() => setSearchQuery("")}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <MaterialCommunityIcons
                    name="close-circle"
                    size={16}
                    color="#71717A"
                  />
                </TouchableOpacity>
              ) : null}
            </View>

            {availableLanguages.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                className="mt-3"
                contentContainerStyle={{ gap: 8 }}
              >
                <TouchableOpacity
                  onPress={() => setSelectedLang("all")}
                  activeOpacity={0.8}
                  className="rounded-full border px-3.5 py-1.5"
                  style={
                    selectedLang === "all"
                      ? {
                          borderColor: accentColor,
                          backgroundColor: `${accentColor}26`,
                        }
                      : {
                          borderColor: colors.border,
                          backgroundColor: colors.surface,
                        }
                  }
                >
                  <Text
                    className="text-xs font-outfit-semibold"
                    style={{
                      color: selectedLang === "all" ? accentColor : "#A1A1AA",
                    }}
                  >
                    All ({vocab.length})
                  </Text>
                </TouchableOpacity>

                {availableLanguages.map((lang) => {
                  const active = selectedLang === lang.code;
                  return (
                    <TouchableOpacity
                      key={lang.code}
                      onPress={() => setSelectedLang(lang.code)}
                      activeOpacity={0.8}
                      className="rounded-full border px-3.5 py-1.5"
                      style={
                        active
                          ? {
                              borderColor: accentColor,
                              backgroundColor: `${accentColor}26`,
                            }
                          : {
                              borderColor: colors.border,
                              backgroundColor: colors.surface,
                            }
                      }
                    >
                      <Text
                        className="text-xs font-outfit-semibold"
                        style={{ color: active ? accentColor : "#A1A1AA" }}
                      >
                        {lang.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            ) : null}
          </View>
        ) : null}
      </View>
    ),
    [
      accentColor,
      colors,
      activeSection,
      availableLanguages,
      dueCount,
      freeVocabLimit,
      handleOpenPaywall,
      handleStartDueReview,
      handleStartPracticeAll,
      isPro,
      isPaidPro,
      isTrialActive,
      paywallBusy,
      searchQuery,
      selectedLang,
      showFreeLimitBanner,
      songProgress.length,
      stats.currentStreak,
      studiedSongs.length,
      studyReminder.enabled,
      studyReminder.promptDismissed,
      dismissReminderPrompt,
      totalKnownCount,
      vocab.length,
    ],
  );

  const listEmpty = useMemo(() => {
    if (isLoading) {
      return (
        <View className="items-center py-16">
          <ActivityIndicator size="small" color={accentColor} />
          <Text className="mt-3 text-sm text-mine-muted">
            Loading your learning progress...
          </Text>
        </View>
      );
    }

    if (activeSection === "songs") {
      return (
        <View className="mt-2 rounded-3xl border border-mine-border bg-mine-surface p-6">
          <View
            className="h-12 w-12 items-center justify-center rounded-2xl"
            style={{ backgroundColor: `${accentColor}22` }}
          >
            <MaterialCommunityIcons
              name="school-outline"
              size={26}
              color={accentColor}
            />
          </View>

          <Text className="mt-4 text-lg font-outfit-bold text-mine-white">
            Track your Song Mastery
          </Text>
          <Text className="mt-1.5 text-sm leading-5 text-mine-muted">
            Tap “Lesson” on any song in Now Playing to unlock its key vocabulary,
            grammar patterns, Mastery, and Quiz. Every studied song
            stays right here to revisit anytime.
          </Text>

          <TouchableOpacity
            onPress={() => router.navigate("/")}
            activeOpacity={0.85}
            className="mt-6 flex-row items-center justify-center gap-2 rounded-2xl py-3.5"
            style={{ backgroundColor: accentColor }}
          >
            <MaterialCommunityIcons
              name="music-circle"
              size={20}
              color={colors.onAccent}
            />
            <Text
              className="text-sm font-outfit-bold"
              style={{ color: colors.onAccent }}
            >
              Go to Now Playing
            </Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (vocab.length > 0 && filteredVocab.length === 0) {
      return (
        <View className="items-center rounded-2xl border border-mine-border bg-mine-surface p-8">
          <MaterialCommunityIcons
            name="magnify-close"
            size={32}
            color="#71717A"
          />
          <Text className="mt-3 text-base font-outfit-semibold text-mine-white">
            No matching words
          </Text>
          <Text className="mt-1 text-center text-xs text-mine-muted">
            Try clearing your search or switching language filters.
          </Text>
        </View>
      );
    }

    return (
      <View className="mt-2 rounded-3xl border border-mine-border bg-mine-surface p-6">
        <View
          className="h-12 w-12 items-center justify-center rounded-2xl"
          style={{ backgroundColor: `${accentColor}22` }}
        >
          <MaterialCommunityIcons
            name="book-music-outline"
            size={26}
            color={accentColor}
          />
        </View>

        <Text className="mt-4 text-lg font-outfit-bold text-mine-white">
          Build your lyric flashcard deck
        </Text>
        <Text className="mt-1.5 text-sm leading-5 text-mine-muted">
          Words stick better when tied to songs you already replay.
        </Text>

        <View className="mt-5 gap-3">
          <View className="flex-row items-center gap-3">
            <View className="h-6 w-6 items-center justify-center rounded-full bg-mine-card">
              <Text className="text-xs font-outfit-bold text-mine-white">1</Text>
            </View>
            <Text className="flex-1 text-xs leading-5 text-mine-white">
              Play any song and view its live lyrics on{" "}
              <Text className="font-outfit-bold">Now Playing</Text>.
            </Text>
          </View>

          <View className="flex-row items-center gap-3">
            <View className="h-6 w-6 items-center justify-center rounded-full bg-mine-card">
              <Text className="text-xs font-outfit-bold text-mine-white">2</Text>
            </View>
            <Text className="flex-1 text-xs leading-5 text-mine-white">
              <Text className="font-outfit-bold">
                Tap ✦ or long-press any lyric line
              </Text>{" "}
              for AI Deep Dive, or tap{" "}
              <Text className="font-outfit-bold">Lesson</Text> for a full Song
              Lesson & Quiz.
            </Text>
          </View>

          <View className="flex-row items-center gap-3">
            <View className="h-6 w-6 items-center justify-center rounded-full bg-mine-card">
              <Text className="text-xs font-outfit-bold text-mine-white">3</Text>
            </View>
            <Text className="flex-1 text-xs leading-5 text-mine-white">
              Save words to practice here with lyric Cloze flashcards & phonetic
              guides.
            </Text>
          </View>
        </View>

        <TouchableOpacity
          onPress={() => router.navigate("/")}
          activeOpacity={0.85}
          className="mt-6 flex-row items-center justify-center gap-2 rounded-2xl py-3.5"
          style={{ backgroundColor: accentColor }}
        >
          <MaterialCommunityIcons
            name="music-circle"
            size={20}
            color={colors.onAccent}
          />
          <Text
            className="text-sm font-outfit-bold"
            style={{ color: colors.onAccent }}
          >
            Go to Now Playing
          </Text>
        </TouchableOpacity>
      </View>
    );
  }, [
    accentColor,
    colors,
    activeSection,
    filteredVocab.length,
    isLoading,
    router,
    vocab.length,
  ]);

  return (
    <View className="flex-1 bg-mine-bg">
      {activeSection === "vocab" ? (
        <FlatList
          key="learn-vocab-list"
          data={filteredVocab}
          extraData={expandedId}
          keyExtractor={(item) => item.id}
          renderItem={renderVocabItem}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={listEmpty}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          updateCellsBatchingPeriod={50}
          windowSize={5}
          removeClippedSubviews
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            paddingTop: insets.top + 8,
            paddingBottom: insets.bottom + 28,
            paddingHorizontal: 20,
            flexGrow: 1,
          }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void handleRefresh()}
              tintColor={accentColor}
              colors={[accentColor]}
            />
          }
        />
      ) : (
        <FlatList
          key="learn-songs-list"
          data={studiedSongs}
          keyExtractor={(item) => item.songKey}
          renderItem={renderSongItem}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={listEmpty}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          updateCellsBatchingPeriod={50}
          windowSize={5}
          removeClippedSubviews
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            paddingTop: insets.top + 8,
            paddingBottom: insets.bottom + 28,
            paddingHorizontal: 20,
            flexGrow: 1,
          }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void handleRefresh()}
              tintColor={accentColor}
              colors={[accentColor]}
            />
          }
        />
      )}

      <FlashcardReviewModal
        visible={reviewModalVisible}
        cards={reviewCards}
        isPracticeAll={isPracticeAll}
        currentStreak={stats.currentStreak}
        onRateCard={handleRateCard}
        onClose={() => setReviewModalVisible(false)}
      />

      <SongLessonModal
        visible={lessonModalSnapshot !== null}
        initialTab={lessonModalTab}
        snapshot={lessonModalSnapshot}
        showPlaybackControl={false}
        onClose={() => setLessonModalSnapshot(null)}
      />

      <LearningRecapModal
        visible={showRecapModal}
        onClose={() => setShowRecapModal(false)}
      />

      <StudyReminderModal
        visible={showReminderModal}
        onClose={() => setShowReminderModal(false)}
      />
    </View>
  );
}
