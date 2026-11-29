import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePostHog } from "posthog-react-native";
import { FloatingLyricActions } from "../../components/now-playing/FloatingLyricActions";
import { LyricsList } from "../../components/now-playing/LyricsList";
import { NowPlayingCard } from "../../components/now-playing/NowPlayingCard";
import { PrimaryActionButton } from "../../components/now-playing/PrimaryActionButton";
import { SqueezedTrackHeader } from "../../components/now-playing/SqueezedTrackHeader";
import { LanguagePickerModal } from "../../components/LanguagePickerModal";
import { PrivacyPermissionModal } from "../../components/PrivacyPermissionModal";
import { SyncIssueModal } from "../../components/SyncIssueModal";
import { getTargetLanguageMeta } from "../../constants/languages";
import { useLyricsStream } from "../../hooks/useLyricsStream";
import { useMediaSession } from "../../hooks/useMediaSession";
import { usePlaybackPosition } from "../../hooks/usePlaybackPosition";
import { useResponsiveLayout } from "../../hooks/useResponsiveLayout";
import {
  isNotificationAccessEnabled,
  openNotificationAccessSettings,
  skipToNext,
  skipToPrevious,
  togglePlayback,
} from "../../modules/expo-ambient-listener";
import { estimateDurationMs } from "../../utils/estimateDuration";
import { ReportingService } from "../../services/reportingService";
import { useTheme } from "../../hooks/useTheme";
import { usePreferences } from "../../hooks/usePreferences";
import { useDominantColor } from "../../hooks/useDominantColor";
import { usePurchases } from "../../hooks/usePurchases";

const TRANSITION_MS = 480;

