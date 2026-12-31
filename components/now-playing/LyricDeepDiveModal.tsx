import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { showAppAlert } from "../../utils/appAlert";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePostHog } from "posthog-react-native";
import { useTheme } from "../../hooks/useTheme";
import { usePurchases } from "../../hooks/usePurchases";
import { useLearning } from "../../hooks/useLearning";
import {
  getTargetLanguageMeta,
  type TargetLanguageCode,
} from "../../constants/languages";
import {
  DeepDiveQuotaError,
  DeepDiveService,
} from "../../services/deepDiveService";
import { SpeechService } from "../../services/speechService";
import { VocabLimitError } from "../../services/vocabularyService";
import { PronunciationCheckModal } from "../learn/PronunciationCheckModal";
import { PronunciationPlayButtons } from "../learn/PronunciationPlayButtons";
import {
  formatPhoneticDisplay,
  formatPronunciationLines,
} from "../../utils/songMastery";
import { LEARNER_LEVEL_META } from "../../utils/learnerLevel";
import type { LyricLine } from "../../types/lyrics";
import type {
  DeepDiveQuota,
  LyricExplanation,
  LyricToken,
} from "../../types/learning";

type LyricDeepDiveModalProps = {
  visible: boolean;
  trackTitle: string;
  artistName: string;
  line: LyricLine | null;
  previousLine?: string;
  nextLine?: string;
  targetLanguage: TargetLanguageCode;
  showPlaybackControl?: boolean;
  isPlaying: boolean;
  onTogglePlayback: () => void;
  onClose: () => void;
};

