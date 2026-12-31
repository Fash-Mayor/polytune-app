import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../hooks/useTheme";
import { usePurchases } from "../../hooks/usePurchases";
import { getTargetLanguageMeta } from "../../constants/languages";
import { buildClozeLine } from "../../utils/cloze";
import { previewIntervals, scheduleCard } from "../../utils/fsrs";
import { formatPronunciationLines } from "../../utils/songMastery";
import { SpeechService } from "../../services/speechService";
import { PronunciationCheckModal } from "./PronunciationCheckModal";
import { PronunciationPlayButtons } from "./PronunciationPlayButtons";
import type { SrsRating, VocabItem } from "../../types/learning";

type FlashcardReviewModalProps = {
  visible: boolean;
  cards: VocabItem[];
  isPracticeAll?: boolean;
  currentStreak: number;
  onRateCard: (card: VocabItem, rating: SrsRating) => Promise<void>;
  onClose: () => void;
};

const STATE_LABELS: Record<VocabItem["srsState"], string> = {
  new: "New",
  learning: "Learning",
  review: "Review",
  relearning: "Relearning",
};

function renderMaskedClozeText(
  maskedLine: string,
  accentColor: string,
): React.ReactNode {
  const parts = maskedLine.split("_____");
  if (parts.length <= 1) {
    return maskedLine;
  }
  return parts.map((segment, index) => (
    <React.Fragment key={`cloze-${index}`}>
      {segment}
      {index < parts.length - 1 ? (
        <Text
          className="font-outfit-bold"
          style={{
            color: accentColor,
            textDecorationLine: "underline",
          }}
        >
          {" _____ "}
        </Text>
      ) : null}
    </React.Fragment>
  ));
}