export default function NowPlayingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { accentColor } = useTheme();
  const {
    karaokeMode,
    lineLayout,
    targetLanguage,
    setTargetLanguage,
    preferencesLoaded,
  } = usePreferences();
  const targetLangMeta = getTargetLanguageMeta(targetLanguage);
  const progress = useSharedValue(0);
  const { isCompact, artSize, cardPadding, sectionGap, playButtonSize } =
    useResponsiveLayout();

  const [listeningEnabled, setListeningEnabled] = useState(false);
  const [isRomanized, setIsRomanized] = useState(false);
  const [resyncing, setResyncing] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [showSyncIssueModal, setShowSyncIssueModal] = useState(false);
  const [showLanguagePicker, setShowLanguagePicker] = useState(false);
  const [lyricsVisible, setLyricsVisible] = useState(false);
  const posthog = usePostHog();
  const lastTrackedTitleRef = useRef<string | null>(null);

  useEffect(() => {
    setIsRomanized(false);
  }, [lineLayout]);

  const onlyRomanizedEnabled =
    lineLayout.includes("r") && !lineLayout.includes("o");
  const showingRomanized = onlyRomanizedEnabled ? !isRomanized : isRomanized;

  useEffect(() => {
    const verify = async () => {
      const granted = await isNotificationAccessEnabled();
      if (!granted) {
        router.replace("/");
        return;
      }
      setListeningEnabled(true);
    };

    verify();

    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") verify();
    });
    return () => sub.remove();
  }, [router]);

  const { track, isPlaying, osPositionMs, refresh } = useMediaSession({
    enabled: listeningEnabled,
  });
  const trackKey = track ? `${track.title}::${track.artist}` : null;

  // Only extract when Karaoke Mode is actually on - no point paying for
  // native color extraction on every track change otherwise.
  const dominantColor = useDominantColor(
    karaokeMode ? track?.albumArt : undefined,
  );
  const lyricsBackgroundColor = karaokeMode ? dominantColor : "#121212";

  useEffect(() => {
    if (!track?.title) {
      lastTrackedTitleRef.current = null;
      return;
    }

    if (lastTrackedTitleRef.current === track.title) return;

    lastTrackedTitleRef.current = track.title;
    posthog?.capture("Song_Detected", {
      artist: track.artist || "Unknown Artist",
    });
  }, [posthog, track?.title]);

  // Wait for persisted preferences to hydrate before opening the lyrics stream
  // so a saved non-English targetLanguage never fires a throwaway "en" request.
  const canStreamLyrics = listeningEnabled && preferencesLoaded;
  const {
    lyricsData,
    fetchingLyrics,
    isSynced,
    lyricsSource,
    quotaExceeded,
    lyricsError,
    isOfflineSaved,
    toggleOffline,
    refetch,
  } = useLyricsStream(
    canStreamLyrics ? track?.title : undefined,
    canStreamLyrics ? track?.artist : undefined,
    targetLanguage,
  );
  const { isPro, presentPaywall } = usePurchases();
  const [isPaywallBusy, setIsPaywallBusy] = useState(false);

  const handleUpgradeFromPaywallHit = async () => {
    setIsPaywallBusy(true);
    try {
      const becamePro = await presentPaywall();
      if (becamePro) refetch();
    } catch (e: any) {
      Alert.alert("Upgrade failed", e?.message ?? "Something went wrong. Please try again.");
    } finally {
      setIsPaywallBusy(false);
    }
  };

  const handleToggleOffline = async () => {
    // Offline saving is the premium hook (Reads/me.md) - a free user tapping
    // it is the upsell moment, not a hidden/disabled control.
    if (!isPro) {
      try {
        await presentPaywall();
      } catch (e: any) {
        Alert.alert("Upgrade failed", e?.message ?? "Something went wrong. Please try again.");
      }
      return;
    }
    await toggleOffline();
  };

  const { playbackPositionMs, resync } = usePlaybackPosition(
    isPlaying,
    trackKey,
    osPositionMs,
  );

  const durationMs = estimateDurationMs(lyricsData, playbackPositionMs);
  const hasTrack = track != null;

  const openLyrics = useCallback(() => {
    setLyricsVisible(true);
    progress.value = withTiming(1, {
      duration: TRANSITION_MS,
      easing: Easing.out(Easing.cubic),
    });
  }, [progress]);

  const closeLyrics = useCallback(() => {
    progress.value = withTiming(
      0,
      { duration: TRANSITION_MS, easing: Easing.out(Easing.cubic) },
      (finished) => {
        if (finished) runOnJS(setLyricsVisible)(false);
      },
    );
  }, [progress]);

  const handlePrimaryAction = async () => {
    if (!hasTrack) {
      await refresh();
      return;
    }
    openLyrics();
  };

  const handleResync = async () => {
    setResyncing(true);
    try {
      const hasAccess = await isNotificationAccessEnabled();
      if (!hasAccess) {
        setShowPrivacyModal(true);
        return;
      }
      await refresh();
      await resync();
      refetch();
    } finally {
      setResyncing(false);
    }
  };

  const handleSyncIssue = () => {
    if (!track?.title || !track?.artist) return;
    setShowSyncIssueModal(true);
  };

  const handleSubmitSyncIssue = async (note: string) => {
    if (!track?.title || !track?.artist) return;
    await ReportingService.reportSyncIssue(track.title, track.artist, note);
  };

  const handleTogglePlayback = async () => {
    try {
      await togglePlayback();
    } catch (error) {
      console.error("togglePlayback failed:", error);
    }
  };

  const handleSkipNext = async () => {
    try {
      await skipToNext();
    } catch (error) {
      console.error("skipToNext failed:", error);
    }
  };

  const handleSkipPrevious = async () => {
    try {
      await skipToPrevious();
    } catch (error) {
      console.error("skipToPrevious failed:", error);
    }
  };

  const headerAnimatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.35, 1], [0, 0, 1]),
    transform: [{ translateY: interpolate(progress.value, [0, 1], [-16, 0]) }],
    pointerEvents: progress.value > 0.5 ? "auto" : "none",
  }));

  const dashboardAnimatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.55], [1, 0]),
    transform: [
      { translateY: interpolate(progress.value, [0, 1], [0, -48]) },
      { scale: interpolate(progress.value, [0, 1], [1, 0.94]) },
    ],
    pointerEvents: progress.value < 0.45 ? "auto" : "none",
  }));

  const lyricsAnimatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.35, 1], [0, 1]),
    transform: [{ translateY: interpolate(progress.value, [0, 1], [100, 0]) }],
    pointerEvents: progress.value > 0.55 ? "auto" : "none",
  }));

  const showLoading =
    lyricsVisible && fetchingLyrics && (!lyricsData || lyricsData.length === 0);

  if (!listeningEnabled) {
    return (
      <View className="items-center justify-center flex-1 bg-mine-bg">
        <ActivityIndicator size="large" color="#22C55E" />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-mine-bg" style={{ paddingTop: insets.top }}>
      <Animated.View
        style={headerAnimatedStyle}
        className="absolute top-0 left-0 right-0 z-20"
        pointerEvents="box-none"
      >
        <View style={{ paddingTop: insets.top }}>
          <SqueezedTrackHeader
            track={track}
            onPress={closeLyrics}
            onResync={handleResync}
            resyncing={resyncing}
            targetLanguage={targetLanguage}
            onPressLanguage={() => setShowLanguagePicker(true)}
          />
        </View>
      </Animated.View>

      <Animated.View style={[dashboardAnimatedStyle, { flex: 1 }]}>
        <View
          className="justify-center flex-1 min-h-0"
          style={{ paddingTop: 4 }}
        >
          <NowPlayingCard
            track={track}
            isPlaying={isPlaying}
            positionMs={playbackPositionMs}
            durationMs={durationMs}
            onTogglePlayback={handleTogglePlayback}
            onSkipNext={handleSkipNext}
            onSkipPrevious={handleSkipPrevious}
            artSize={artSize}
            padding={cardPadding}
            playButtonSize={playButtonSize}
            isCompact={isCompact}
          />
        </View>

        <View
          className="flex-shrink-0"
          style={{ paddingBottom: sectionGap, paddingTop: sectionGap }}
        >
          <PrimaryActionButton
            hasTrack={hasTrack}
            onPress={handlePrimaryAction}
            compact={isCompact}
          />
        </View>
      </Animated.View>

      {lyricsVisible && (
        <Animated.View
          style={[
            lyricsAnimatedStyle,
            {
              position: "absolute",
              top: insets.top + 56,
              left: 0,
              right: 0,
              bottom: 0,
              // Karaoke Mode: themed by the album art's dominant color
              // instead of flat black. Falls back to mine-bg when off.
              backgroundColor: lyricsBackgroundColor,
            },
          ]}
          className="z-10"
        >
          {showLoading ? (
            <View className="items-center justify-center flex-1">
              <ActivityIndicator size="large" color={accentColor} />
              <Text className="mt-4 text-sm italic font-sans text-mine-muted">
                {targetLanguage === "en"
                  ? "Streaming translations from cloud..."
                  : `Translating to ${targetLangMeta.name}...`}
              </Text>
            </View>
          ) : lyricsData && lyricsData.length > 0 ? (
            <LyricsList
              key={`${trackKey ?? "none"}::${targetLanguage}`}
              trackKey={`${trackKey ?? ""}::${targetLanguage}`}
              lyricsData={lyricsData}
              playbackPositionMs={playbackPositionMs}
              isPlaying={isPlaying}
              isRomanized={isRomanized}
              isSynced={isSynced}
              lyricsSource={lyricsSource}
              karaokeMode={karaokeMode}
            />
          ) : quotaExceeded ? (
            <View className="items-center justify-center flex-1 px-8">
              <MaterialCommunityIcons name="star-outline" size={40} color={accentColor} />
              <Text className="mt-4 text-lg text-center font-outfit-bold text-mine-white">
                Daily free limit reached
              </Text>
              <Text className="mt-2 text-sm text-center font-sans text-mine-muted">
                You've used today's 3 free translations for new tracks.
                Upgrade to Pro for unlimited translations — cached tracks
                still stream free.
              </Text>
              <TouchableOpacity
                onPress={handleUpgradeFromPaywallHit}
                disabled={isPaywallBusy}
                className="px-6 py-3 mt-6 rounded-pill"
                style={{ backgroundColor: accentColor, opacity: isPaywallBusy ? 0.6 : 1 }}
              >
                <Text className="text-sm font-outfit-semibold text-mine-bg">
                  {isPaywallBusy ? "Loading..." : "Upgrade to Pro"}
                </Text>
              </TouchableOpacity>
            </View>
          ) : lyricsError ? (
            <View className="items-center justify-center flex-1 px-8">
              <Text className="text-base text-center font-sans text-mine-muted">
                {lyricsError}
              </Text>
            </View>
          ) : (
            <View className="items-center justify-center flex-1 px-8">
              <Text className="text-base text-center font-sans text-mine-muted">
                {track
                  ? "No lyrics found for this track. Tap sync to retry."
                  : "Start playing music to see synced lyrics."}
              </Text>
            </View>
          )}

          <FloatingLyricActions
            isRomanized={showingRomanized}
            onToggleRomanize={() => setIsRomanized((prev) => !prev)}
            onReportSyncIssue={handleSyncIssue}
            isOfflineSaved={isOfflineSaved}
            onToggleOffline={handleToggleOffline}
          />
        </Animated.View>
      )}

      <PrivacyPermissionModal
        visible={showPrivacyModal}
        onClose={() => setShowPrivacyModal(false)}
        onConfirm={async () => {
          setShowPrivacyModal(false);
          await openNotificationAccessSettings();
        }}
      />

      <SyncIssueModal
        visible={showSyncIssueModal}
        trackTitle={track?.title ?? "Unknown track"}
        trackArtist={track?.artist ?? "Unknown artist"}
        onClose={() => setShowSyncIssueModal(false)}
        onSubmit={handleSubmitSyncIssue}
      />

      <LanguagePickerModal
        visible={showLanguagePicker}
        selectedLanguage={targetLanguage}
        onSelect={setTargetLanguage}
        onClose={() => setShowLanguagePicker(false)}
      />
    </View>
  );
}
