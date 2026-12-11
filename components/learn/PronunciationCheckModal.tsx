import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePostHog } from "posthog-react-native";
import { useTheme } from "../../hooks/useTheme";
import { usePurchases } from "../../hooks/usePurchases";
import { useLearning } from "../../hooks/useLearning";
import { pause } from "../../modules/expo-ambient-listener";
import { SpeechService } from "../../services/speechService";
import {
  MAX_RECORDING_MS,
  MIN_RECORDING_MS,
  PronunciationQuotaError,
  PronunciationService,
  readAudioAsBase64AndCleanup,
  VOICE_RECORDING_OPTIONS,
} from "../../services/pronunciationService";
import { PronunciationPlayButtons } from "./PronunciationPlayButtons";
import type { TargetLanguageCode } from "../../constants/languages";
import type {
  PronunciationQuota,
  PronunciationScoreResult,
  PronunciationWordStatus,
} from "../../types/learning";

type PronunciationCheckModalProps = {
  visible: boolean;
  expectedText: string;
  pronunciationGuide?: string;
  sourceLanguage?: string | null;
  contextText?: string | null;
  targetLanguage: TargetLanguageCode;
  onClose: () => void;
};

const WORD_STATUS_STYLES: Record<
  PronunciationWordStatus,
  { border: string; bg: string; text: string; icon: keyof typeof MaterialCommunityIcons.glyphMap }
> = {
  good: {
    border: "#10B98166",
    bg: "#10B9811E",
    text: "#6EE7B7",
    icon: "check-circle-outline",
  },
  close: {
    border: "#F59E0B66",
    bg: "#F59E0B1E",
    text: "#FCD34D",
    icon: "alert-circle-outline",
  },
  missed: {
    border: "#EF444466",
    bg: "#EF44441E",
    text: "#FCA5A5",
    icon: "close-circle-outline",
  },
};

function getScoreColor(score: number): string {
  if (score >= 80) return "#10B981";
  if (score >= 55) return "#F59E0B";
  return "#EF4444";
}