export function FlashcardReviewModal({
  visible,
  cards,
  isPracticeAll = false,
  currentStreak,
  onRateCard,
  onClose,
}: FlashcardReviewModalProps) {
  const { accentColor, colors } = useTheme();
  const { isPro, presentPaywall } = usePurchases();
  const insets = useSafeAreaInsets();

  const [queue, setQueue] = useState<VocabItem[]>([]);
  const [initialTotal, setInitialTotal] = useState(0);
  const [completedCount, setCompletedCount] = useState(0);
  const [againCount, setAgainCount] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showReading, setShowReading] = useState(false);
  const [showPronunciationCoach, setShowPronunciationCoach] = useState(false);

  // Snapshot the session queue whenever the modal opens so live provider updates
  // don't disturb in-flight re-queued "Again" cards.
  useEffect(() => {
    if (visible) {
      setQueue([...cards]);
      setInitialTotal(cards.length);
      setCompletedCount(0);
      setAgainCount(0);
      setFlipped(false);
      setShowReading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const currentCard = queue[0] ?? null;
  const isComplete = visible && initialTotal > 0 && queue.length === 0;

  useEffect(() => {
    void SpeechService.stop();
    setShowPronunciationCoach(false);
    return () => {
      void SpeechService.stop();
    };
  }, [visible, currentCard?.id]);

  const langMeta = useMemo(
    () => (currentCard ? getTargetLanguageMeta(currentCard.targetLanguage) : null),
    [currentCard],
  );

  const cloze = useMemo(() => {
    if (!currentCard || currentCard.isPhrase) {
      return { maskedLine: "", matched: false };
    }
    return buildClozeLine(
      currentCard.lyricLine,
      currentCard.surfaceForm,
      currentCard.term,
    );
  }, [currentCard]);

  const intervals = useMemo(() => {
    if (!currentCard) return null;
    return previewIntervals(currentCard);
  }, [currentCard]);

  const progressRatio = useMemo(() => {
    if (initialTotal <= 0) return 0;
    return Math.min(1, completedCount / initialTotal);
  }, [completedCount, initialTotal]);

  const handleRate = useCallback(
    (rating: SrsRating) => {
      if (!currentCard) return;
      const ratedCard = currentCard;

      const nextSchedule = scheduleCard(ratedCard, rating);
      const updatedCard: VocabItem = {
        ...ratedCard,
        srsState: nextSchedule.srsState,
        stability: nextSchedule.stability,
        difficulty: nextSchedule.difficulty,
        reps: nextSchedule.reps,
        lapses: nextSchedule.lapses,
        dueAt: nextSchedule.dueAt,
        lastReviewedAt: nextSchedule.lastReviewedAt,
      };

      setQueue((prev) => {
        const rest = prev.slice(1);
        if (rating === "again") {
          const insertAt = Math.min(2, rest.length);
          return [
            ...rest.slice(0, insertAt),
            updatedCard,
            ...rest.slice(insertAt),
          ];
        }
        return rest;
      });

      if (rating === "again") {
        setAgainCount((n) => n + 1);
      } else {
        setCompletedCount((n) => n + 1);
      }

      setFlipped(false);
      setShowReading(false);

      void onRateCard(ratedCard, rating).catch((err) => {
        console.warn("[FLASHCARD] Failed to rate card:", err);
      });
    },
    [currentCard, onRateCard],
  );

  const pronunciation = useMemo(() => {
    if (!currentCard) {
      return { phoneticLine: "", readingLine: "" };
    }
    const rawReading =
      currentCard.reading ||
      (currentCard.isPhrase ? currentCard.lyricRomanised : "");
    return formatPronunciationLines({
      reading: rawReading,
      phonetic: currentCard.phonetic,
      ipa: currentCard.ipa,
    });
  }, [currentCard]);

  const hasPronunciationHint = Boolean(
    pronunciation.phoneticLine || pronunciation.readingLine,
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View
        className="flex-1 bg-mine-bg"
        style={{
          paddingTop: insets.top + 8,
          paddingBottom: Math.max(insets.bottom, 16),
        }}
      >
        {/* Top bar */}
        <View className="flex-row items-center justify-between px-5 pb-3">
          <TouchableOpacity
            onPress={onClose}
            activeOpacity={0.75}
            className="h-10 w-10 items-center justify-center rounded-full border border-mine-border bg-mine-surface"
            accessibilityLabel="Close review session"
          >
            <MaterialCommunityIcons name="close" size={20} color={colors.text} />
          </TouchableOpacity>

          <View className="items-center">
            <Text className="text-sm font-outfit-semibold text-mine-white">
              {isPracticeAll ? "Practice Session" : "Flashcard Review"}
            </Text>
            {!isComplete && initialTotal > 0 ? (
              <Text className="text-xs text-mine-muted">
                {completedCount} of {initialTotal} done · {queue.length} left
              </Text>
            ) : null}
          </View>

          <View className="h-10 w-10 items-center justify-center">
            {currentStreak > 0 ? (
              <View className="flex-row items-center gap-0.5 rounded-full bg-mine-surface px-2 py-1 border border-mine-border">
                <MaterialCommunityIcons
                  name="fire"
                  size={14}
                  color="#F97316"
                />
                <Text className="text-xs font-outfit-bold text-mine-white">
                  {currentStreak}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* Thin progress bar */}
        <View className="mx-5 h-1.5 overflow-hidden rounded-full bg-mine-surface">
          <View
            className="h-full rounded-full"
            style={{
              width: `${Math.round((isComplete ? 1 : progressRatio) * 100)}%`,
              backgroundColor: accentColor,
            }}
          />
        </View>

        {/* Body */}
        {isComplete ? (
          <View className="flex-1 items-center justify-center px-6">
            <View
              className="h-20 w-20 items-center justify-center rounded-full border"
              style={{
                backgroundColor: `${accentColor}1F`,
                borderColor: accentColor,
              }}
            >
              <MaterialCommunityIcons
                name="check-decagram"
                size={42}
                color={accentColor}
              />
            </View>

            <Text className="mt-6 text-2xl font-outfit-bold text-mine-white text-center">
              Session Complete!
            </Text>
            <Text className="mt-2 text-center text-sm leading-5 text-mine-muted">
              You reviewed {completedCount}{" "}
              {completedCount === 1 ? "card" : "cards"} from your favorite
              songs.
            </Text>

            <View className="mt-6 w-full flex-row gap-3">
              <View className="flex-1 items-center rounded-2xl border border-mine-border bg-mine-surface p-4">
                <MaterialCommunityIcons
                  name="cards-outline"
                  size={22}
                  color={accentColor}
                />
                <Text className="mt-2 w-full text-center text-xl font-outfit-bold text-mine-white">
                  {completedCount}
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                  textBreakStrategy="simple"
                  className="mt-0.5 w-full text-center text-xs font-sans text-mine-muted"
                  style={{ includeFontPadding: false }}
                >
                  Mastered
                </Text>
              </View>

              <View className="flex-1 items-center rounded-2xl border border-mine-border bg-mine-surface p-4">
                <MaterialCommunityIcons
                  name="fire"
                  size={22}
                  color="#F97316"
                />
                <Text className="mt-2 w-full text-center text-xl font-outfit-bold text-mine-white">
                  {Math.max(1, currentStreak)}
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                  textBreakStrategy="simple"
                  className="mt-0.5 w-full text-center text-xs font-sans text-mine-muted"
                  style={{ includeFontPadding: false }}
                >
                  Day Streak
                </Text>
              </View>
            </View>

            {againCount > 0 ? (
              <Text className="mt-4 text-center text-xs text-mine-muted">
                You re-practiced {againCount} tricky{" "}
                {againCount === 1 ? "card" : "cards"} until it stuck.
              </Text>
            ) : null}

            <TouchableOpacity
              onPress={onClose}
              activeOpacity={0.85}
              className="mt-8 w-full items-center rounded-2xl py-4"
              style={{ backgroundColor: accentColor }}
            >
              <Text
                numberOfLines={1}
                textBreakStrategy="simple"
                ellipsizeMode="clip"
                maxFontSizeMultiplier={1.2}
                className="w-full text-center text-base font-outfit-bold"
                style={{
                  fontFamily: "Outfit_700Bold",
                  includeFontPadding: false,
                  color: colors.onAccent,
                }}
              >
                Done
              </Text>
            </TouchableOpacity>
          </View>
        ) : currentCard ? (
          <View className="flex-1 justify-between px-5 pt-5">
            <ScrollView
              className="flex-1"
              contentContainerStyle={{ paddingBottom: 20, flexGrow: 1 }}
              showsVerticalScrollIndicator={false}
            >
              <Pressable
                onPress={() => {
                  if (!flipped) setFlipped(true);
                }}
                className="flex-1 justify-between rounded-3xl border border-mine-border bg-mine-surface p-6"
              >
                {/* Card top badges */}
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <View className="flex-row flex-wrap items-center gap-2">
                    {langMeta ? (
                      <View
                        className="rounded-full px-2.5 py-1"
                        style={{ backgroundColor: `${accentColor}22` }}
                      >
                        <Text
                          className="text-xs font-outfit-bold"
                          style={{ color: accentColor }}
                        >
                          {langMeta.shortLabel}
                        </Text>
                      </View>
                    ) : null}
                    {currentCard.isPhrase ? (
                      <View className="rounded-full border border-mine-border bg-mine-card px-2.5 py-1">
                        <Text className="text-xs font-outfit-medium text-mine-muted">
                          Lyric Line
                        </Text>
                      </View>
                    ) : currentCard.partOfSpeech ? (
                      <View className="rounded-full border border-mine-border bg-mine-card px-2.5 py-1">
                        <Text className="text-xs font-outfit-medium text-mine-muted">
                          {currentCard.partOfSpeech}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  <View className="rounded-full border border-mine-border bg-mine-card px-2.5 py-1">
                    <Text className="text-[11px] font-outfit-semibold text-mine-muted">
                      {STATE_LABELS[currentCard.srsState]}
                    </Text>
                  </View>
                </View>

                {/* Front prompt */}
                <View className="my-6 items-center">
                  <Text
                    className={`text-center font-outfit-bold text-mine-white ${
                      currentCard.isPhrase
                        ? "text-2xl leading-9"
                        : "text-3xl leading-10"
                    }`}
                  >
                    {currentCard.isPhrase
                      ? currentCard.lyricLine
                      : currentCard.term}
                  </Text>

                  {!currentCard.isPhrase &&
                  currentCard.surfaceForm &&
                  currentCard.surfaceForm.toLowerCase() !==
                    currentCard.term.toLowerCase() ? (
                    <Text className="mt-1 text-xs text-mine-muted">
                      in song: “{currentCard.surfaceForm}”
                    </Text>
                  ) : null}

                  {/* Pronunciation (syllable + IPA) & reading hint toggle on front; always visible on back */}
                  {hasPronunciationHint ? (
                    flipped || showReading ? (
                      <View className="mt-2.5 items-center">
                        {pronunciation.phoneticLine ? (
                          <Text
                            className="text-center text-sm font-outfit-semibold"
                            style={{ color: accentColor }}
                          >
                            {pronunciation.phoneticLine}
                          </Text>
                        ) : null}
                        {pronunciation.readingLine ? (
                          <Text
                            className={`text-center ${
                              pronunciation.phoneticLine
                                ? "mt-0.5 text-xs text-mine-muted"
                                : "text-base font-outfit-medium"
                            }`}
                            style={
                              pronunciation.phoneticLine
                                ? undefined
                                : { color: accentColor }
                            }
                          >
                            {pronunciation.readingLine}
                          </Text>
                        ) : null}
                      </View>
                    ) : (
                      <TouchableOpacity
                        onPress={() => setShowReading(true)}
                        activeOpacity={0.75}
                        className="mt-3 flex-row items-center gap-1.5 rounded-full border border-mine-border bg-mine-card px-3 py-1.5"
                      >
                        <MaterialCommunityIcons
                          name="eye-outline"
                          size={14}
                          color="#A1A1AA"
                        />
                        <Text className="text-xs font-outfit-medium text-mine-muted">
                          Show pronunciation
                        </Text>
                      </TouchableOpacity>
                    )
                  ) : null}

                  <View className="mt-3 flex-row flex-wrap items-center justify-center gap-2">
                    <PronunciationPlayButtons
                      id={`fc-${currentCard.id}`}
                      text={
                        currentCard.isPhrase
                          ? currentCard.lyricLine
                          : currentCard.term
                      }
                      contextText={currentCard.lyricLine}
                      pauseMusic
                      size="md"
                    />
                    <TouchableOpacity
                      onPress={() => {
                        void SpeechService.stop();
                        if (!isPro) {
                          void presentPaywall({ feature: "pronunciation" });
                          return;
                        }
                        setShowPronunciationCoach(true);
                      }}
                      activeOpacity={0.8}
                      className="flex-row items-center px-3 py-1.5 border rounded-pill"
                      style={{
                        borderColor: `${accentColor}88`,
                        backgroundColor: `${accentColor}1E`,
                      }}
                      accessibilityLabel="Check your pronunciation with AI"
                    >
                      <MaterialCommunityIcons
                        name="microphone-outline"
                        size={15}
                        color={accentColor}
                      />
                      <Text
                        className="ml-1 text-xs font-outfit-bold"
                        style={{ color: accentColor }}
                      >
                        Speak
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Lyric Cloze context (Front) OR Full Reveal (Back) */}
                {!flipped ? (
                  <View className="rounded-2xl border border-mine-border bg-mine-card p-4">
                    <Text className="text-[10px] tracking-widest font-outfit-bold text-mine-muted">
                      {currentCard.isPhrase
                        ? "FROM SONG"
                        : cloze.matched
                          ? "LYRIC CONTEXT (CLOZE)"
                          : "FROM SONG"}
                    </Text>

                    {!currentCard.isPhrase && cloze.matched ? (
                      <Text className="mt-2 text-base leading-6 text-mine-white">
                        {renderMaskedClozeText(cloze.maskedLine, accentColor)}
                      </Text>
                    ) : null}

                    <View className="mt-3 flex-row items-center gap-1.5">
                      <MaterialCommunityIcons
                        name="music-note"
                        size={14}
                        color={accentColor}
                      />
                      <Text
                        numberOfLines={1}
                        className="flex-1 text-xs font-outfit-medium text-mine-muted"
                      >
                        {currentCard.songTitle} — {currentCard.songArtist}
                      </Text>
                    </View>
                  </View>
                ) : (
                  <View className="gap-4">
                    {/* Answer Meaning */}
                    <View
                      className="rounded-2xl border p-4"
                      style={{
                        borderColor: `${accentColor}66`,
                        backgroundColor: `${accentColor}14`,
                      }}
                    >
                      <Text
                        className="text-[10px] tracking-widest font-outfit-bold"
                        style={{ color: accentColor }}
                      >
                        MEANING ({langMeta?.name.toUpperCase() ?? "TARGET"})
                      </Text>
                      <Text className="mt-1.5 text-lg font-outfit-bold text-mine-white">
                        {currentCard.meaning}
                      </Text>
                    </View>

                    {/* Full Unmasked Lyric Context */}
                    {currentCard.lyricLine ? (
                      <View className="rounded-2xl border border-mine-border bg-mine-card p-4">
                        <Text className="text-[10px] tracking-widest font-outfit-bold text-mine-muted">
                          FULL LYRIC LINE
                        </Text>
                        <Text className="mt-2 text-base font-outfit-semibold leading-6 text-mine-white">
                          {currentCard.lyricLine}
                        </Text>
                        {currentCard.lyricRomanised ? (
                          <Text className="mt-1 text-xs leading-5 text-mine-muted">
                            {currentCard.lyricRomanised}
                          </Text>
                        ) : null}
                        {currentCard.lyricTranslation &&
                        currentCard.lyricTranslation !== currentCard.meaning ? (
                          <Text className="mt-2 text-sm leading-5 text-mine-white">
                            “{currentCard.lyricTranslation}”
                          </Text>
                        ) : null}
                        <View className="mt-3 flex-row items-center gap-1.5">
                          <MaterialCommunityIcons
                            name="music-note"
                            size={14}
                            color={accentColor}
                          />
                          <Text
                            numberOfLines={1}
                            className="flex-1 text-xs font-outfit-medium text-mine-muted"
                          >
                            {currentCard.songTitle} — {currentCard.songArtist}
                          </Text>
                        </View>
                      </View>
                    ) : null}

                    {/* Nuance / Grammar note */}
                    {currentCard.nuance ? (
                      <View className="rounded-2xl border border-mine-border bg-mine-card p-4">
                        <Text className="text-[10px] tracking-widest font-outfit-bold text-mine-muted">
                          GRAMMAR & NUANCE
                        </Text>
                        <Text className="mt-1.5 text-sm leading-5 text-mine-white">
                          {currentCard.nuance}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                )}

                {!flipped ? (
                  <Text className="mt-5 text-center text-xs text-mine-dim">
                    Tap anywhere on the card to reveal the answer
                  </Text>
                ) : null}
              </Pressable>
            </ScrollView>

            {/* Bottom action dock */}
            <View className="pt-3">
              {!flipped ? (
                <TouchableOpacity
                  onPress={() => setFlipped(true)}
                  activeOpacity={0.85}
                  className="w-full items-center justify-center px-4 rounded-2xl py-4"
                  style={{ backgroundColor: accentColor }}
                >
                  <Text
                    numberOfLines={1}
                    textBreakStrategy="simple"
                    ellipsizeMode="clip"
                    maxFontSizeMultiplier={1.2}
                    className="w-full text-center text-base font-outfit-bold"
                    style={{
                      fontFamily: "Outfit_700Bold",
                      includeFontPadding: false,
                      color: colors.onAccent,
                    }}
                  >
                    Show Answer
                  </Text>
                </TouchableOpacity>
              ) : (
                <View className="flex-row gap-3">
                  <TouchableOpacity
                    onPress={() => handleRate("again")}
                    activeOpacity={0.8}
                    className="flex-1 items-center rounded-2xl border py-3.5 px-1"
                    style={{
                      borderColor: "#EF444480",
                      backgroundColor: "#EF44441A",
                    }}
                  >
                    <Text
                      numberOfLines={1}
                      textBreakStrategy="simple"
                      maxFontSizeMultiplier={1.2}
                      className="text-sm font-outfit-bold text-red-400"
                      style={{
                        fontFamily: "Outfit_700Bold",
                        includeFontPadding: false,
                      }}
                    >
                      Again
                    </Text>
                    <Text className="mt-0.5 text-xs text-red-300/80">
                      {intervals?.again ?? "10m"}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => handleRate("good")}
                    activeOpacity={0.8}
                    className="flex-1 items-center rounded-2xl border py-3.5 px-1"
                    style={{
                      borderColor: accentColor,
                      backgroundColor: `${accentColor}24`,
                    }}
                  >
                    <Text
                      numberOfLines={1}
                      textBreakStrategy="simple"
                      maxFontSizeMultiplier={1.2}
                      className="text-sm font-outfit-bold"
                      style={{
                        color: accentColor,
                        fontFamily: "Outfit_700Bold",
                        includeFontPadding: false,
                      }}
                    >
                      Good
                    </Text>
                    <Text className="mt-0.5 text-xs text-mine-white/80">
                      {intervals?.good ?? "1d"}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => handleRate("easy")}
                    activeOpacity={0.8}
                    className="flex-1 items-center rounded-2xl border py-3.5 px-1"
                    style={{
                      borderColor: "#10B98180",
                      backgroundColor: "#10B9811A",
                    }}
                  >
                    <Text
                      numberOfLines={1}
                      textBreakStrategy="simple"
                      maxFontSizeMultiplier={1.2}
                      className="text-sm font-outfit-bold text-emerald-400"
                      style={{
                        fontFamily: "Outfit_700Bold",
                        includeFontPadding: false,
                      }}
                    >
                      Easy
                    </Text>
                    <Text className="mt-0.5 text-xs text-emerald-300/80">
                      {intervals?.easy ?? "4d"}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        ) : (
          <View className="flex-1 items-center justify-center px-6">
            <Text className="text-base text-mine-muted">
              No flashcards queued.
            </Text>
            <TouchableOpacity
              onPress={onClose}
              className="mt-4 rounded-xl bg-mine-surface px-5 py-3 border border-mine-border"
            >
              <Text className="text-sm font-outfit-semibold text-mine-white">
                Close
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {currentCard ? (
        <PronunciationCheckModal
          visible={showPronunciationCoach && visible}
          expectedText={
            currentCard.isPhrase ? currentCard.lyricLine : currentCard.term
          }
          pronunciationGuide={
            pronunciation.phoneticLine || pronunciation.readingLine || ""
          }
          contextText={currentCard.lyricLine}
          targetLanguage={currentCard.targetLanguage}
          onClose={() => setShowPronunciationCoach(false)}
        />
      ) : null}
    </Modal>
  );
}
