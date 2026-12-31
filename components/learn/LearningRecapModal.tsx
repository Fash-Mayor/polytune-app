import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { showAppAlert } from "../../utils/appAlert";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { captureRef, releaseCapture } from "react-native-view-shot";
import * as Sharing from "expo-sharing";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePostHog } from "posthog-react-native";
import { useTheme } from "../../hooks/useTheme";
import { usePurchases } from "../../hooks/usePurchases";
import { useLearning } from "../../hooks/useLearning";
import { getTargetLanguageMeta } from "../../constants/languages";
import { computeLearningRecap } from "../../utils/learningRecap";
import type { RecapThemeId, RecapTimeframe } from "../../types/learning";

const POLYTUNE_LOGO = require("../../assets/PolyTuneLogo.png");

type LearningRecapModalProps = {
  visible: boolean;
  onClose: () => void;
};

type RecapThemePalette = {
  id: RecapThemeId;
  label: string;
  isPro: boolean;
  cardBg: string;
  tileBg: string;
  border: string;
  accent: string;
  secondaryGlow: string;
  primaryText: string;
  muted: string;
  progressTrackBg: string;
};

export function LearningRecapModal({
  visible,
  onClose,
}: LearningRecapModalProps) {
  const { accentColor, colors, surface } = useTheme();
  const insets = useSafeAreaInsets();
  const posthog = usePostHog();
  const { isPro, presentPaywall } = usePurchases();
  const { vocab, knownWords, songProgress, stats, wordMasteryIndex } =
    useLearning();

  const [timeframe, setTimeframe] = useState<RecapTimeframe>("month");
  const [themeId, setThemeId] = useState<RecapThemeId>("signature");
  const [sharing, setSharing] = useState(false);
  const [paywallBusy, setPaywallBusy] = useState(false);
  const cardRef = useRef<View>(null);

  useEffect(() => {
    if (visible) {
      setThemeId("signature");
    }
  }, [visible]);

  const palettes = useMemo<RecapThemePalette[]>(
    () => [
      {
        id: "signature",
        label: "Signature",
        isPro: false,
        cardBg:
          colors.isLight || surface === "tinted" ? colors.bg : "#141416",
        tileBg:
          colors.isLight || surface === "tinted" ? colors.card : "#1F1F23",
        border: colors.isLight ? `${accentColor}55` : `${accentColor}66`,
        accent: accentColor,
        secondaryGlow: `${accentColor}20`,
        primaryText: colors.text,
        muted: colors.muted,
        progressTrackBg: colors.isLight
          ? "rgba(20, 20, 22, 0.10)"
          : "rgba(0, 0, 0, 0.40)",
      },
      {
        id: "midnight_gold",
        label: "Midnight Gold",
        isPro: true,
        cardBg: "#0D111C",
        tileBg: "#171E31",
        border: "#F59E0B77",
        accent: "#F59E0B",
        secondaryGlow: "#F59E0B22",
        primaryText: "#FFFFFF",
        muted: "#94A3B8",
        progressTrackBg: "rgba(0, 0, 0, 0.40)",
      },
      {
        id: "sunset_neon",
        label: "Sunset Neon",
        isPro: true,
        cardBg: "#1A0E1E",
        tileBg: "#291630",
        border: "#F43F5E77",
        accent: "#FB7185",
        secondaryGlow: "#F43F5E24",
        primaryText: "#FFFFFF",
        muted: "#C4B5FD",
        progressTrackBg: "rgba(0, 0, 0, 0.40)",
      },
      {
        id: "emerald_studio",
        label: "Studio Mint",
        isPro: true,
        cardBg: "#0A1914",
        tileBg: "#122B22",
        border: "#10B98177",
        accent: "#34D399",
        secondaryGlow: "#10B98124",
        primaryText: "#FFFFFF",
        muted: "#A7F3D0",
        progressTrackBg: "rgba(0, 0, 0, 0.40)",
      },
    ],
    [accentColor, colors, surface],
  );

  const activePalette = useMemo(
    () => palettes.find((p) => p.id === themeId) ?? palettes[0]!,
    [palettes, themeId],
  );

  const recap = useMemo(() => {
    if (!visible) {
      return {
        timeframe,
        periodLabel: "All-Time",
        wordsLearned: 0,
        knownWordsCount: 0,
        songsStudied: 0,
        quizzesCompleted: 0,
        totalReviews: 0,
        currentStreak: 0,
        longestStreak: 0,
        topTrack: null,
        topLanguage: null,
      };
    }
    return computeLearningRecap({
      timeframe,
      vocab,
      knownWords,
      songProgress,
      stats,
      wordMasteryIndex,
    });
  }, [visible, timeframe, vocab, knownWords, songProgress, stats, wordMasteryIndex]);

  const topLangMeta = recap.topLanguage
    ? getTargetLanguageMeta(recap.topLanguage)
    : null;

  const handleSelectTheme = useCallback(
    async (palette: RecapThemePalette) => {
      if (palette.isPro && !isPro) {
        if (paywallBusy) return;
        setPaywallBusy(true);
        posthog?.capture("Paywall_Hit", {
          reason: `recap_theme_${palette.id}`,
        });
        try {
          const becamePro = await presentPaywall({ feature: "recap_palette" });
          if (becamePro) {
            setThemeId(palette.id);
          }
        } catch (e: any) {
          showAppAlert(
            "Upgrade failed",
            e?.message ?? "Something went wrong. Please try again.",
          );
        } finally {
          setPaywallBusy(false);
        }
        return;
      }

      void Haptics.selectionAsync().catch(() => {});
      setThemeId(palette.id);
    },
    [isPro, paywallBusy, posthog, presentPaywall],
  );

  const handleShareCard = useCallback(async () => {
    if (sharing || !cardRef.current) return;
    setSharing(true);
    let capturedUri: string | null = null;
    try {
      const available = await Sharing.isAvailableAsync();
      if (!available) {
        showAppAlert(
          "Sharing unavailable",
          "Native image sharing isn't supported on this device.",
        );
        return;
      }

      capturedUri = await captureRef(cardRef, {
        format: "png",
        quality: 1,
        result: "tmpfile",
        fileName: "polytune-learning-recap",
      });

      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});

      await Sharing.shareAsync(capturedUri, {
        mimeType: "image/png",
        dialogTitle: `Share your ${recap.periodLabel} PolyTune Recap`,
        UTI: "public.png",
      });

      posthog?.capture("Learning_Recap_Shared", {
        timeframe,
        themeId,
        wordsLearned: recap.wordsLearned,
        songsStudied: recap.songsStudied,
      });
    } catch (err: any) {
      showAppAlert(
        "Share failed",
        err?.message ?? "Could not capture your recap card right now.",
      );
    } finally {
      if (capturedUri) {
        try {
          releaseCapture(capturedUri);
        } catch {
          // Ignore cleanup failure.
        }
      }
      setSharing(false);
    }
  }, [
    sharing,
    recap.periodLabel,
    recap.wordsLearned,
    recap.songsStudied,
    posthog,
    timeframe,
    themeId,
  ]);

  const headline =
    recap.wordsLearned > 0 || recap.songsStudied > 0
      ? `I learned ${recap.wordsLearned} ${
          recap.wordsLearned === 1 ? "word" : "words"
        } from ${recap.songsStudied} ${
          recap.songsStudied === 1 ? "song" : "songs"
        }`
      : "Starting my language journey through music";

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View
        className="justify-end flex-1 bg-black/85"
        style={{
          paddingHorizontal: 12,
          paddingTop: insets.top + 16,
          paddingBottom: Math.max(insets.bottom + 12, 20),
        }}
      >
        <Pressable className="flex-1" onPress={onClose} />

        <View
          className="w-full overflow-hidden border rounded-3xl border-mine-border bg-mine-card"
          style={{ maxHeight: "92%" }}
        >
          {/* Header */}
          <View className="flex-row items-center justify-between px-5 pt-5 pb-3 border-b border-mine-border">
            <View className="flex-row items-center">
              <View
                className="items-center justify-center w-9 h-9 mr-3 rounded-full"
                style={{ backgroundColor: `${accentColor}22` }}
              >
                <MaterialCommunityIcons
                  name="share-variant-outline"
                  size={19}
                  color={accentColor}
                />
              </View>
              <View>
                <Text className="text-base font-outfit-bold text-mine-white">
                  Learning Recap
                </Text>
                <Text className="text-xs font-sans text-mine-muted">
                  Export a card for Stories, X, or WhatsApp
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={onClose}
              className="items-center justify-center border rounded-full w-9 h-9 border-mine-border bg-mine-input"
              accessibilityLabel="Close Learning Recap"
            >
              <MaterialCommunityIcons name="close" size={18} color="#A1A1AA" />
            </TouchableOpacity>
          </View>

          <ScrollView
            contentContainerStyle={{ padding: 18, paddingBottom: 24 }}
            showsVerticalScrollIndicator={false}
          >
            {/* Timeframe Switcher */}
            <View className="flex-row p-1 mb-4 border rounded-2xl border-mine-border bg-mine-bg">
              <TouchableOpacity
                onPress={() => setTimeframe("month")}
                activeOpacity={0.8}
                className="flex-1 py-2 rounded-xl items-center"
                style={
                  timeframe === "month"
                    ? { backgroundColor: `${accentColor}24` }
                    : undefined
                }
              >
                <Text
                  className="text-xs font-outfit-bold"
                  style={{
                    color: timeframe === "month" ? accentColor : "#A1A1AA",
                  }}
                >
                  This Month
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setTimeframe("all")}
                activeOpacity={0.8}
                className="flex-1 py-2 rounded-xl items-center"
                style={
                  timeframe === "all"
                    ? { backgroundColor: `${accentColor}24` }
                    : undefined
                }
              >
                <Text
                  className="text-xs font-outfit-bold"
                  style={{
                    color: timeframe === "all" ? accentColor : "#A1A1AA",
                  }}
                >
                  All-Time
                </Text>
              </TouchableOpacity>
            </View>

            {/* Capturable Share Card */}
            <View
              ref={cardRef}
              collapsable={false}
              className="overflow-hidden rounded-3xl border p-5"
              style={{
                backgroundColor: activePalette.cardBg,
                borderColor: activePalette.border,
              }}
            >
              {/* Brand & Period Header */}
              <View className="flex-row items-center justify-between">
                <View className="flex-row items-center gap-2">
                  <Image
                    source={POLYTUNE_LOGO}
                    style={{ width: 22, height: 22 }}
                    resizeMode="contain"
                  />
                  <Text
                    className="text-xs tracking-widest uppercase font-outfit-bold"
                    style={{ color: activePalette.primaryText }}
                  >
                    POLYTUNE
                  </Text>
                </View>

                <View
                  className="px-2.5 py-1 rounded-full"
                  style={{ backgroundColor: activePalette.secondaryGlow }}
                >
                  <Text
                    className="text-[11px] font-outfit-bold"
                    style={{ color: activePalette.accent }}
                  >
                    {recap.periodLabel}
                  </Text>
                </View>
              </View>

              {/* Hero Headline */}
              <Text
                className="mt-4 text-2xl leading-8 font-outfit-bold"
                style={{ color: activePalette.primaryText }}
              >
                {headline}
              </Text>
              {topLangMeta ? (
                <Text
                  className="mt-1 text-xs font-outfit-medium"
                  style={{ color: activePalette.muted }}
                >
                  Studying with {topLangMeta.name} translations
                </Text>
              ) : null}

              {/* 2x2 Metrics Grid */}
              <View className="mt-5 gap-2.5">
                <View className="flex-row gap-2.5">
                  <View
                    className="flex-1 p-3.5 rounded-2xl"
                    style={{ backgroundColor: activePalette.tileBg }}
                  >
                    <Text
                      className="text-2xl font-outfit-bold"
                      style={{ color: activePalette.accent }}
                    >
                      {recap.knownWordsCount}
                    </Text>
                    <Text
                      className="mt-0.5 text-[11px] font-outfit-medium"
                      style={{ color: activePalette.muted }}
                    >
                      Known Words
                    </Text>
                  </View>

                  <View
                    className="flex-1 p-3.5 rounded-2xl"
                    style={{ backgroundColor: activePalette.tileBg }}
                  >
                    <View className="flex-row items-center gap-1">
                      <MaterialCommunityIcons
                        name="fire"
                        size={20}
                        color="#F97316"
                      />
                      <Text
                        className="text-2xl font-outfit-bold"
                        style={{ color: activePalette.primaryText }}
                      >
                        {recap.currentStreak}
                      </Text>
                    </View>
                    <Text
                      className="mt-0.5 text-[11px] font-outfit-medium"
                      style={{ color: activePalette.muted }}
                    >
                      Day Streak (Best {Math.max(recap.longestStreak, recap.currentStreak)})
                    </Text>
                  </View>
                </View>

                <View className="flex-row gap-2.5">
                  <View
                    className="flex-1 p-3.5 rounded-2xl"
                    style={{ backgroundColor: activePalette.tileBg }}
                  >
                    <Text
                      className="text-2xl font-outfit-bold"
                      style={{ color: activePalette.primaryText }}
                    >
                      {recap.songsStudied}
                    </Text>
                    <Text
                      className="mt-0.5 text-[11px] font-outfit-medium"
                      style={{ color: activePalette.muted }}
                    >
                      Songs Studied
                    </Text>
                  </View>

                  <View
                    className="flex-1 p-3.5 rounded-2xl"
                    style={{ backgroundColor: activePalette.tileBg }}
                  >
                    <Text
                      className="text-2xl font-outfit-bold"
                      style={{ color: activePalette.primaryText }}
                    >
                      {recap.totalReviews}
                    </Text>
                    <Text
                      className="mt-0.5 text-[11px] font-outfit-medium"
                      style={{ color: activePalette.muted }}
                    >
                      Flashcard Reviews
                    </Text>
                  </View>
                </View>
              </View>

              {/* Top Mastered Track */}
              {recap.topTrack ? (
                <View
                  className="mt-3 p-3.5 rounded-2xl border"
                  style={{
                    backgroundColor: activePalette.tileBg,
                    borderColor: `${activePalette.accent}44`,
                  }}
                >
                  <View className="flex-row items-center justify-between">
                    <Text
                      className="text-[10px] tracking-widest uppercase font-outfit-bold"
                      style={{ color: activePalette.accent }}
                    >
                      Top Mastered Track
                    </Text>
                    {recap.topTrack.cefrLevel ? (
                      <Text
                        className="text-[10px] font-outfit-bold"
                        style={{ color: activePalette.muted }}
                      >
                        {recap.topTrack.cefrLevel}
                      </Text>
                    ) : null}
                  </View>
                  <Text
                    className="mt-1 text-base font-outfit-bold"
                    style={{ color: activePalette.primaryText }}
                    numberOfLines={1}
                  >
                    {recap.topTrack.trackTitle}
                  </Text>
                  <Text
                    className="text-xs font-sans"
                    style={{ color: activePalette.muted }}
                    numberOfLines={1}
                  >
                    {recap.topTrack.artistName}
                  </Text>
                  <View className="flex-row items-center gap-2 mt-2.5">
                    <View
                      className="flex-1 h-1.5 overflow-hidden rounded-full"
                      style={{ backgroundColor: activePalette.progressTrackBg }}
                    >
                      <View
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, Math.max(8, recap.topTrack.masteryPercent))}%`,
                          backgroundColor: activePalette.accent,
                        }}
                      />
                    </View>
                    <Text
                      className="text-xs font-outfit-bold"
                      style={{ color: activePalette.accent }}
                    >
                      {recap.topTrack.masteryPercent}%
                    </Text>
                  </View>
                </View>
              ) : null}

              {/* Footer */}
              <Text
                className="mt-4 text-center text-[10px] tracking-wider font-outfit-semibold"
                style={{ color: activePalette.muted }}
              >
                polytune.app
              </Text>
            </View>

            {/* Card Theme Picker */}
            <Text className="mt-5 mb-2 text-xs tracking-wider uppercase font-outfit-bold text-mine-muted">
              Card Theme
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {palettes.map((palette) => {
                const selected = palette.id === themeId;
                return (
                  <TouchableOpacity
                    key={palette.id}
                    onPress={() => void handleSelectTheme(palette)}
                    activeOpacity={0.8}
                    className="flex-row items-center px-3 py-2 border rounded-full"
                    style={{
                      borderColor: selected ? palette.accent : colors.border,
                      backgroundColor: selected
                        ? `${palette.accent}22`
                        : colors.surface,
                    }}
                  >
                    <View
                      className="w-3 h-3 mr-2 rounded-full"
                      style={{ backgroundColor: palette.accent }}
                    />
                    <Text className="text-xs font-outfit-semibold text-mine-white">
                      {palette.label}
                    </Text>
                    {palette.isPro && !isPro ? (
                      <MaterialCommunityIcons
                        name="crown"
                        size={12}
                        color={palette.accent}
                        style={{ marginLeft: 5 }}
                      />
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Share CTA */}
            <TouchableOpacity
              onPress={() => void handleShareCard()}
              disabled={sharing}
              activeOpacity={0.85}
              className="flex-row items-center justify-center py-4 mt-5 rounded-2xl"
              style={{
                backgroundColor: accentColor,
                opacity: sharing ? 0.65 : 1,
              }}
            >
              {sharing ? (
                <ActivityIndicator size="small" color={colors.onAccent} />
              ) : (
                <>
                  <MaterialCommunityIcons
                    name="share-variant"
                    size={19}
                    color={colors.onAccent}
                  />
                  <Text
                    className="ml-2 text-sm font-outfit-bold"
                    style={{ color: colors.onAccent }}
                  >
                    Share Recap Card
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