export function PronunciationCheckModal({
  visible,
  expectedText,
  pronunciationGuide,
  sourceLanguage,
  contextText,
  targetLanguage,
  onClose,
}: PronunciationCheckModalProps) {
  const { accentColor } = useTheme();
  const insets = useSafeAreaInsets();
  const posthog = usePostHog();
  const { isPro, isPaidPro, isTrialActive, presentPaywall } = usePurchases();
  const { recordStudyActivity } = useLearning();

  const recorder = useAudioRecorder(VOICE_RECORDING_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, 100);

  const [scoring, setScoring] = useState(false);
  const [result, setResult] = useState<PronunciationScoreResult | null>(null);
  const [quotaInfo, setQuotaInfo] = useState<PronunciationQuota | null>(null);
  const [quotaHit, setQuotaHit] = useState<{
    message: string;
    isProCap: boolean;
    isTrialCap: boolean;
    encoreRequired: boolean;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [paywallBusy, setPaywallBusy] = useState(false);

  const recordingStartedAtRef = useRef<number>(0);
  const autoStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stoppingRef = useRef(false);
  const mountedRef = useRef(true);

  const clearAutoStopTimer = useCallback(() => {
    if (autoStopTimerRef.current) {
      clearTimeout(autoStopTimerRef.current);
      autoStopTimerRef.current = null;
    }
  }, []);

  const restoreAudioRouting = useCallback(async () => {
    try {
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
      });
    } catch {
      // Ignore audio session teardown errors.
    }
  }, []);

  const abortActiveRecording = useCallback(async () => {
    clearAutoStopTimer();
    try {
      if (recorder.isRecording) {
        await recorder.stop();
        if (recorder.uri) {
          void readAudioAsBase64AndCleanup(recorder.uri).catch(() => {});
        }
      }
    } catch {
      // Ignore stop errors during cleanup.
    } finally {
      await restoreAudioRouting();
    }
  }, [clearAutoStopTimer, recorder, restoreAudioRouting]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      void abortActiveRecording();
      void SpeechService.stop();
    };
  }, [abortActiveRecording]);

  useEffect(() => {
    if (!visible) {
      void abortActiveRecording();
      void SpeechService.stop();
      setScoring(false);
      setResult(null);
      setErrorMessage(null);
      setQuotaHit(null);
      stoppingRef.current = false;
    }
  }, [visible, expectedText, abortActiveRecording]);

  const stopAndScore = useCallback(async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    clearAutoStopTimer();

    const elapsedMs = Math.max(
      recorderState.durationMillis || 0,
      recordingStartedAtRef.current > 0
        ? Date.now() - recordingStartedAtRef.current
        : 0,
    );
    recordingStartedAtRef.current = 0;

    try {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      await recorder.stop();
      await restoreAudioRouting();

      const uri = recorder.uri;
      if (!uri) {
        if (mountedRef.current) {
          setErrorMessage("Could not capture audio. Please try again.");
        }
        return;
      }

      if (elapsedMs < MIN_RECORDING_MS) {
        void readAudioAsBase64AndCleanup(uri).catch(() => {});
        if (mountedRef.current) {
          setErrorMessage(
            "Hold on — speak for at least 1 second before tapping Stop.",
          );
        }
        return;
      }

      if (mountedRef.current) {
        setScoring(true);
        setErrorMessage(null);
        setQuotaHit(null);
      }

      const audioBase64 = await readAudioAsBase64AndCleanup(uri);
      const mimeType = Platform.OS === "web" ? "audio/webm" : "audio/mp4";

      const response = await PronunciationService.scoreAudio({
        expectedText,
        romanisedText: pronunciationGuide,
        sourceLanguage,
        targetLanguage,
        audioBase64,
        mimeType,
        durationMs: Math.min(elapsedMs, MAX_RECORDING_MS),
      });

      if (!mountedRef.current) return;
      setResult(response.result);
      if (response.quota) setQuotaInfo(response.quota);
      void recordStudyActivity();
      posthog?.capture("Pronunciation_Checked", {
        score: response.result.overallScore,
        heardSpeech: response.result.heardSpeech,
        targetLanguage,
      });
    } catch (err: any) {
      if (!mountedRef.current) return;
      if (err instanceof PronunciationQuotaError) {
        if (err.quota) setQuotaInfo(err.quota);
        setQuotaHit({
          message: err.message,
          isProCap: err.isProCap,
          isTrialCap: err.isTrialCap,
          encoreRequired: err.encoreRequired,
        });
        if (!err.isProCap) {
          posthog?.capture("Paywall_Hit", {
            reason: err.isTrialCap
              ? "pronunciation_trial_cap_reached"
              : "pronunciation_quota_exceeded",
            targetLanguage,
          });
        }
      } else {
        setErrorMessage(
          err?.message ?? "Could not score your pronunciation right now.",
        );
      }
    } finally {
      if (mountedRef.current) {
        setScoring(false);
      }
      stoppingRef.current = false;
    }
  }, [
    clearAutoStopTimer,
    recorderState.durationMillis,
    recorder,
    restoreAudioRouting,
    expectedText,
    pronunciationGuide,
    sourceLanguage,
    targetLanguage,
    recordStudyActivity,
    posthog,
  ]);

  const handleUpgrade = useCallback(async () => {
    if (paywallBusy) return;
    setPaywallBusy(true);
    try {
      const becamePro = await presentPaywall({ feature: "pronunciation" });
      if (becamePro) {
        setQuotaHit(null);
        setErrorMessage(null);
      }
    } catch (e: any) {
      Alert.alert(
        "Upgrade failed",
        e?.message ?? "Something went wrong. Please try again.",
      );
    } finally {
      setPaywallBusy(false);
    }
  }, [paywallBusy, presentPaywall]);

  const handleStartRecording = useCallback(async () => {
    if (scoring || recorderState.isRecording) return;
    if (!isPro) {
      await handleUpgrade();
      return;
    }
    setErrorMessage(null);
    setQuotaHit(null);

    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          "Microphone Access Needed",
          "Enable microphone access in Settings to check your pronunciation.",
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Open Settings",
              onPress: () => void Linking.openSettings(),
            },
          ],
        );
        return;
      }

      // Silence TTS & background music so only the learner's voice enters the mic.
      await SpeechService.stop();
      void pause().catch(() => {});

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      await recorder.prepareToRecordAsync();
      recorder.record();
      recordingStartedAtRef.current = Date.now();
      setResult(null);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

      clearAutoStopTimer();
      autoStopTimerRef.current = setTimeout(() => {
        autoStopTimerRef.current = null;
        void stopAndScore();
      }, MAX_RECORDING_MS);
    } catch (err: any) {
      await restoreAudioRouting();
      setErrorMessage(
        err?.message ?? "Could not start recording. Please try again.",
      );
    }
  }, [
    scoring,
    recorderState.isRecording,
    isPro,
    handleUpgrade,
    recorder,
    clearAutoStopTimer,
    stopAndScore,
    restoreAudioRouting,
  ]);

  const elapsedSec = Math.min(
    MAX_RECORDING_MS / 1000,
    (recorderState.durationMillis || 0) / 1000,
  );
  const recordingProgress = Math.min(1, elapsedSec / (MAX_RECORDING_MS / 1000));
  const scoreColor = result ? getScoreColor(result.overallScore) : accentColor;

  let pronunciationNotice: string | null = null;
  if (quotaInfo && !quotaHit && quotaInfo.limit > 0) {
    const isTrialQuota = quotaInfo.isTrial ?? isTrialActive;
    const remaining = Math.max(0, quotaInfo.limit - quotaInfo.used);
    const nearLimitThreshold = isTrialQuota ? 2 : 5;
    if (remaining <= nearLimitThreshold) {
      pronunciationNotice =
        remaining === 0
          ? isTrialQuota
            ? "No trial pronunciation checks left today"
            : "No pronunciation checks left today"
          : `${remaining} ${isTrialQuota ? "trial " : ""}pronunciation ${
              remaining === 1 ? "check" : "checks"
            } left today`;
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
          <View className="flex-row items-center justify-between px-5 pt-5 pb-3 border-b border-mine-border">
            <View className="flex-row items-center flex-1 pr-2">
              <View
                className="items-center justify-center w-10 h-10 mr-3 rounded-full"
                style={{ backgroundColor: `${accentColor}22` }}
              >
                <MaterialCommunityIcons
                  name="microphone-outline"
                  size={20}
                  color={accentColor}
                />
              </View>
              <View className="flex-1">
                <Text className="text-base font-outfit-bold text-mine-white">
                  Pronunciation Coach
                </Text>
                <Text className="text-xs font-sans text-mine-muted">
                  Shadow the phrase & get instant AI feedback
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={onClose}
              className="items-center justify-center border rounded-full w-9 h-9 border-mine-border bg-mine-input"
              accessibilityLabel="Close Pronunciation Coach"
            >
              <MaterialCommunityIcons name="close" size={18} color="#A1A1AA" />
            </TouchableOpacity>
          </View>

          <ScrollView
            contentContainerStyle={{ padding: 20, paddingBottom: 26 }}
            showsVerticalScrollIndicator={false}
          >
            {/* Target Phrase Card */}
            <View className="p-4 mb-5 border rounded-2xl border-mine-border bg-mine-bg">
              <Text className="text-[10px] tracking-widest uppercase font-outfit-bold text-mine-muted">
                Say This Aloud
              </Text>
              <Text
                className="mt-1.5 text-xl leading-7 font-outfit-bold"
                style={{ color: accentColor }}
              >
                {expectedText}
              </Text>
              {pronunciationGuide ? (
                <Text className="mt-1 text-xs font-outfit-medium text-mine-muted">
                  {pronunciationGuide}
                </Text>
              ) : null}

              <View className="mt-3">
                <PronunciationPlayButtons
                  id={`coach-ref-${expectedText}`}
                  text={expectedText}
                  sourceLanguage={sourceLanguage}
                  contextText={contextText}
                  pauseMusic
                  size="md"
                />
              </View>
            </View>

            {/* Recording Control or Loading or Quota Hit */}
            {quotaHit ? (
              <View className="items-center px-4 py-6 border rounded-2xl border-mine-border bg-mine-bg">
                <MaterialCommunityIcons
                  name={quotaHit.isProCap ? "clock-outline" : "star-outline"}
                  size={34}
                  color={accentColor}
                />
                <Text className="mt-3 text-lg text-center font-outfit-bold text-mine-white">
                  {quotaHit.isProCap
                    ? "Daily Encore Speaking Limit Reached"
                    : quotaHit.isTrialCap
                      ? "Daily Trial Speaking Limit Reached"
                      : "PolyTune Encore Required"}
                </Text>
                <Text className="mt-1.5 text-sm text-center font-sans text-mine-muted">
                  {quotaHit.message}
                </Text>
                {!quotaHit.isProCap && !isPaidPro ? (
                  <TouchableOpacity
                    onPress={() => void handleUpgrade()}
                    disabled={paywallBusy}
                    className="px-6 py-3 mt-5 rounded-pill"
                    style={{
                      backgroundColor: accentColor,
                      opacity: paywallBusy ? 0.65 : 1,
                    }}
                  >
                    <Text className="text-sm font-outfit-bold text-[#121212]">
                      {paywallBusy ? "Loading..." : "Unlock Encore"}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : scoring ? (
              <View className="items-center py-10 border rounded-2xl border-mine-border bg-mine-bg">
                <ActivityIndicator size="large" color={accentColor} />
                <Text className="mt-3 text-sm font-outfit-semibold text-mine-white">
                  Analyzing your pronunciation...
                </Text>
                <Text className="mt-1 text-xs font-sans text-mine-muted">
                  Checking vowels, stress, and rhythm
                </Text>
              </View>
            ) : (
              <View className="items-center p-5 border rounded-2xl border-mine-border bg-mine-bg">
                <TouchableOpacity
                  onPress={() => {
                    if (recorderState.isRecording) {
                      void stopAndScore();
                    } else {
                      void handleStartRecording();
                    }
                  }}
                  activeOpacity={0.82}
                  className="items-center justify-center w-20 h-20 rounded-full border-2"
                  style={
                    recorderState.isRecording
                      ? {
                          borderColor: "#EF4444",
                          backgroundColor: "#EF444428",
                        }
                      : {
                          borderColor: accentColor,
                          backgroundColor: `${accentColor}22`,
                        }
                  }
                  accessibilityLabel={
                    recorderState.isRecording
                      ? "Stop recording and score"
                      : "Start recording pronunciation"
                  }
                >
                  <MaterialCommunityIcons
                    name={recorderState.isRecording ? "stop" : "microphone"}
                    size={36}
                    color={recorderState.isRecording ? "#EF4444" : accentColor}
                  />
                </TouchableOpacity>

                <Text className="mt-3 text-sm font-outfit-bold text-mine-white">
                  {recorderState.isRecording
                    ? `Listening... ${elapsedSec.toFixed(1)}s / 12.0s`
                    : result
                      ? "Tap to try again"
                      : "Tap mic & speak aloud"}
                </Text>
                <Text className="mt-0.5 text-xs font-sans text-mine-muted">
                  {recorderState.isRecording
                    ? "Tap Stop when finished (max 12s)"
                    : "Music pauses automatically while you record"}
                </Text>

                {recorderState.isRecording ? (
                  <View className="w-full h-1.5 mt-4 overflow-hidden rounded-full bg-mine-card">
                    <View
                      className="h-full rounded-full bg-red-500"
                      style={{ width: `${Math.round(recordingProgress * 100)}%` }}
                    />
                  </View>
                ) : null}

                {errorMessage ? (
                  <Text className="mt-3 text-xs text-center font-sans text-red-400">
                    {errorMessage}
                  </Text>
                ) : null}
              </View>
            )}

            {/* Scored Feedback */}
            {result && !scoring && !recorderState.isRecording ? (
              <View className="mt-5 gap-4">
                <View
                  className="flex-row items-center p-4 border rounded-2xl bg-mine-bg"
                  style={{ borderColor: `${scoreColor}66` }}
                >
                  <View
                    className="items-center justify-center w-16 h-16 mr-4 border-2 rounded-full"
                    style={{
                      borderColor: scoreColor,
                      backgroundColor: `${scoreColor}1A`,
                    }}
                  >
                    <Text
                      className="text-xl font-outfit-bold"
                      style={{ color: scoreColor }}
                    >
                      {result.overallScore}
                    </Text>
                    <Text className="text-[9px] font-outfit-semibold text-mine-muted">
                      / 100
                    </Text>
                  </View>

                  <View className="flex-1">
                    <Text className="text-base font-outfit-bold text-mine-white">
                      {result.verdict}
                    </Text>
                    <Text className="mt-0.5 text-xs font-sans text-mine-muted">
                      {result.heardSpeech
                        ? "Word-by-word pronunciation breakdown below"
                        : "Try speaking closer to your device microphone"}
                    </Text>
                  </View>
                </View>

                {result.words.length > 0 ? (
                  <View>
                    <Text className="mb-2 text-xs tracking-wider uppercase font-outfit-bold text-mine-muted">
                      Word Breakdown
                    </Text>
                    <View className="flex-row flex-wrap gap-2">
                      {result.words.map((w, idx) => {
                        const st = WORD_STATUS_STYLES[w.status];
                        return (
                          <View
                            key={`${w.text}-${idx}`}
                            className="px-3 py-1.5 border rounded-xl"
                            style={{
                              borderColor: st.border,
                              backgroundColor: st.bg,
                            }}
                          >
                            <View className="flex-row items-center gap-1">
                              <MaterialCommunityIcons
                                name={st.icon}
                                size={13}
                                color={st.text}
                              />
                              <Text
                                className="text-xs font-outfit-bold"
                                style={{ color: st.text }}
                              >
                                {w.text}
                              </Text>
                            </View>
                            {w.note ? (
                              <Text className="mt-0.5 text-[11px] font-sans text-zinc-200">
                                {w.note}
                              </Text>
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  </View>
                ) : null}

                {result.tips.length > 0 ? (
                  <View className="p-4 border rounded-2xl border-mine-border bg-mine-input">
                    <Text className="text-xs tracking-wider uppercase font-outfit-bold text-mine-muted">
                      Coach Tips
                    </Text>
                    <View className="mt-2 gap-1.5">
                      {result.tips.map((tip, idx) => (
                        <View
                          key={`tip-${idx}`}
                          className="flex-row items-start gap-2"
                        >
                          <MaterialCommunityIcons
                            name="lightbulb-outline"
                            size={15}
                            color={accentColor}
                          />
                          <Text className="flex-1 text-xs leading-5 font-sans text-mine-white">
                            {tip}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}

            {pronunciationNotice ? (
              <Text className="mt-5 text-xs text-center font-sans text-mine-muted">
                {pronunciationNotice}
              </Text>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