export function LyricDeepDiveModal({
  visible,
  trackTitle,
  artistName,
  line,
  previousLine,
  nextLine,
  targetLanguage,
  showPlaybackControl = true,
  isPlaying,
  onTogglePlayback,
  onClose,
}: LyricDeepDiveModalProps) {
  const { accentColor, colors } = useTheme();
  const insets = useSafeAreaInsets();
  const posthog = usePostHog();
  const { isPro, presentPaywall } = usePurchases();
  const {
    isWordSaved,
    isWordKnown,
    saveVocab,
    toggleWordKnown,
    recordStudyActivity,
    learnerLevel,
    freeVocabLimit,
    vocab,
  } = useLearning();

  const [loading, setLoading] = useState(false);
  const [explanation, setExplanation] = useState<LyricExplanation | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [quotaHit, setQuotaHit] = useState(false);
  const [quotaInfo, setQuotaInfo] = useState<DeepDiveQuota | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [isPaywallBusy, setIsPaywallBusy] = useState(false);
  const [retryCounter, setRetryCounter] = useState(0);
  const [showPronunciationCoach, setShowPronunciationCoach] = useState(false);

  const langMeta = getTargetLanguageMeta(targetLanguage);
  const originalText = line?.o?.trim() ?? "";

  useEffect(() => {
    if (!visible) {
      void SpeechService.stop();
      setShowPronunciationCoach(false);
    }
    return () => {
      void SpeechService.stop();
    };
  }, [visible, originalText]);

  useEffect(() => {
    if (!visible || !line || !originalText) {
      setLoading(false);
      setExplanation(null);
      setErrorMessage(null);
      setQuotaHit(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);
    setQuotaHit(false);

    (async () => {
      try {
        const res = await DeepDiveService.explainLyric({
          trackTitle,
          artistName,
          originalLine: originalText,
          romanisedLine: line.r,
          translatedLine: line.tr,
          previousLine,
          nextLine,
          targetLanguage,
          learnerLevel,
        });
        if (cancelled) return;
        setExplanation(res.explanation);
        if (res.quota) setQuotaInfo(res.quota);
        void recordStudyActivity();
        posthog?.capture("Deep_Dive_Opened", {
          targetLanguage,
          learnerLevel,
          cached: res.cached,
        });
      } catch (err: any) {
        if (cancelled) return;
        if (err instanceof DeepDiveQuotaError) {
          setQuotaHit(true);
          if (err.quota) setQuotaInfo(err.quota);
          setErrorMessage(err.message);
          posthog?.capture("Paywall_Hit", {
            reason: "deep_dive_quota_exceeded",
            targetLanguage,
          });
        } else {
          setErrorMessage(
            err?.message ?? "Could not load AI breakdown right now.",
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
    line,
    originalText,
    trackTitle,
    artistName,
    previousLine,
    nextLine,
    targetLanguage,
    learnerLevel,
    retryCounter,
    recordStudyActivity,
    posthog,
  ]);

  const handleUpgrade = useCallback(
    async (
      retryDeepDiveAfter: boolean,
      feature: "deep_dive" | "vocab" | "pronunciation" = "deep_dive",
    ) => {
      setIsPaywallBusy(true);
      try {
        const becamePro = await presentPaywall({ feature });
        if (becamePro && retryDeepDiveAfter) {
          setQuotaHit(false);
          setErrorMessage(null);
          setRetryCounter((c) => c + 1);
        }
      } catch (e: any) {
        showAppAlert(
          "Upgrade failed",
          e?.message ?? "Something went wrong. Please try again.",
        );
      } finally {
        setIsPaywallBusy(false);
      }
    },
    [presentPaywall],
  );

  const handleSaveToken = useCallback(
    async (token: LyricToken) => {
      if (!line) return;
      const saveTerm = token.lemma || token.surface;
      const key = `token::${saveTerm}`;
      setSavingKey(key);
      try {
        await saveVocab({
          term: saveTerm,
          surfaceForm: token.surface,
          reading: token.reading,
          phonetic: token.phonetic,
          ipa: token.ipa,
          partOfSpeech: token.partOfSpeech,
          meaning: token.meaning,
          nuance: explanation?.grammarNote ?? "",
          isPhrase: false,
          targetLanguage,
          sourceLanguage: explanation?.sourceLanguage,
          songTitle: trackTitle,
          songArtist: artistName,
          lyricLine: line.o,
          lyricRomanised: line.r,
          lyricTranslation: explanation?.naturalTranslation || line.tr,
        });
        posthog?.capture("Vocab_Saved", { isPhrase: false, targetLanguage });
      } catch (err: any) {
        if (err instanceof VocabLimitError) {
          posthog?.capture("Paywall_Hit", {
            reason: "vocab_limit_reached",
            targetLanguage,
          });
          showAppAlert(
            "Vocab Bank Limit Reached",
            err.message,
            [
              { text: "Not Now", style: "cancel" },
              {
                text: "Unlock Encore",
                onPress: () => void handleUpgrade(false, "vocab"),
              },
            ],
          );
        } else {
          showAppAlert(
            "Save failed",
            err?.message ?? "Could not save this word right now.",
          );
        }
      } finally {
        setSavingKey(null);
      }
    },
    [
      line,
      explanation,
      saveVocab,
      targetLanguage,
      trackTitle,
      artistName,
      posthog,
      handleUpgrade,
    ],
  );

  const handleToggleTokenKnown = useCallback(
    async (term: string) => {
      try {
        await toggleWordKnown(term, targetLanguage);
      } catch (err: any) {
        showAppAlert(
          "Update failed",
          err?.message ?? "Could not update word status right now.",
        );
      }
    },
    [toggleWordKnown, targetLanguage],
  );

  const handleSaveLine = useCallback(async () => {
    if (!line || !originalText) return;
    const key = "line";
    setSavingKey(key);
    try {
      await saveVocab({
        term: originalText,
        surfaceForm: originalText,
        reading: line.r,
        phonetic: explanation?.linePhonetic ?? "",
        ipa: explanation?.lineIpa ?? "",
        partOfSpeech: "Phrase",
        meaning: explanation?.naturalTranslation || line.tr || originalText,
        nuance: explanation?.grammarNote ?? "",
        isPhrase: true,
        targetLanguage,
        sourceLanguage: explanation?.sourceLanguage,
        songTitle: trackTitle,
        songArtist: artistName,
        lyricLine: line.o,
        lyricRomanised: line.r,
        lyricTranslation: explanation?.naturalTranslation || line.tr,
      });
      posthog?.capture("Vocab_Saved", { isPhrase: true, targetLanguage });
    } catch (err: any) {
      if (err instanceof VocabLimitError) {
        posthog?.capture("Paywall_Hit", {
          reason: "vocab_limit_reached",
          targetLanguage,
        });
        showAppAlert("Vocab Bank Limit Reached", err.message, [
          { text: "Not Now", style: "cancel" },
          {
            text: "Unlock Encore",
            onPress: () => void handleUpgrade(false, "vocab"),
          },
        ]);
      } else {
        showAppAlert(
          "Save failed",
          err?.message ?? "Could not save this line right now.",
        );
      }
    } finally {
      setSavingKey(null);
    }
  }, [
    line,
    originalText,
    explanation,
    saveVocab,
    targetLanguage,
    trackTitle,
    artistName,
    posthog,
    handleUpgrade,
  ]);

  const isLineSaved = originalText
    ? isWordSaved(originalText, targetLanguage)
    : false;
  const linePronunciation = formatPhoneticDisplay(
    explanation?.linePhonetic,
    explanation?.lineIpa,
  );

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
          paddingTop: insets.top + 20,
          paddingBottom: Math.max(insets.bottom + 12, 20),
        }}
      >
        <Pressable className="flex-1" onPress={onClose} />

        <View
          className="w-full overflow-hidden border rounded-3xl border-mine-border bg-mine-card"
          style={{ maxHeight: "88%" }}
        >
          {/* Header */}
          <View className="flex-row items-center px-5 pt-5 pb-3 border-b border-mine-border">
            <View
              className="items-center justify-center w-10 h-10 mr-3 rounded-full"
              style={{ backgroundColor: `${accentColor}22` }}
            >
              <MaterialCommunityIcons
                name="auto-fix"
                size={20}
                color={accentColor}
              />
            </View>

            <View className="flex-1 min-w-0 pr-2">
              <View className="flex-row items-center gap-2">
                <Text className="text-base font-outfit-bold text-mine-white">
                  AI Deep Dive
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
                <View className="px-2 py-0.5 rounded-md bg-mine-bg border border-mine-border">
                  <Text className="text-[10px] font-outfit-bold text-mine-muted">
                    {LEARNER_LEVEL_META[learnerLevel].label}
                  </Text>
                </View>
              </View>
              <Text
                className="text-xs font-sans text-mine-muted"
                numberOfLines={1}
              >
                {trackTitle} — {artistName}
              </Text>
            </View>

            {showPlaybackControl ? (
              <TouchableOpacity
                onPress={onTogglePlayback}
                className="items-center justify-center mr-2 border rounded-full w-9 h-9 border-mine-border bg-mine-input"
                accessibilityLabel={isPlaying ? "Pause song" : "Resume song"}
              >
                <MaterialCommunityIcons
                  name={isPlaying ? "pause" : "play"}
                  size={18}
                  color={colors.text}
                />
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              onPress={onClose}
              className="items-center justify-center border rounded-full w-9 h-9 border-mine-border bg-mine-input"
              accessibilityLabel="Close AI Deep Dive"
            >
              <MaterialCommunityIcons name="close" size={18} color="#A1A1AA" />
            </TouchableOpacity>
          </View>

          <ScrollView
            contentContainerStyle={{ padding: 20, paddingBottom: 24 }}
            showsVerticalScrollIndicator={false}
          >
            {/* Target lyric summary card */}
            {line ? (
              <View className="p-4 mb-4 border rounded-2xl border-mine-border bg-mine-bg">
                <Text
                  className="text-xl font-outfit-semibold leading-7"
                  style={{ color: accentColor }}
                >
                  {line.o}
                </Text>
                <View className="mt-2.5 flex-row flex-wrap items-center justify-between gap-2">
                  <PronunciationPlayButtons
                    id={`dd-line-${originalText}`}
                    text={line.o}
                    sourceLanguage={explanation?.sourceLanguage}
                    pauseMusic={isPlaying}
                    size="md"
                  />

                  <TouchableOpacity
                    onPress={() => {
                      void SpeechService.stop();
                      if (!isPro) {
                        void handleUpgrade(false, "pronunciation");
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
                {linePronunciation ? (
                  <View
                    className="mt-2 px-3 py-2 rounded-xl border"
                    style={{
                      borderColor: `${accentColor}40`,
                      backgroundColor: `${accentColor}12`,
                    }}
                  >
                    <Text className="text-[10px] tracking-widest uppercase font-outfit-bold text-mine-muted">
                      Pronunciation
                    </Text>
                    <Text
                      className="mt-0.5 text-sm font-outfit-medium leading-5"
                      style={{ color: accentColor }}
                    >
                      {linePronunciation}
                    </Text>
                  </View>
                ) : null}
                {line.r && line.r.trim() !== line.o.trim() ? (
                  <Text className="mt-1.5 text-xs font-sans text-mine-muted">
                    {line.r}
                  </Text>
                ) : null}
                <Text className="mt-2 text-base font-outfit-medium text-mine-white">
                  {explanation?.naturalTranslation || line.tr}
                </Text>
                {explanation?.literalMeaning &&
                explanation.literalMeaning !== explanation.naturalTranslation ? (
                  <Text className="mt-1.5 text-xs italic font-sans text-mine-muted">
                    Literal: {explanation.literalMeaning}
                  </Text>
                ) : null}

                {explanation ? (
                  <View className="flex-row items-center justify-between pt-3 mt-3 border-t border-mine-border">
                    <Text className="text-xs font-sans text-mine-muted">
                      {!isPro
                        ? `Vocab Bank: ${vocab.length}/${freeVocabLimit}`
                        : `Vocab Bank: ${vocab.length} saved`}
                    </Text>
                    <TouchableOpacity
                      onPress={handleSaveLine}
                      disabled={isLineSaved || savingKey === "line"}
                      className="flex-row items-center px-3 py-1.5 rounded-pill border"
                      style={{
                        borderColor: isLineSaved ? accentColor : colors.border,
                        backgroundColor: isLineSaved
                          ? `${accentColor}22`
                          : colors.surface,
                      }}
                    >
                      {savingKey === "line" ? (
                        <ActivityIndicator size="small" color={accentColor} />
                      ) : (
                        <>
                          <MaterialCommunityIcons
                            name={isLineSaved ? "bookmark-check" : "bookmark-plus-outline"}
                            size={15}
                            color={isLineSaved ? accentColor : colors.text}
                          />
                          <Text
                            className="ml-1.5 text-xs font-outfit-semibold"
                            style={{
                              color: isLineSaved ? accentColor : "#FFFFFF",
                            }}
                          >
                            {isLineSaved ? "Line Saved" : "Save Line"}
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* Loading state */}
            {loading ? (
              <View className="items-center py-10">
                <ActivityIndicator size="large" color={accentColor} />
                <Text className="mt-3 text-sm font-sans text-mine-muted">
                  Breaking down grammar, phonetics & vocabulary in {langMeta.name}...
                </Text>
              </View>
            ) : quotaHit ? (
              /* Free daily Deep Dive limit hit -> Pro paywall */
              <View className="items-center px-4 py-6 border rounded-2xl border-mine-border bg-mine-bg">
                <MaterialCommunityIcons
                  name="star-outline"
                  size={36}
                  color={accentColor}
                />
                <Text className="mt-3 text-lg text-center font-outfit-bold text-mine-white">
                  Daily AI Deep Dive limit reached
                </Text>
                <Text className="mt-1.5 text-sm text-center font-sans text-mine-muted">
                  {errorMessage ??
                    "You've used today's 4 free AI Deep Dives. Unlock PolyTune Encore for unlimited lyric breakdowns & flashcards."}
                </Text>
                <TouchableOpacity
                  onPress={() => void handleUpgrade(true, "deep_dive")}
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
                <Text className="text-sm text-center font-sans text-red-400">
                  {errorMessage}
                </Text>
                <TouchableOpacity
                  onPress={() => setRetryCounter((c) => c + 1)}
                  className="px-5 py-2.5 mt-4 border rounded-pill border-mine-border bg-mine-input"
                >
                  <Text className="text-sm font-outfit-semibold text-mine-white">
                    Try Again
                  </Text>
                </TouchableOpacity>
              </View>
            ) : explanation ? (
              <>
                {/* Word-by-word breakdown */}
                <Text className="mb-2.5 text-xs tracking-wider uppercase font-outfit-bold text-mine-muted">
                  Word-by-Word Breakdown
                </Text>
                <View className="gap-2.5 mb-5">
                  {explanation.tokens.map((tok, idx) => {
                    const saveTerm = tok.lemma || tok.surface;
                    const saved = isWordSaved(saveTerm, targetLanguage);
                    const known = isWordKnown(saveTerm, targetLanguage);
                    const busy = savingKey === `token::${saveTerm}`;
                    const pron = formatPronunciationLines({
                      reading: tok.reading,
                      phonetic: tok.phonetic,
                      ipa: tok.ipa,
                    });

                    return (
                      <View
                        key={`${tok.surface}-${idx}`}
                        className="p-3.5 border rounded-2xl border-mine-border bg-mine-input"
                      >
                        <View className="flex-row items-start justify-between gap-2">
                          <View className="flex-1 min-w-0">
                            <View className="flex-row flex-wrap items-center gap-1.5">
                              <Text className="text-base font-outfit-bold text-mine-white">
                                {tok.surface}
                              </Text>
                              {tok.lemma && tok.lemma !== tok.surface ? (
                                <Text className="text-xs font-sans text-mine-muted">
                                  ({tok.lemma})
                                </Text>
                              ) : null}
                              {tok.partOfSpeech ? (
                                <View className="px-1.5 py-0.5 rounded bg-mine-bg">
                                  <Text className="text-[10px] font-outfit-semibold text-mine-muted">
                                    {tok.partOfSpeech}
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
                            <Text className="mt-1 text-sm font-sans text-mine-white/90">
                              {tok.meaning}
                            </Text>
                          </View>
                        </View>

                        <View className="flex-row flex-wrap items-center justify-between gap-2 mt-2.5 pt-2.5 border-t border-mine-border/60">
                          <PronunciationPlayButtons
                            id={`dd-tok-${idx}-${tok.surface}`}
                            text={tok.surface || tok.lemma}
                            sourceLanguage={explanation?.sourceLanguage}
                            contextText={line?.o}
                            pauseMusic={isPlaying}
                            size="sm"
                          />

                          <View className="flex-row items-center gap-2">
                            <TouchableOpacity
                              onPress={() => void handleToggleTokenKnown(saveTerm)}
                              activeOpacity={0.78}
                              className="flex-row items-center px-2.5 py-1.5 border rounded-pill"
                              style={
                                known
                                  ? {
                                      borderColor: "#10B981",
                                      backgroundColor: "#10B98122",
                                    }
                                  : {
                                      borderColor: colors.border,
                                      backgroundColor: colors.surface,
                                    }
                              }
                              accessibilityLabel={
                                known
                                  ? `Unmark ${saveTerm} as known`
                                  : `Mark ${saveTerm} as known`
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
                              onPress={() => void handleSaveToken(tok)}
                              disabled={saved || busy}
                              className="flex-row items-center px-3 py-1.5 border rounded-pill"
                              style={{
                                borderColor: saved
                                  ? accentColor
                                  : tok.isKeyVocab
                                    ? `${accentColor}77`
                                    : colors.border,
                                backgroundColor: saved
                                  ? `${accentColor}22`
                                  : "#121212",
                              }}
                              accessibilityLabel={
                                saved
                                  ? `${saveTerm} saved`
                                  : `Save ${saveTerm} to Vocab Bank`
                              }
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

                {/* Grammar & Slang Note */}
                <Text className="mb-2.5 text-xs tracking-wider uppercase font-outfit-bold text-mine-muted">
                  Grammar & Nuance
                </Text>
                <View
                  className="p-4 mb-5 border rounded-2xl bg-mine-bg"
                  style={{ borderColor: `${accentColor}55` }}
                >
                  <Text className="text-sm leading-6 font-sans text-mine-white">
                    {explanation.grammarNote}
                  </Text>
                </View>

                {/* Everyday Example Sentences */}
                {explanation.examples.length > 0 ? (
                  <>
                    <Text className="mb-2.5 text-xs tracking-wider uppercase font-outfit-bold text-mine-muted">
                      Use It in Real Life
                    </Text>
                    <View className="gap-2.5">
                      {explanation.examples.map((ex, idx) => {
                        const exPron = formatPronunciationLines({
                          reading: ex.reading,
                          phonetic: ex.phonetic,
                          ipa: ex.ipa,
                        });
                        return (
                          <View
                            key={`ex-${idx}`}
                            className="p-3.5 border rounded-2xl border-mine-border bg-mine-input"
                          >
                            <Text className="text-base font-outfit-semibold text-mine-white">
                              {ex.sentence}
                            </Text>
                            {exPron.phoneticLine ? (
                              <Text
                                className="mt-1 text-xs font-outfit-medium"
                                style={{ color: accentColor }}
                              >
                                {exPron.phoneticLine}
                              </Text>
                            ) : null}
                            {exPron.readingLine ? (
                              <Text className="mt-0.5 text-xs font-sans text-mine-muted">
                                {exPron.readingLine}
                              </Text>
                            ) : null}
                            <Text className="mt-1.5 text-sm font-sans text-mine-white">
                              {ex.translation}
                            </Text>
                            <View className="mt-2.5">
                              <PronunciationPlayButtons
                                id={`dd-ex-${idx}-${ex.sentence}`}
                                text={ex.sentence}
                                sourceLanguage={explanation?.sourceLanguage}
                                contextText={line?.o}
                                pauseMusic={isPlaying}
                                size="sm"
                              />
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  </>
                ) : null}

                {!isPro && quotaInfo ? (
                  <Text className="mt-5 text-xs text-center font-sans text-mine-muted">
                    Free AI Deep Dives used today: {quotaInfo.used}/
                    {quotaInfo.limit}
                  </Text>
                ) : null}
              </>
            ) : null}
          </ScrollView>
        </View>
      </View>

      <PronunciationCheckModal
        visible={showPronunciationCoach && visible && Boolean(originalText)}
        expectedText={originalText}
        pronunciationGuide={linePronunciation || line?.r || ""}
        sourceLanguage={explanation?.sourceLanguage}
        targetLanguage={targetLanguage}
        onClose={() => setShowPronunciationCoach(false)}
      />
    </Modal>
  );
}
