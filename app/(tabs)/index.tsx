import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Keyboard,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { showAppAlert } from "../../utils/appAlert";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useIsFocused, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePostHog } from "posthog-react-native";
import { FloatingLyricActions } from "../../components/now-playing/FloatingLyricActions";
import { KaraokeBackdrop } from "../../components/now-playing/KaraokeBackdrop";
import { LyricDeepDiveModal } from "../../components/now-playing/LyricDeepDiveModal";
import type { LoopSelectionMode } from "../../components/now-playing/LyricLine";
import { LyricsList } from "../../components/now-playing/LyricsList";
import {
  ManualTrackCard,
  type ManualLookupEntry,
} from "../../components/now-playing/ManualTrackCard";
import { MusicDetectionHelpModal } from "../../components/now-playing/MusicDetectionHelpModal";
import { NotificationAccessDisclosureModal } from "../../components/now-playing/NotificationAccessDisclosureModal";
import { NowPlayingCard } from "../../components/now-playing/NowPlayingCard";
import { PrimaryActionButton } from "../../components/now-playing/PrimaryActionButton";
import {
  MAX_SHARE_LYRIC_LINES,
  ShareLyricsCardModal,
  type ShareLyricsSnapshot,
} from "../../components/now-playing/ShareLyricsCardModal";
import {
  SongLessonModal,
  type SongLessonSnapshot,
} from "../../components/now-playing/SongLessonModal";
import { SongStudyBar } from "../../components/now-playing/SongStudyBar";
import { StudyModePickerModal } from "../../components/now-playing/StudyModePickerModal";
import { SqueezedTrackHeader } from "../../components/now-playing/SqueezedTrackHeader";
import { LanguagePickerModal } from "../../components/LanguagePickerModal";
import { SyncIssueModal } from "../../components/SyncIssueModal";
import {
  getTargetLanguageMeta,
  type TargetLanguageCode,
} from "../../constants/languages";
import { useLyricsStream } from "../../hooks/useLyricsStream";
import { useMediaSession } from "../../hooks/useMediaSession";
import { usePlaybackPosition } from "../../hooks/usePlaybackPosition";
import { useResponsiveLayout } from "../../hooks/useResponsiveLayout";
import {
  isNotificationAccessEnabled,
  openNotificationAccessSettings,
  pause,
  play,
  seekTo,
  skipToNext,
  skipToPrevious,
  togglePlayback,
} from "../../modules/expo-ambient-listener";
import { formatTrialRemaining } from "../../utils/entitlement";
import { estimateDurationMs } from "../../utils/estimateDuration";
import { findActiveLineIndex } from "../../utils/lyricSync";
import {
  computeLoopRange,
  DEFAULT_LOOP_SEEK_COOLDOWN_MS,
  shouldTriggerLoopWrap,
  type LoopRange,
} from "../../utils/loopController";
import {
  buildCanonicalSongKey,
  computeSongMasteryFromKeyWords,
  countRecognizedWordsInLyrics,
  isVocabItemKnown,
  shouldShowPostSongQuizNudge,
} from "../../utils/songMastery";
import { ReportingService } from "../../services/reportingService";
import { ReminderService } from "../../services/reminderService";
import { formatTrialAlertBannerText } from "../../utils/trialAlerts";
import { mergeDisplayLineOrder } from "../../utils/lineLayout";
import { useTheme } from "../../hooks/useTheme";
import { usePreferences } from "../../hooks/usePreferences";
import { useDominantColor } from "../../hooks/useDominantColor";
import { usePurchases } from "../../hooks/usePurchases";
import { useLearning } from "../../hooks/useLearning";
import type { CurrentTrack } from "../../types/media";

const TRANSITION_MS = 480;
const SEEK_TOAST_DURATION_MS = 2_500;
const MANUAL_LOOKUPS_STORAGE_KEY = "@polytune:manual_lookups_v1";
const MAX_RECENT_MANUAL_LOOKUPS = 6;

export default function NowPlayingScreen() {
  const router = useRouter();
  const isScreenFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { accentColor, colors } = useTheme();
  const {
    karaokeMode,
    autoDetectEnabled,
    setAutoDetectEnabled,
    lineLayout,
    targetLanguage,
    studyMode,
    setStudyMode,
    deepDiveHintDismissed,
    dismissDeepDiveHint,
    languageOnboardingCompleted,
    completeLanguageOnboarding,
    preferencesLoaded,
  } = usePreferences();
  const { vocab, knownWords, getSongProgress, wordMasteryIndex } =
    useLearning();
  const targetLangMeta = getTargetLanguageMeta(targetLanguage);
  const progress = useSharedValue(0);
  const {
    width: screenWidth,
    isCompact,
    artSize,
    cardPadding,
    sectionGap,
    playButtonSize,
  } = useResponsiveLayout();

  const modeProgress = useSharedValue(0); // 0 = Now Playing, 1 = Search
  const [dashboardPaneWidth, setDashboardPaneWidth] = useState(screenWidth);
  const paneWidthShared = useSharedValue(screenWidth);
  const [pillInnerWidth, setPillInnerWidth] = useState(0);
  const pillHalfWidthShared = useSharedValue(0);

  useEffect(() => {
    setDashboardPaneWidth(screenWidth);
    paneWidthShared.value = screenWidth;
  }, [screenWidth, paneWidthShared]);

  const [permissionChecked, setPermissionChecked] = useState(false);
  const [hasNotificationAccess, setHasNotificationAccess] = useState(false);
  const [inputMode, setInputMode] = useState<"auto" | "manual">("auto");
  const prevHasNotificationAccessRef = useRef<boolean | null>(null);
  const [manualTrack, setManualTrack] = useState<CurrentTrack | null>(null);
  const [recentManualLookups, setRecentManualLookups] = useState<
    ManualLookupEntry[]
  >([]);
  const [isRomanized, setIsRomanized] = useState(false);
  const [resyncing, setResyncing] = useState(false);
  const [showDetectionHelp, setShowDetectionHelp] = useState(false);
  const [showNotificationDisclosure, setShowNotificationDisclosure] =
    useState(false);
  const [showSyncIssueModal, setShowSyncIssueModal] = useState(false);
  const [showStudyModePicker, setShowStudyModePicker] = useState(false);
  const [showLanguageOnboarding, setShowLanguageOnboarding] = useState(false);
  const [deepDiveLineIndex, setDeepDiveLineIndex] = useState<number | null>(null);
  const [songLessonSnapshot, setSongLessonSnapshot] =
    useState<SongLessonSnapshot | null>(null);
  const [songLessonInitialTab, setSongLessonInitialTab] = useState<
    "briefing" | "quiz"
  >("briefing");
  const [dismissedQuizNudgeKeys, setDismissedQuizNudgeKeys] = useState<
    Record<string, boolean>
  >({});
  const [lyricsVisible, setLyricsVisible] = useState(false);
  const [squeezedHeaderHeight, setSqueezedHeaderHeight] = useState(69);
  const [appIsActive, setAppIsActive] = useState(
    AppState.currentState === "active",
  );

  // Phase 2B Tap-to-Seek & Chorus A/B Loop state
  const [seekVersion, setSeekVersion] = useState(0);
  const [lyricOffsetMs, setLyricOffsetMs] = useState(0);
  const [loopSelectionMode, setLoopSelectionMode] =
    useState<LoopSelectionMode>("idle");
  const [loopAnchorIndex, setLoopAnchorIndex] = useState<number | null>(null);
  const [loopRange, setLoopRange] = useState<LoopRange | null>(null);
  const [seekToastMessage, setSeekToastMessage] = useState<string | null>(null);

  // Share Lyrics Card inline selection & preview snapshot state
  const [shareSelectionMode, setShareSelectionMode] = useState(false);
  const [shareSelectedIndices, setShareSelectedIndices] = useState<number[]>(
    [],
  );
  const [shareCardSnapshot, setShareCardSnapshot] =
    useState<ShareLyricsSnapshot | null>(null);

  const posthog = usePostHog();
  const lastTrackedTitleRef = useRef<string | null>(null);
  const autoPausedByDeepDiveRef = useRef(false);
  const autoPausedByLessonRef = useRef(false);
  const lastLoopSeekAtRef = useRef(0);
  const seekToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emptySyncCountRef = useRef(0);
  const pendingOnboardingActionRef = useRef<"lyrics" | "lesson" | null>(null);

  useEffect(() => {
    setIsRomanized(false);
  }, [lineLayout]);

  useEffect(() => {
    return () => {
      if (seekToastTimerRef.current) {
        clearTimeout(seekToastTimerRef.current);
      }
    };
  }, []);

  const showSeekToast = useCallback((message: string) => {
    setSeekToastMessage(message);
    if (seekToastTimerRef.current) {
      clearTimeout(seekToastTimerRef.current);
    }
    seekToastTimerRef.current = setTimeout(() => {
      seekToastTimerRef.current = null;
      setSeekToastMessage(null);
    }, SEEK_TOAST_DURATION_MS);
  }, []);

  const clearChorusLoop = useCallback(() => {
    setLoopSelectionMode("idle");
    setLoopAnchorIndex(null);
    setLoopRange(null);
  }, []);

  const clearShareSelection = useCallback(() => {
    setShareSelectionMode(false);
    setShareSelectedIndices([]);
  }, []);

  const onlyRomanizedEnabled =
    lineLayout.includes("r") && !lineLayout.includes("o");
  const showingRomanized = onlyRomanizedEnabled ? !isRomanized : isRomanized;

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(MANUAL_LOOKUPS_STORAGE_KEY)
      .then((raw) => {
        if (!mounted || !raw) return;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return;
        const valid = parsed
          .filter(
            (item): item is ManualLookupEntry =>
              item &&
              typeof item === "object" &&
              typeof item.title === "string" &&
              item.title.trim().length > 0 &&
              typeof item.artist === "string" &&
              item.artist.trim().length > 0,
          )
          .slice(0, MAX_RECENT_MANUAL_LOOKUPS);
        setRecentManualLookups(valid);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const verify = async () => {
      try {
        const granted = await isNotificationAccessEnabled();
        const justGranted =
          prevHasNotificationAccessRef.current === false && granted;
        prevHasNotificationAccessRef.current = granted;
        setHasNotificationAccess(granted);
        if (granted) {
          if (justGranted) {
            setAutoDetectEnabled(true);
            setInputMode("auto");
          }
          void AsyncStorage.removeItem("@polytune:notif_access_skipped").catch(
            () => {},
          );
        }
      } finally {
        setPermissionChecked(true);
      }
    };

    void verify();

    const sub = AppState.addEventListener("change", (state) => {
      setAppIsActive(state === "active");
      if (state === "active") void verify();
    });
    return () => sub.remove();
  }, []);

  const canAutoDetect = hasNotificationAccess && autoDetectEnabled;
  const {
    track: detectedTrack,
    isPlaying,
    osPositionMs,
    refresh,
  } = useMediaSession({
    enabled: canAutoDetect,
  });
  const isManualMode = !canAutoDetect || inputMode === "manual";
  const isAutoSessionActive = canAutoDetect && inputMode === "auto";
  const hasDetectedTrack = Boolean(detectedTrack?.title?.trim());
  const hasManualTrack = Boolean(manualTrack?.title?.trim());
  const track = isAutoSessionActive ? detectedTrack : manualTrack;

  useEffect(() => {
    const MODE_SLIDE_MS = 280;
    if (!canAutoDetect) {
      modeProgress.value = 0;
      return;
    }
    modeProgress.value = withTiming(inputMode === "manual" ? 1 : 0, {
      duration: MODE_SLIDE_MS,
      easing: Easing.out(Easing.cubic),
    });
  }, [canAutoDetect, inputMode, modeProgress]);
  const trackKey = track ? `${track.title}::${track.artist}` : null;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isAutoSessionActive ? isPlaying : false;

  // If playback resumes externally while a study modal is open, never auto-resume/toggle later.
  useEffect(() => {
    if (isPlaying && autoPausedByDeepDiveRef.current) {
      autoPausedByDeepDiveRef.current = false;
    }
    if (isPlaying && autoPausedByLessonRef.current) {
      autoPausedByLessonRef.current = false;
    }
  }, [isPlaying]);

  // Reset Deep Dive & Chorus A/B Loop when the track changes underneath.
  // Keep SongLessonModal open & pinned to its snapshot, clearing auto-resume.
  useEffect(() => {
    setDeepDiveLineIndex(null);
    setLyricOffsetMs(0);
    autoPausedByDeepDiveRef.current = false;
    autoPausedByLessonRef.current = false;
    clearChorusLoop();
    clearShareSelection();
  }, [trackKey, clearChorusLoop, clearShareSelection]);

  // Only extract when Karaoke Mode is actually on - no point paying for
  // native color extraction on every track change otherwise.
  const dominantColor = useDominantColor(
    karaokeMode ? track?.albumArt : undefined,
  );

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

  // Gate network lyrics fetching on explicit user intent (Lyrics view open,
  // Now Playing tab focused, and app in the foreground) so background track
  // playback and idle browsing fire 0 Edge Function calls.
  const canStreamLyrics =
    permissionChecked &&
    preferencesLoaded &&
    lyricsVisible &&
    isScreenFocused &&
    appIsActive;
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
    permissionChecked ? track?.title : undefined,
    permissionChecked ? track?.artist : undefined,
    targetLanguage,
    { enabled: canStreamLyrics },
  );

  const hasLyrics = Boolean(lyricsData && lyricsData.length > 0);
  const karaokeBackdropActive = karaokeMode && lyricsVisible && hasLyrics;
  const lyricsBackgroundColor =
    karaokeMode && hasLyrics && !colors.isLight ? dominantColor : colors.bg;
  const effectiveIsSynced = isManualMode ? false : isSynced;

  // Unsynced tracks (or manual lookup mode) cannot support Chorus A/B Loop.
  useEffect(() => {
    if (!effectiveIsSynced) {
      clearChorusLoop();
    }
  }, [effectiveIsSynced, clearChorusLoop]);

  const {
    isPro,
    isPaidPro,
    isTrialActive,
    trialEndsAt,
    trialNewlyGranted,
    dismissTrialWelcome,
    activeTrialAlert,
    dismissTrialAlertBanner,
    presentPaywall,
  } = usePurchases();
  const [isPaywallBusy, setIsPaywallBusy] = useState(false);
  const trialRemainingLabel = isTrialActive
    ? formatTrialRemaining(trialEndsAt)
    : null;

  const effectiveStudyMode =
    !isPro && (studyMode === "cloze" || studyMode === "immersion")
      ? "learn"
      : studyMode === "blur" && !lineLayout.includes("tr")
        ? "learn"
        : studyMode;

  const vocabTermsForCloze = useMemo(() => {
    const terms: string[] = [];
    for (const item of vocab) {
      if (item.targetLanguage !== targetLanguage || item.isPhrase) continue;
      if (item.surfaceForm) terms.push(item.surfaceForm);
      if (item.term && item.term !== item.surfaceForm) terms.push(item.term);
    }
    return terms;
  }, [vocab, targetLanguage]);

  const handleSelectStudyMode = useCallback(
    async (nextMode: "learn" | "blur" | "cloze" | "immersion") => {
      const isProOnly = nextMode === "cloze" || nextMode === "immersion";
      if (isProOnly && !isPro) {
        setShowStudyModePicker(false);
        posthog?.capture("Paywall_Hit", {
          reason: `study_mode_${nextMode}`,
          targetLanguage,
        });
        try {
          const becamePro = await presentPaywall({ feature: "study_mode" });
          if (becamePro) {
            setStudyMode(nextMode);
          }
        } catch (e: any) {
          showAppAlert(
            "Upgrade failed",
            e?.message ?? "Something went wrong. Please try again.",
          );
        }
        return;
      }

      setStudyMode(nextMode);
      setShowStudyModePicker(false);
      void Haptics.selectionAsync().catch(() => {});
      posthog?.capture("Study_Mode_Changed", {
        mode: nextMode,
        targetLanguage,
      });
    },
    [isPro, posthog, targetLanguage, presentPaywall, setStudyMode],
  );

  const handleUpgradeFromPaywallHit = async () => {
    setIsPaywallBusy(true);
    try {
      const becamePro = await presentPaywall({ feature: "lyrics_quota" });
      if (becamePro) refetch();
    } catch (e: any) {
      showAppAlert("Upgrade failed", e?.message ?? "Something went wrong. Please try again.");
    } finally {
      setIsPaywallBusy(false);
    }
  };

  const handleToggleOffline = async () => {
    // Offline saving is the premium hook (Reads/me.md) - a free user tapping
    // it is the upsell moment, not a hidden/disabled control.
    if (!isPro) {
      try {
        await presentPaywall({ feature: "offline" });
      } catch (e: any) {
        showAppAlert("Upgrade failed", e?.message ?? "Something went wrong. Please try again.");
      }
      return;
    }
    await toggleOffline();
  };

  const { playbackPositionMs, seekOptimistic, resync } = usePlaybackPosition(
    isAutoSessionActive ? isPlaying : false,
    trackKey,
    osPositionMs,
  );
  const effectiveLyricsPositionMs = Math.max(
    0,
    playbackPositionMs + lyricOffsetMs,
  );

  const silentSessionResync = useCallback(async () => {
    if (!canAutoDetect) return;
    try {
      await refresh();
      await resync();
    } catch {
      // Ignore transient OS media session lookup failures during auto-sync
    }
  }, [canAutoDetect, refresh, resync]);

  const prevAppIsActiveRef = useRef(appIsActive);
  const prevFocusedRef = useRef(isScreenFocused);

  useEffect(() => {
    const returnedToForeground = !prevAppIsActiveRef.current && appIsActive;
    const regainedFocus = !prevFocusedRef.current && isScreenFocused;
    prevAppIsActiveRef.current = appIsActive;
    prevFocusedRef.current = isScreenFocused;

    if (
      (returnedToForeground || regainedFocus) &&
      appIsActive &&
      isScreenFocused &&
      canAutoDetect
    ) {
      void silentSessionResync();
    }
  }, [
    appIsActive,
    isScreenFocused,
    canAutoDetect,
    silentSessionResync,
  ]);

  const prevPlayingForSyncRef = useRef(isPlaying);
  useEffect(() => {
    const resumedPlayback = !prevPlayingForSyncRef.current && isPlaying;
    prevPlayingForSyncRef.current = isPlaying;

    if (
      !resumedPlayback ||
      !lyricsVisible ||
      !appIsActive ||
      !isScreenFocused ||
      !isAutoSessionActive
    ) {
      return;
    }

    const timer = setTimeout(() => {
      void refresh().catch(() => {});
    }, 650);

    return () => clearTimeout(timer);
  }, [
    isPlaying,
    lyricsVisible,
    appIsActive,
    isScreenFocused,
    isAutoSessionActive,
    refresh,
  ]);

  const performSeek = useCallback(
    async (
      targetMs: number,
      options?: { fromLoop?: boolean; haptic?: boolean },
    ): Promise<boolean> => {
      try {
        const result = await seekTo(targetMs);
        if (!result.supported || !result.sought) {
          if (options?.fromLoop) {
            clearChorusLoop();
          }
          const msg =
            result.reason === "no_active_session"
              ? "No active music player detected."
              : result.reason === "native_rebuild_required"
                ? "Install the latest preview build to enable Tap-to-Seek."
                : "Seeking isn't supported by this player or stream.";
          showSeekToast(msg);
          return false;
        }

        if (options?.haptic) {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
            () => {},
          );
        }
        seekOptimistic(targetMs);
        if (!options?.fromLoop) {
          setSeekVersion((v) => v + 1);
        }
        return true;
      } catch (error) {
        console.error("seekTo failed:", error);
        if (options?.fromLoop) {
          clearChorusLoop();
        }
        showSeekToast("Could not seek playback right now.");
        return false;
      }
    },
    [clearChorusLoop, seekOptimistic, showSeekToast],
  );

  const handleSeekLine = useCallback(
    (index: number) => {
      if (!effectiveIsSynced || !lyricsData || !lyricsData[index]) return;
      // If user manually taps outside an active A/B loop, clear the loop so
      // playback stays where they tapped instead of snapping back.
      if (
        loopRange &&
        (index < loopRange.startIndex || index > loopRange.endIndex)
      ) {
        clearChorusLoop();
      }
      void performSeek(
        Math.max(0, lyricsData[index]!.timeMs - lyricOffsetMs),
        { haptic: true },
      );
    },
    [
      effectiveIsSynced,
      lyricsData,
      loopRange,
      clearChorusLoop,
      performSeek,
      lyricOffsetMs,
    ],
  );

  const handlePressLoop = useCallback(async () => {
    if (!effectiveIsSynced || !lyricsData || lyricsData.length === 0) return;
    if (!isPro) {
      posthog?.capture("Paywall_Hit", {
        reason: "chorus_ab_loop",
        targetLanguage,
      });
      try {
        await presentPaywall({ feature: "offline" });
      } catch (e: any) {
        showAppAlert(
          "Upgrade failed",
          e?.message ?? "Something went wrong. Please try again.",
        );
      }
      return;
    }

    void Haptics.selectionAsync().catch(() => {});

    if (loopSelectionMode !== "idle" || loopRange !== null) {
      clearChorusLoop();
      return;
    }

    clearShareSelection();
    setLoopAnchorIndex(null);
    setLoopSelectionMode("pickA");
  }, [
    effectiveIsSynced,
    lyricsData,
    isPro,
    posthog,
    targetLanguage,
    presentPaywall,
    loopSelectionMode,
    loopRange,
    clearChorusLoop,
    clearShareSelection,
  ]);

  const handleSelectLoopLine = useCallback(
    (index: number) => {
      if (!effectiveIsSynced || !lyricsData || !lyricsData[index]) return;
      void Haptics.selectionAsync().catch(() => {});

      if (loopSelectionMode === "pickA") {
        setLoopAnchorIndex(index);
        setLoopSelectionMode("pickB");
        return;
      }

      if (loopSelectionMode === "pickB") {
        const anchor = loopAnchorIndex ?? index;
        const range = computeLoopRange(lyricsData, anchor, index);
        setLoopSelectionMode("idle");
        setLoopAnchorIndex(null);
        if (!range) return;

        setLoopRange(range);
        posthog?.capture("Chorus_Loop_Started", {
          lineCount: range.endIndex - range.startIndex + 1,
          targetLanguage,
        });

        // Jump straight to start line A if current playback is outside [A, B).
        if (
          effectiveLyricsPositionMs < range.startMs ||
          effectiveLyricsPositionMs >= range.endMs
        ) {
          lastLoopSeekAtRef.current = Date.now();
          void performSeek(Math.max(0, range.startMs - lyricOffsetMs), {
            fromLoop: false,
            haptic: false,
          });
        }
      }
    },
    [
      effectiveIsSynced,
      lyricsData,
      loopSelectionMode,
      loopAnchorIndex,
      posthog,
      targetLanguage,
      effectiveLyricsPositionMs,
      lyricOffsetMs,
      performSeek,
    ],
  );

  const handleRestartLoop = useCallback(() => {
    if (!loopRange) return;
    lastLoopSeekAtRef.current = Date.now();
    void performSeek(Math.max(0, loopRange.startMs - lyricOffsetMs), {
      fromLoop: false,
      haptic: true,
    });
  }, [loopRange, lyricOffsetMs, performSeek]);

  // Chorus A/B Loop watcher: wraps playback cleanly back to line A with 850ms cooldown.
  useEffect(() => {
    if (
      !shouldTriggerLoopWrap({
        loop: loopRange,
        isPlaying,
        playbackPositionMs: effectiveLyricsPositionMs,
        lastSeekAtMs: lastLoopSeekAtRef.current,
        nowMs: Date.now(),
        cooldownMs: DEFAULT_LOOP_SEEK_COOLDOWN_MS,
      })
    ) {
      return;
    }

    if (!loopRange) return;
    lastLoopSeekAtRef.current = Date.now();
    void performSeek(Math.max(0, loopRange.startMs - lyricOffsetMs), {
      fromLoop: true,
      haptic: false,
    });
  }, [
    loopRange,
    isPlaying,
    effectiveLyricsPositionMs,
    lyricOffsetMs,
    performSeek,
  ]);

  useEffect(() => {
    if (!lyricsVisible || !lyricsData || lyricsData.length === 0) {
      clearShareSelection();
    }
  }, [lyricsVisible, lyricsData, clearShareSelection]);

  const handlePressShare = useCallback(() => {
    if (!lyricsData || lyricsData.length === 0) return;

    if (loopSelectionMode !== "idle") {
      setLoopSelectionMode("idle");
      setLoopAnchorIndex(null);
    }

    if (shareSelectionMode) {
      clearShareSelection();
      return;
    }

    void Haptics.selectionAsync().catch(() => {});
    const activeIdx = effectiveIsSynced
      ? findActiveLineIndex(lyricsData, effectiveLyricsPositionMs)
      : -1;
    setShareSelectedIndices(
      activeIdx >= 0 && activeIdx < lyricsData.length ? [activeIdx] : [],
    );
    setShareSelectionMode(true);
  }, [
    lyricsData,
    loopSelectionMode,
    shareSelectionMode,
    clearShareSelection,
    effectiveIsSynced,
    effectiveLyricsPositionMs,
  ]);

  const handleToggleShareLine = useCallback(
    (index: number) => {
      if (!lyricsData || !lyricsData[index]) return;

      if (shareSelectedIndices.includes(index)) {
        void Haptics.selectionAsync().catch(() => {});
        setShareSelectedIndices((prev) => prev.filter((item) => item !== index));
        return;
      }

      if (shareSelectedIndices.length >= MAX_SHARE_LYRIC_LINES) {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Warning,
        ).catch(() => {});
        showSeekToast(
          `Select up to ${MAX_SHARE_LYRIC_LINES} lines for a Lyrics Card.`,
        );
        return;
      }

      void Haptics.selectionAsync().catch(() => {});
      setShareSelectedIndices((prev) =>
        [...prev, index].sort((a, b) => a - b),
      );
    },
    [lyricsData, shareSelectedIndices, showSeekToast],
  );

  const handleOpenSharePreview = useCallback(() => {
    if (!lyricsData || shareSelectedIndices.length === 0) return;
    const sortedIndices = [...shareSelectedIndices]
      .filter((idx) => idx >= 0 && idx < lyricsData.length)
      .sort((a, b) => a - b);
    if (sortedIndices.length === 0) return;

    const selectedLines = sortedIndices.map((idx) => lyricsData[idx]!);
    const hasO = lineLayout.includes("o");
    const mappedLayers = lineLayout.map((kind) => {
      if (kind === "o") return showingRomanized ? "r" : "o";
      if (kind === "r") return !hasO && showingRomanized ? "o" : "r";
      return "tr";
    });
    const initialLayers = Array.from(new Set(mappedLayers));

    void Haptics.selectionAsync().catch(() => {});
    setShareCardSnapshot({
      trackTitle: track?.title ?? "Unknown track",
      artistName: track?.artist ?? "Unknown artist",
      albumArt: track?.albumArt ?? undefined,
      lines: selectedLines,
      selectedIndices: sortedIndices,
      targetLanguage,
      initialLayers,
      lineOrder: mergeDisplayLineOrder(lineLayout),
    });
  }, [
    lyricsData,
    shareSelectedIndices,
    lineLayout,
    showingRomanized,
    track?.title,
    track?.artist,
    track?.albumArt,
    targetLanguage,
  ]);

  const durationMs = estimateDurationMs(lyricsData, playbackPositionMs);
  const hasTrack = track != null;

  useEffect(() => {
    if (hasTrack) {
      emptySyncCountRef.current = 0;
    }
  }, [hasTrack]);

  const currentSongKey = useMemo(
    () =>
      track?.title
        ? buildCanonicalSongKey(
            track.title,
            track.artist || "Unknown Artist",
            targetLanguage,
          )
        : null,
    [track?.title, track?.artist, targetLanguage],
  );

  const currentSongProgress = useMemo(
    () =>
      track?.title
        ? getSongProgress(
            track.title,
            track.artist || "Unknown Artist",
            targetLanguage,
          )
        : null,
    [track?.title, track?.artist, targetLanguage, getSongProgress],
  );

  const currentSongMastery = useMemo(() => {
    if (!currentSongProgress || currentSongProgress.keyWordTerms.length === 0) {
      return null;
    }
    return computeSongMasteryFromKeyWords(
      currentSongProgress.keyWordTerms,
      targetLanguage,
      vocab,
      knownWords,
      wordMasteryIndex,
    );
  }, [currentSongProgress, targetLanguage, vocab, knownWords, wordMasteryIndex]);

  const recognizedWordsInLyrics = useMemo(() => {
    if (currentSongMastery !== null) {
      return { knownMatches: 0, learningMatches: 0 };
    }
    return countRecognizedWordsInLyrics(
      lyricsData,
      targetLanguage,
      vocab,
      knownWords,
    );
  }, [currentSongMastery, lyricsData, targetLanguage, vocab, knownWords]);

  const dashboardStudyStatus = useMemo<{
    label: string;
    hasActivity: boolean;
  }>(() => {
    let known = 0;
    let learning = 0;

    if (currentSongMastery !== null && currentSongMastery.totalKeyWords > 0) {
      known = currentSongMastery.knownCount;
      learning = currentSongMastery.learningCount;
    } else if (
      recognizedWordsInLyrics.knownMatches > 0 ||
      recognizedWordsInLyrics.learningMatches > 0
    ) {
      known = recognizedWordsInLyrics.knownMatches;
      learning = recognizedWordsInLyrics.learningMatches;
    } else if (track?.title) {
      const normTitle = track.title.trim().toLowerCase();
      const normArtist = (track.artist || "Unknown Artist").trim().toLowerCase();
      for (const item of vocab) {
        if (item.targetLanguage !== targetLanguage) continue;
        if (
          item.songTitle.trim().toLowerCase() === normTitle &&
          item.songArtist.trim().toLowerCase() === normArtist
        ) {
          if (isVocabItemKnown(item)) {
            known += 1;
          } else {
            learning += 1;
          }
        }
      }
    }

    if (known > 0 || learning > 0) {
      return {
        label: [
          known > 0 ? `${known} known` : "",
          learning > 0 ? `${learning} learning` : "",
        ]
          .filter(Boolean)
          .join(" · "),
        hasActivity: true,
      };
    }

    if (currentSongMastery !== null && currentSongMastery.totalKeyWords > 0) {
      return {
        label: `0/${currentSongMastery.totalKeyWords} key words`,
        hasActivity: false,
      };
    }

    return {
      label: "Unlock Song Lesson & Quiz",
      hasActivity: false,
    };
  }, [
    currentSongMastery,
    recognizedWordsInLyrics,
    track?.title,
    track?.artist,
    vocab,
    targetLanguage,
  ]);

  const lastAutoStudyStatusRef = useRef(dashboardStudyStatus);
  const lastManualStudyStatusRef = useRef(dashboardStudyStatus);
  if (isAutoSessionActive) {
    lastAutoStudyStatusRef.current = dashboardStudyStatus;
  } else if (hasManualTrack) {
    lastManualStudyStatusRef.current = dashboardStudyStatus;
  }
  const autoPaneStudyStatus = isAutoSessionActive
    ? dashboardStudyStatus
    : lastAutoStudyStatusRef.current;
  const manualPaneStudyStatus = !isAutoSessionActive
    ? dashboardStudyStatus
    : lastManualStudyStatusRef.current;

  const hasLoopBanner = loopSelectionMode !== "idle" || loopRange !== null;
  const showQuizNudge =
    !shareSelectionMode &&
    !hasLoopBanner &&
    !seekToastMessage &&
    shouldShowPostSongQuizNudge({
      isSynced: effectiveIsSynced,
      fetchingLyrics,
      lyricsData,
      playbackPositionMs: effectiveLyricsPositionMs,
      lyricsVisible,
      modalOpen:
        deepDiveLineIndex !== null ||
        songLessonSnapshot !== null ||
        shareCardSnapshot !== null,
      dismissedForSong: Boolean(
        currentSongKey && dismissedQuizNudgeKeys[currentSongKey],
      ),
      alreadyQuizzed: (currentSongProgress?.quizAttempts ?? 0) > 0,
    });

  // Politely request notification permission once while a 3-day trial is active
  // so 48h/24h/3h trial-ending OS alerts can deliver on Android 13+.
  useEffect(() => {
    if (
      !permissionChecked ||
      !appIsActive ||
      !isTrialActive ||
      isPaidPro ||
      !trialEndsAt
    ) {
      return;
    }
    const timer = setTimeout(() => {
      void ReminderService.requestPermissionOnceForTrial().then((granted) => {
        if (granted) {
          void ReminderService.syncTrialEndingNotifications({
            isTrialActive,
            isPaidPro,
            trialEndsAt,
          });
        }
      });
    }, 1500);
    return () => clearTimeout(timer);
  }, [permissionChecked, appIsActive, isTrialActive, isPaidPro, trialEndsAt]);

  const openLyricsNow = useCallback(() => {
    setLyricsVisible(true);
    if (isAutoSessionActive) {
      void silentSessionResync();
    }
    progress.value = withTiming(1, {
      duration: TRANSITION_MS,
      easing: Easing.out(Easing.cubic),
    });
  }, [progress, isAutoSessionActive, silentSessionResync]);

  const openLyrics = useCallback(() => {
    if (preferencesLoaded && !languageOnboardingCompleted) {
      pendingOnboardingActionRef.current = "lyrics";
      setShowLanguageOnboarding(true);
      return;
    }
    openLyricsNow();
  }, [preferencesLoaded, languageOnboardingCompleted, openLyricsNow]);

  const closeLyrics = useCallback(() => {
    progress.value = withTiming(
      0,
      { duration: TRANSITION_MS, easing: Easing.out(Easing.cubic) },
      (finished) => {
        if (finished) runOnJS(setLyricsVisible)(false);
      },
    );
  }, [progress]);

  const handleSubmitManualTrack = useCallback(
    (rawTitle: string, rawArtist: string) => {
      const title = rawTitle.trim();
      const artist = rawArtist.trim();
      if (!title || !artist) return;

      Keyboard.dismiss();
      setManualTrack({ title, artist, albumArt: null });

      setRecentManualLookups((prev) => {
        const key = `${title.toLowerCase()}::${artist.toLowerCase()}`;
        const next = [
          { title, artist },
          ...prev.filter(
            (item) =>
              `${item.title.toLowerCase()}::${item.artist.toLowerCase()}` !==
              key,
          ),
        ].slice(0, MAX_RECENT_MANUAL_LOOKUPS);
        void AsyncStorage.setItem(
          MANUAL_LOOKUPS_STORAGE_KEY,
          JSON.stringify(next),
        ).catch(() => {});
        return next;
      });

      openLyrics();
    },
    [openLyrics],
  );

  const handleSelectInputMode = useCallback((nextMode: "auto" | "manual") => {
    if (nextMode === "auto") {
      Keyboard.dismiss();
    }
    setInputMode(nextMode);
  }, []);

  const handlePrimaryAction = async () => {
    if (!hasTrack) {
      if (!isAutoSessionActive) return;
      const event = await refresh();
      if (event.title?.trim()) {
        emptySyncCountRef.current = 0;
      } else {
        emptySyncCountRef.current += 1;
        if (emptySyncCountRef.current >= 2) {
          emptySyncCountRef.current = 0;
          setShowDetectionHelp(true);
        }
      }
      return;
    }
    openLyrics();
  };

  const handleResync = async () => {
    setResyncing(true);
    try {
      if (!isAutoSessionActive) {
        refetch();
        return;
      }
      const event = await refresh();
      if (event.title?.trim()) {
        emptySyncCountRef.current = 0;
      } else if (!hasTrack) {
        emptySyncCountRef.current += 1;
        if (emptySyncCountRef.current >= 2) {
          emptySyncCountRef.current = 0;
          setShowDetectionHelp(true);
        }
      }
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

  const handleOpenDeepDive = useCallback(
    (index: number) => {
      if (!lyricsData || !lyricsData[index]) return;
      if (!deepDiveHintDismissed) dismissDeepDiveHint();
      setSongLessonSnapshot(null);
      autoPausedByLessonRef.current = false;
      setDeepDiveLineIndex(index);
      if (isAutoSessionActive && isPlayingRef.current) {
        autoPausedByDeepDiveRef.current = true;
        pause().catch(() => {
          autoPausedByDeepDiveRef.current = false;
        });
      }
    },
    [
      lyricsData,
      deepDiveHintDismissed,
      dismissDeepDiveHint,
      isAutoSessionActive,
    ],
  );

  const handleCloseDeepDive = useCallback(() => {
    setDeepDiveLineIndex(null);
    if (
      isAutoSessionActive &&
      autoPausedByDeepDiveRef.current &&
      !isPlayingRef.current
    ) {
      autoPausedByDeepDiveRef.current = false;
      play().catch(() => {});
    } else {
      autoPausedByDeepDiveRef.current = false;
    }
  }, [isAutoSessionActive]);

  const handleDeepDiveTogglePlayback = useCallback(() => {
    autoPausedByDeepDiveRef.current = false;
    togglePlayback().catch((error) => {
      console.error("togglePlayback failed:", error);
    });
  }, []);

  const handleOpenSongLesson = useCallback(
    (initialTab: "briefing" | "quiz") => {
      if (!track?.title || !lyricsData || lyricsData.length === 0) return;
      setDeepDiveLineIndex(null);
      autoPausedByDeepDiveRef.current = false;
      setSongLessonInitialTab(initialTab);
      setSongLessonSnapshot({
        trackTitle: track.title,
        artistName: track.artist || "Unknown Artist",
        targetLanguage,
        lyricsLines: lyricsData.map((line) => line.o).filter(Boolean),
      });
      if (currentSongKey) {
        setDismissedQuizNudgeKeys((prev) => ({
          ...prev,
          [currentSongKey]: true,
        }));
      }
      if (isAutoSessionActive && isPlayingRef.current) {
        autoPausedByLessonRef.current = true;
        pause().catch(() => {
          autoPausedByLessonRef.current = false;
        });
      }
    },
    [
      track?.title,
      track?.artist,
      lyricsData,
      targetLanguage,
      currentSongKey,
      isAutoSessionActive,
    ],
  );

  const openDashboardLessonNow = useCallback(
    (langOverride?: TargetLanguageCode) => {
      if (!track?.title) return;
      if (lyricsData && lyricsData.length > 0) {
        if (langOverride && langOverride !== targetLanguage) {
          openLyricsNow();
          return;
        }
        handleOpenSongLesson("briefing");
        return;
      }
      if (currentSongProgress !== null && (!langOverride || langOverride === targetLanguage)) {
        setDeepDiveLineIndex(null);
        autoPausedByDeepDiveRef.current = false;
        setSongLessonInitialTab("briefing");
        setSongLessonSnapshot({
          trackTitle: track.title,
          artistName: track.artist || "Unknown Artist",
          targetLanguage: langOverride ?? targetLanguage,
          lyricsLines: [],
        });
        if (isAutoSessionActive && isPlayingRef.current) {
          autoPausedByLessonRef.current = true;
          pause().catch(() => {
            autoPausedByLessonRef.current = false;
          });
        }
        return;
      }
      openLyricsNow();
    },
    [
      track?.title,
      track?.artist,
      lyricsData,
      currentSongProgress,
      handleOpenSongLesson,
      targetLanguage,
      openLyricsNow,
      isAutoSessionActive,
    ],
  );

  const handleOpenDashboardLesson = useCallback(() => {
    if (!track?.title) return;
    if (preferencesLoaded && !languageOnboardingCompleted) {
      pendingOnboardingActionRef.current = "lesson";
      setShowLanguageOnboarding(true);
      return;
    }
    openDashboardLessonNow();
  }, [
    track?.title,
    preferencesLoaded,
    languageOnboardingCompleted,
    openDashboardLessonNow,
  ]);

  const handleCloseSongLesson = useCallback(() => {
    setSongLessonSnapshot(null);
    if (
      isAutoSessionActive &&
      autoPausedByLessonRef.current &&
      !isPlayingRef.current
    ) {
      autoPausedByLessonRef.current = false;
      play().catch(() => {});
    } else {
      autoPausedByLessonRef.current = false;
    }
  }, [isAutoSessionActive]);

  const handleLessonTogglePlayback = useCallback(() => {
    autoPausedByLessonRef.current = false;
    togglePlayback().catch((error) => {
      console.error("togglePlayback failed:", error);
    });
  }, []);

  const handleDismissQuizNudge = useCallback(() => {
    if (!currentSongKey) return;
    setDismissedQuizNudgeKeys((prev) => ({
      ...prev,
      [currentSongKey]: true,
    }));
  }, [currentSongKey]);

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

  const modePagerAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -modeProgress.value * paneWidthShared.value }],
  }));

  const pillIndicatorAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: modeProgress.value * pillHalfWidthShared.value }],
  }));

  const renderStudyStatusBar = (
    status: { label: string; hasActivity: boolean },
    addBottomMargin: boolean,
  ) => (
    <View
      className={`flex-row items-center justify-between px-3.5 py-2.5 mx-4 border rounded-2xl border-mine-border/80 bg-mine-surface ${addBottomMargin ? "mb-3" : ""}`}
    >
      <View className="flex-row items-center flex-1 min-w-0 pr-2.5">
        <MaterialCommunityIcons
          name="book-open-page-variant-outline"
          size={16}
          color={status.hasActivity ? accentColor : "#A1A1AA"}
        />
        <Text
          className={
            status.hasActivity
              ? "flex-1 ml-2 text-xs font-outfit-semibold text-mine-white"
              : "flex-1 ml-2 text-xs font-sans text-mine-muted"
          }
          numberOfLines={1}
          ellipsizeMode="tail"
          style={{ flexShrink: 1, includeFontPadding: false }}
        >
          {status.label}
        </Text>
      </View>

      <TouchableOpacity
        onPress={handleOpenDashboardLesson}
        activeOpacity={0.82}
        className="flex-row items-center flex-shrink-0 px-3 py-1.5 border rounded-full"
        style={{
          borderColor: `${accentColor}66`,
          backgroundColor: `${accentColor}20`,
        }}
        accessibilityLabel="Open Song Lesson and Quiz"
      >
        <MaterialCommunityIcons
          name="school-outline"
          size={14}
          color={accentColor}
        />
        <Text
          className="ml-1.5 text-xs font-outfit-bold"
          style={{ color: accentColor }}
        >
          Lesson & Quiz
        </Text>
      </TouchableOpacity>
    </View>
  );

  const showLoading =
    lyricsVisible && fetchingLyrics && (!lyricsData || lyricsData.length === 0);

  if (!permissionChecked) {
    return (
      <View className="items-center justify-center flex-1 bg-mine-bg">
        <ActivityIndicator size="large" color="#22C55E" />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-mine-bg" style={{ paddingTop: insets.top }}>
      <Animated.View
        collapsable={false}
        style={headerAnimatedStyle}
        className="absolute top-0 left-0 right-0 z-20"
        pointerEvents="box-none"
      >
        <View style={{ paddingTop: insets.top }}>
          <View
            onLayout={(e) => {
              const h = Math.round(e.nativeEvent.layout.height);
              if (h > 0 && h !== squeezedHeaderHeight) {
                setSqueezedHeaderHeight(h);
              }
            }}
          >
            <SqueezedTrackHeader
              track={track}
              onPress={closeLyrics}
              onResync={handleResync}
              resyncing={resyncing}
            />
          </View>
        </View>
      </Animated.View>

      <Animated.View
        collapsable={false}
        style={[dashboardAnimatedStyle, { flex: 1 }]}
      >
        {activeTrialAlert && isTrialActive ? (
          <View
            className="flex-row items-center justify-between px-3.5 py-2.5 mx-4 mt-2 mb-1 border rounded-2xl"
            style={
              activeTrialAlert.urgency === "urgent"
                ? {
                    borderColor: "rgba(251, 191, 36, 0.55)",
                    backgroundColor: "rgba(251, 191, 36, 0.14)",
                  }
                : {
                    borderColor: `${accentColor}55`,
                    backgroundColor: `${accentColor}16`,
                  }
            }
          >
            <View className="flex-row items-center flex-1 min-w-0 pr-2">
              <MaterialCommunityIcons
                name="timer-sand"
                size={16}
                color={
                  activeTrialAlert.urgency === "urgent"
                    ? "#FBBF24"
                    : accentColor
                }
              />
              <Text
                className="flex-1 ml-2 text-xs font-outfit-semibold text-mine-white"
                numberOfLines={1}
                ellipsizeMode="tail"
                style={{ flexShrink: 1, includeFontPadding: false }}
              >
                {formatTrialAlertBannerText(
                  activeTrialAlert.checkpointId,
                  trialRemainingLabel,
                )}
              </Text>
            </View>
            <View className="flex-row items-center flex-shrink-0 gap-2">
              <TouchableOpacity
                onPress={() => void presentPaywall({ feature: "general" })}
                activeOpacity={0.82}
                className="px-2.5 py-1 rounded-pill"
                style={{
                  backgroundColor:
                    activeTrialAlert.urgency === "urgent"
                      ? "#FBBF24"
                      : accentColor,
                }}
                accessibilityLabel="Keep PolyTune Encore"
              >
                <Text className="text-[11px] font-outfit-bold text-mine-bg">
                  Keep Encore
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void dismissTrialAlertBanner()}
                hitSlop={10}
                accessibilityLabel="Dismiss trial ending notice"
              >
                <MaterialCommunityIcons name="close" size={16} color="#A1A1AA" />
              </TouchableOpacity>
            </View>
          </View>
        ) : trialNewlyGranted && isTrialActive ? (
          <View
            className="flex-row items-center justify-between px-3.5 py-2.5 mx-4 mt-2 mb-1 border rounded-2xl"
            style={{
              borderColor: `${accentColor}55`,
              backgroundColor: `${accentColor}16`,
            }}
          >
            <View className="flex-row items-center flex-1 pr-2">
              <MaterialCommunityIcons
                name="crown"
                size={16}
                color={accentColor}
              />
              <Text
                className="flex-1 ml-2 text-xs font-outfit-semibold text-mine-white"
                numberOfLines={1}
              >
                3-day Encore trial active
                {trialRemainingLabel ? ` • ${trialRemainingLabel}` : ""}
              </Text>
            </View>
            <TouchableOpacity
              onPress={dismissTrialWelcome}
              hitSlop={10}
              accessibilityLabel="Dismiss trial notice"
            >
              <MaterialCommunityIcons name="close" size={16} color="#A1A1AA" />
            </TouchableOpacity>
          </View>
        ) : null}

        {!canAutoDetect ? (
          <View className="flex-row items-center justify-between px-3.5 py-2.5 mx-4 mt-2 mb-1 border rounded-2xl border-mine-border bg-mine-card">
            <View className="flex-row items-center flex-1 min-w-0 pr-2">
              <MaterialCommunityIcons
                name="bell-off-outline"
                size={16}
                color="#A1A1AA"
              />
              <Text
                className="flex-1 ml-2 text-xs font-outfit-medium text-mine-muted"
                numberOfLines={1}
                style={{ flexShrink: 1, includeFontPadding: false }}
              >
                {hasNotificationAccess
                  ? "Auto-detect is paused"
                  : "Auto-detect is off"}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                if (hasNotificationAccess) {
                  setAutoDetectEnabled(true);
                  setInputMode("auto");
                } else {
                  setShowNotificationDisclosure(true);
                }
              }}
              activeOpacity={0.82}
              className="px-3 py-1 border rounded-pill"
              style={{
                borderColor: `${accentColor}66`,
                backgroundColor: `${accentColor}1E`,
              }}
              accessibilityRole="button"
              accessibilityLabel={
                hasNotificationAccess
                  ? "Turn on music auto-detect"
                  : "Enable auto-detect notification access"
              }
            >
              <Text
                className="text-[11px] font-outfit-bold"
                style={{ color: accentColor }}
              >
                {hasNotificationAccess ? "Turn On" : "Enable"}
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View
            className={`p-1 mx-4 border rounded-pill border-mine-border bg-mine-card ${isCompact ? "mt-1 mb-0.5" : "mt-2 mb-1"}`}
          >
            <View
              className="relative flex-row"
              onLayout={(e) => {
                const w = e.nativeEvent.layout.width;
                if (w > 0 && Math.abs(w - pillInnerWidth) > 0.5) {
                  setPillInnerWidth(w);
                  pillHalfWidthShared.value = w / 2;
                }
              }}
            >
              {pillInnerWidth > 0 ? (
                <Animated.View
                  pointerEvents="none"
                  collapsable={false}
                  style={[
                    pillIndicatorAnimatedStyle,
                    {
                      position: "absolute",
                      top: 0,
                      bottom: 0,
                      left: 0,
                      width: pillInnerWidth / 2,
                      borderRadius: 9999,
                      backgroundColor: `${accentColor}22`,
                      borderWidth: 1,
                      borderColor: `${accentColor}66`,
                    },
                  ]}
                />
              ) : null}

              <TouchableOpacity
                onPress={() => handleSelectInputMode("auto")}
                activeOpacity={0.82}
                className={`flex-row items-center justify-center flex-1 rounded-pill ${isCompact ? "py-1.5" : "py-2"}`}
                style={
                  pillInnerWidth === 0 && inputMode === "auto"
                    ? {
                        backgroundColor: `${accentColor}22`,
                        borderWidth: 1,
                        borderColor: `${accentColor}66`,
                      }
                    : { borderWidth: 1, borderColor: "transparent" }
                }
                accessibilityRole="tab"
                accessibilityState={{ selected: inputMode === "auto" }}
                accessibilityLabel="Auto-detect Now Playing"
              >
                <MaterialCommunityIcons
                  name="headphones"
                  size={14}
                  color={inputMode === "auto" ? accentColor : "#A1A1AA"}
                />
                <Text
                  numberOfLines={1}
                  className={
                    inputMode === "auto"
                      ? "ml-1.5 text-xs font-outfit-bold"
                      : "ml-1.5 text-xs font-outfit-semibold text-mine-muted"
                  }
                  style={
                    inputMode === "auto"
                      ? { color: accentColor, includeFontPadding: false }
                      : { includeFontPadding: false }
                  }
                >
                  Now Playing
                </Text>
                {inputMode === "manual" && hasDetectedTrack ? (
                  <View
                    className="w-2 h-2 ml-1.5 rounded-full"
                    style={{ backgroundColor: accentColor }}
                  />
                ) : null}
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => handleSelectInputMode("manual")}
                activeOpacity={0.82}
                className={`flex-row items-center justify-center flex-1 rounded-pill ${isCompact ? "py-1.5" : "py-2"}`}
                style={
                  pillInnerWidth === 0 && inputMode === "manual"
                    ? {
                        backgroundColor: `${accentColor}22`,
                        borderWidth: 1,
                        borderColor: `${accentColor}66`,
                      }
                    : { borderWidth: 1, borderColor: "transparent" }
                }
                accessibilityRole="tab"
                accessibilityState={{ selected: inputMode === "manual" }}
                accessibilityLabel="Search a song manually"
              >
                <MaterialCommunityIcons
                  name="magnify"
                  size={15}
                  color={inputMode === "manual" ? accentColor : "#A1A1AA"}
                />
                <Text
                  numberOfLines={1}
                  className={
                    inputMode === "manual"
                      ? "ml-1.5 text-xs font-outfit-bold"
                      : "ml-1.5 text-xs font-outfit-semibold text-mine-muted"
                  }
                  style={
                    inputMode === "manual"
                      ? { color: accentColor, includeFontPadding: false }
                      : { includeFontPadding: false }
                  }
                >
                  Search
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {!canAutoDetect ? (
          <>
            <View className="flex-1 min-h-0">
              <ManualTrackCard
                initialTitle={manualTrack?.title}
                initialArtist={manualTrack?.artist}
                recentLookups={recentManualLookups}
                onSubmit={handleSubmitManualTrack}
                isCompact={isCompact}
              />
            </View>
            {hasManualTrack ? (
              <View
                className="flex-shrink-0"
                style={{ paddingBottom: sectionGap, paddingTop: 4 }}
              >
                {renderStudyStatusBar(manualPaneStudyStatus, false)}
              </View>
            ) : null}
          </>
        ) : (
          <View
            className="flex-1 min-h-0 overflow-hidden"
            collapsable={false}
            onLayout={(e) => {
              const w = Math.round(e.nativeEvent.layout.width);
              if (w > 0 && w !== dashboardPaneWidth) {
                setDashboardPaneWidth(w);
                paneWidthShared.value = w;
              }
            }}
          >
            <Animated.View
              collapsable={false}
              style={[
                modePagerAnimatedStyle,
                {
                  flex: 1,
                  flexDirection: "row",
                  width: dashboardPaneWidth * 2,
                },
              ]}
            >
              {/* Pane 0 (Left): Now Playing */}
              <View
                collapsable={false}
                pointerEvents={inputMode === "auto" ? "auto" : "none"}
                accessibilityElementsHidden={inputMode !== "auto"}
                importantForAccessibility={
                  inputMode === "auto" ? "auto" : "no-hide-descendants"
                }
                style={{ width: dashboardPaneWidth, height: "100%" }}
              >
                <View
                  className="justify-center flex-1 min-h-0"
                  style={{ paddingTop: 4 }}
                >
                  <NowPlayingCard
                    track={detectedTrack}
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
                  {hasDetectedTrack
                    ? renderStudyStatusBar(autoPaneStudyStatus, true)
                    : null}

                  <PrimaryActionButton
                    hasTrack={hasDetectedTrack}
                    onPress={handlePrimaryAction}
                    compact={isCompact}
                  />
                  {!hasDetectedTrack ? (
                    <View className="flex-row items-center justify-center gap-3 mt-2.5">
                      <TouchableOpacity
                        onPress={() => setShowDetectionHelp(true)}
                        activeOpacity={0.7}
                        hitSlop={{ top: 8, bottom: 8, left: 10, right: 6 }}
                        className="flex-row items-center"
                        accessibilityRole="button"
                        accessibilityLabel="Not detecting your music?"
                      >
                        <MaterialCommunityIcons
                          name="help-circle-outline"
                          size={14}
                          color="#A1A1AA"
                        />
                        <Text className="ml-1.5 text-xs underline font-outfit-medium text-mine-muted">
                          Not detecting your music?
                        </Text>
                      </TouchableOpacity>

                      <Text className="text-xs text-mine-dim">·</Text>

                      <TouchableOpacity
                        onPress={() => handleSelectInputMode("manual")}
                        activeOpacity={0.7}
                        hitSlop={{ top: 8, bottom: 8, left: 6, right: 10 }}
                        className="flex-row items-center"
                        accessibilityRole="button"
                        accessibilityLabel="Search a song manually"
                      >
                        <MaterialCommunityIcons
                          name="magnify"
                          size={14}
                          color={accentColor}
                        />
                        <Text
                          className="ml-1 text-xs underline font-outfit-semibold"
                          style={{ color: accentColor }}
                        >
                          Search a song
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </View>
              </View>

              {/* Pane 1 (Right): Manual Search */}
              <View
                collapsable={false}
                pointerEvents={inputMode === "manual" ? "auto" : "none"}
                accessibilityElementsHidden={inputMode !== "manual"}
                importantForAccessibility={
                  inputMode === "manual" ? "auto" : "no-hide-descendants"
                }
                style={{ width: dashboardPaneWidth, height: "100%" }}
              >
                <View className="flex-1 min-h-0">
                  <ManualTrackCard
                    initialTitle={manualTrack?.title}
                    initialArtist={manualTrack?.artist}
                    recentLookups={recentManualLookups}
                    onSubmit={handleSubmitManualTrack}
                    isCompact={isCompact}
                  />
                </View>
                {hasManualTrack ? (
                  <View
                    className="flex-shrink-0"
                    style={{ paddingBottom: sectionGap, paddingTop: 4 }}
                  >
                    {renderStudyStatusBar(manualPaneStudyStatus, false)}
                  </View>
                ) : null}
              </View>
            </Animated.View>
          </View>
        )}
      </Animated.View>

      <Animated.View
        collapsable={false}
        accessibilityElementsHidden={!lyricsVisible}
        importantForAccessibility={
          lyricsVisible ? "auto" : "no-hide-descendants"
        }
        style={[
          lyricsAnimatedStyle,
          {
            position: "absolute",
            top: insets.top + squeezedHeaderHeight,
            left: 0,
            right: 0,
            bottom: 0,
            // Karaoke Mode: themed by the album art's dominant color on dark/tinted
            // surfaces when lyrics are present; always follows active App Look otherwise.
            backgroundColor: lyricsBackgroundColor,
          },
        ]}
        className="z-10"
      >
        {/* Slot 1: Backdrop host */}
        <View
          pointerEvents="none"
          collapsable={false}
          style={StyleSheet.absoluteFill}
        >
          <KaraokeBackdrop
            active={karaokeBackdropActive}
            albumArt={track?.albumArt}
            dominantColor={dominantColor}
            accentColor={accentColor}
          />
        </View>

        {/* Slot 2: Main lyrics / status content host */}
        <View className="flex-1" collapsable={false}>
          {lyricsVisible ? (
            lyricsData && lyricsData.length > 0 ? (
              <View className="flex-1" collapsable={false}>
                <SongStudyBar
                  mastery={currentSongMastery}
                  recognizedWords={recognizedWordsInLyrics}
                  cefrLevel={currentSongProgress?.cefrLevel}
                  hasLessonUnlocked={currentSongProgress !== null}
                  karaokeMode={karaokeMode}
                  onOpenLesson={() => handleOpenSongLesson("briefing")}
                />
                <LyricsList
                  trackKey={`${trackKey ?? ""}::${targetLanguage}`}
                  lyricsData={lyricsData}
                  playbackPositionMs={effectiveLyricsPositionMs}
                  isPlaying={isAutoSessionActive ? isPlaying : false}
                  isRomanized={isRomanized}
                  isSynced={effectiveIsSynced}
                  lyricsSource={lyricsSource}
                  karaokeMode={karaokeMode}
                  studyMode={effectiveStudyMode}
                  vocabTermsForCloze={vocabTermsForCloze}
                  lessonTermsForCloze={currentSongProgress?.keyWordTerms ?? []}
                  showDeepDiveHint={!deepDiveHintDismissed}
                  onDismissDeepDiveHint={dismissDeepDiveHint}
                  onSeekLine={handleSeekLine}
                  seekVersion={seekVersion}
                  loopSelectionMode={loopSelectionMode}
                  loopRange={loopRange}
                  loopAnchorIndex={loopAnchorIndex}
                  onSelectLoopLine={handleSelectLoopLine}
                  shareSelectionMode={shareSelectionMode}
                  shareSelectedIndices={shareSelectedIndices}
                  onToggleShareLine={handleToggleShareLine}
                  onOpenDeepDive={handleOpenDeepDive}
                />
              </View>
            ) : !showLoading ? (
              quotaExceeded ? (
                <View className="items-center justify-center flex-1 px-8">
                  <MaterialCommunityIcons name="star-outline" size={40} color={accentColor} />
                  <Text className="mt-4 text-lg text-center font-outfit-bold text-mine-white">
                    Daily free limit reached
                  </Text>
                  <Text className="mt-2 text-sm text-center font-sans text-mine-muted">
                    You've used today's 3 free translations for new tracks.
                    Unlock PolyTune Encore for unlimited translations. 
                    Cached lyrics still stream free.
                  </Text>
                  <TouchableOpacity
                    onPress={handleUpgradeFromPaywallHit}
                    disabled={isPaywallBusy}
                    className="px-6 py-3 mt-6 rounded-pill"
                    style={{ backgroundColor: accentColor, opacity: isPaywallBusy ? 0.6 : 1 }}
                  >
                    <Text className="text-sm font-outfit-semibold text-mine-bg">
                      {isPaywallBusy ? "Loading..." : "Unlock Encore"}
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
                      ? isManualMode
                        ? "No lyrics found for this track. Check the title/artist or tap sync to retry."
                        : "No lyrics found for this track. Tap sync to retry."
                      : "Start playing music to see synced lyrics."}
                  </Text>
                </View>
              )
            ) : null
          ) : null}
        </View>

        {/* Slot 3: Dedicated loading overlay host */}
        <View
          collapsable={false}
          pointerEvents={showLoading ? "auto" : "none"}
          style={[
            StyleSheet.absoluteFill,
            {
              alignItems: "center",
              justifyContent: "center",
              opacity: showLoading ? 1 : 0,
            },
          ]}
        >
          {showLoading ? (
            <>
              <ActivityIndicator size="large" color={accentColor} />
              <Text className="mt-4 text-sm italic font-sans text-mine-muted">
                {targetLanguage === "en"
                  ? "Streaming translations from cloud..."
                  : `Translating to ${targetLangMeta.name}...`}
              </Text>
            </>
          ) : null}
        </View>

        {/* Slot 4: Floating banners & actions overlay host */}
        <View
          pointerEvents="box-none"
          collapsable={false}
          style={StyleSheet.absoluteFill}
        >
          {lyricsVisible ? (
            <>

          {/* Priority 1: Non-intrusive inline toast when seeking isn't supported or max share lines hit */}
          {seekToastMessage ? (
            <View
              pointerEvents="none"
              className="absolute left-4 right-4 z-30 items-center"
              style={{ bottom: shareSelectionMode ? 92 : 84 }}
            >
              <View className="flex-row items-center px-4 py-2.5 border rounded-pill border-mine-border bg-mine-card">
                <MaterialCommunityIcons
                  name="alert-circle-outline"
                  size={16}
                  color={accentColor}
                />
                <Text className="ml-2 text-xs font-outfit-semibold text-mine-white">
                  {seekToastMessage}
                </Text>
              </View>
            </View>
          ) : shareSelectionMode ? null : loopSelectionMode !== "idle" ? (
            /* Priority 2A: Chorus A/B Loop Picker banner */
            <View
              className="absolute left-4 right-4 z-20 flex-row items-center justify-between px-3.5 py-2.5 border rounded-2xl bg-mine-card"
              style={{
                bottom: 84,
                borderColor: `${accentColor}88`,
              }}
            >
              <View className="flex-row items-center flex-1 pr-2">
                <View
                  className="items-center justify-center w-8 h-8 mr-2.5 rounded-full"
                  style={{ backgroundColor: `${accentColor}22` }}
                >
                  <MaterialCommunityIcons
                    name="repeat"
                    size={17}
                    color={accentColor}
                  />
                </View>
                <View className="flex-1 min-w-0">
                  <Text
                    className="text-xs font-outfit-bold text-mine-white"
                    numberOfLines={1}
                  >
                    {loopSelectionMode === "pickA"
                      ? "Tap start line (A) to loop"
                      : `Line ${(loopAnchorIndex ?? 0) + 1} set — tap end line (B)`}
                  </Text>
                  <Text
                    className="text-[11px] font-sans text-mine-muted"
                    numberOfLines={1}
                  >
                    {loopSelectionMode === "pickA"
                      ? "Choose where your chorus loop begins"
                      : "Or tap line A again for a 1-line repeat"}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={clearChorusLoop}
                activeOpacity={0.8}
                className="px-3 py-1.5 border rounded-pill border-mine-border bg-mine-input"
              >
                <Text className="text-xs font-outfit-semibold text-mine-white">
                  Cancel
                </Text>
              </TouchableOpacity>
            </View>
          ) : loopRange !== null ? (
            /* Priority 2B: Active Chorus A/B Loop floating bar */
            <View
              className="absolute left-4 right-4 z-20 flex-row items-center justify-between px-3.5 py-2.5 border rounded-2xl bg-mine-card"
              style={{
                bottom: 84,
                borderColor: `${accentColor}88`,
              }}
            >
              <View className="flex-row items-center flex-1 pr-2">
                <View
                  className="items-center justify-center w-8 h-8 mr-2.5 rounded-full"
                  style={{ backgroundColor: `${accentColor}22` }}
                >
                  <MaterialCommunityIcons
                    name="repeat-once"
                    size={17}
                    color={accentColor}
                  />
                </View>
                <View className="flex-1 min-w-0">
                  <Text
                    className="text-xs font-outfit-bold text-mine-white"
                    numberOfLines={1}
                  >
                    {loopRange.startIndex === loopRange.endIndex
                      ? `Looping Line ${loopRange.startIndex + 1}`
                      : `Looping Lines ${loopRange.startIndex + 1}–${loopRange.endIndex + 1}`}
                  </Text>
                  <Text
                    className="text-[11px] font-sans text-mine-muted"
                    numberOfLines={1}
                  >
                    Chorus A/B Loop active
                  </Text>
                </View>
              </View>

              <View className="flex-row items-center gap-2">
                <TouchableOpacity
                  onPress={handleRestartLoop}
                  activeOpacity={0.8}
                  className="px-2.5 py-1.5 border rounded-pill border-mine-border bg-mine-input"
                  accessibilityLabel="Restart loop from line A"
                >
                  <MaterialCommunityIcons
                    name="restart"
                    size={15}
                    color={accentColor}
                  />
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={clearChorusLoop}
                  activeOpacity={0.8}
                  className="px-3 py-1.5 rounded-pill"
                  style={{ backgroundColor: `${accentColor}24` }}
                >
                  <Text
                    className="text-xs font-outfit-bold"
                    style={{ color: accentColor }}
                  >
                    Clear
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : showQuizNudge ? (
            /* Priority 3: Gentle dismissible post-song >=80% Quiz banner */
            <View
              className="absolute left-4 right-4 z-20 flex-row items-center justify-between px-3.5 py-2.5 border rounded-2xl bg-mine-card"
              style={{
                bottom: 84,
                borderColor: `${accentColor}88`,
              }}
            >
              <TouchableOpacity
                onPress={() => handleOpenSongLesson("quiz")}
                activeOpacity={0.85}
                className="flex-row items-center flex-1 pr-2"
              >
                <View
                  className="items-center justify-center w-8 h-8 mr-2.5 rounded-full"
                  style={{ backgroundColor: `${accentColor}22` }}
                >
                  <MaterialCommunityIcons
                    name="lightning-bolt"
                    size={17}
                    color={accentColor}
                  />
                </View>
                <View className="flex-1 min-w-0">
                  <Text
                    className="text-xs font-outfit-bold text-mine-white"
                    numberOfLines={1}
                  >
                    Almost finished — take the Quiz?
                  </Text>
                  <Text
                    className="text-[11px] font-sans text-mine-muted"
                    numberOfLines={1}
                  >
                    Test key words from {track?.title ?? "this song"}
                  </Text>
                </View>
                <View
                  className="px-2.5 py-1 ml-2 rounded-pill"
                  style={{ backgroundColor: accentColor }}
                >
                  <Text
                    className="text-[11px] font-outfit-bold"
                    style={{ color: colors.onAccent }}
                  >
                    Quiz
                  </Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleDismissQuizNudge}
                hitSlop={10}
                className="ml-1.5"
                accessibilityLabel="Dismiss quiz prompt"
              >
                <MaterialCommunityIcons name="close" size={16} color="#A1A1AA" />
              </TouchableOpacity>
            </View>
          ) : null}

          {shareSelectionMode ? (
            <View
              className="absolute left-4 right-4 z-20 flex-row items-center justify-between px-3.5 py-2.5 border rounded-2xl bg-mine-card"
              style={{
                bottom: 24,
                borderColor: `${accentColor}88`,
              }}
            >
              <TouchableOpacity
                onPress={clearShareSelection}
                activeOpacity={0.8}
                className="px-3 py-2 border rounded-pill border-mine-border bg-mine-input"
              >
                <Text className="text-xs font-outfit-semibold text-mine-white">
                  Cancel
                </Text>
              </TouchableOpacity>

              <View className="items-center flex-1 px-2 min-w-0">
                <Text
                  className="text-xs font-outfit-bold text-mine-white"
                  numberOfLines={1}
                >
                  {shareSelectedIndices.length}/{MAX_SHARE_LYRIC_LINES} selected
                </Text>
                <Text
                  className="text-[11px] font-sans text-mine-muted"
                  numberOfLines={1}
                >
                  Tap any lines to include
                </Text>
              </View>

              <TouchableOpacity
                onPress={handleOpenSharePreview}
                disabled={shareSelectedIndices.length === 0}
                activeOpacity={0.85}
                className="px-4 py-2 rounded-pill"
                style={{
                  backgroundColor: accentColor,
                  opacity: shareSelectedIndices.length === 0 ? 0.45 : 1,
                }}
              >
                <Text
                  className="text-xs font-outfit-bold"
                  style={{ color: colors.onAccent }}
                >
                  Preview
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <FloatingLyricActions
              isRomanized={showingRomanized}
              onToggleRomanize={() => setIsRomanized((prev) => !prev)}
              onReportSyncIssue={handleSyncIssue}
              isOfflineSaved={isOfflineSaved}
              onToggleOffline={handleToggleOffline}
              studyMode={effectiveStudyMode}
              onPressStudyMode={() => setShowStudyModePicker(true)}
              showLoopButton={effectiveIsSynced && Boolean(lyricsData && lyricsData.length > 0)}
              isLoopActive={loopRange !== null}
              isLoopPicking={loopSelectionMode !== "idle"}
              isPro={isPro}
              onPressLoop={() => void handlePressLoop()}
              showShareButton={Boolean(lyricsData && lyricsData.length > 0)}
              onPressShare={handlePressShare}
            />
          )}
            </>
          ) : null}
        </View>
      </Animated.View>

      <MusicDetectionHelpModal
        visible={showDetectionHelp}
        onClose={() => setShowDetectionHelp(false)}
        onOpenBatterySettings={() => {
          setShowDetectionHelp(false);
          void Linking.openSettings();
        }}
        onOpenNotificationAccess={() => {
          setShowDetectionHelp(false);
          void openNotificationAccessSettings();
        }}
      />

      <NotificationAccessDisclosureModal
        visible={showNotificationDisclosure}
        onClose={() => setShowNotificationDisclosure(false)}
        onContinue={() => {
          setShowNotificationDisclosure(false);
          void openNotificationAccessSettings();
        }}
      />

      <SyncIssueModal
        visible={showSyncIssueModal}
        trackTitle={track?.title ?? "Unknown track"}
        trackArtist={track?.artist ?? "Unknown artist"}
        isSynced={effectiveIsSynced}
        lyricOffsetMs={lyricOffsetMs}
        onChangeLyricOffsetMs={setLyricOffsetMs}
        onClose={() => setShowSyncIssueModal(false)}
        onSubmit={handleSubmitSyncIssue}
      />

      <LanguagePickerModal
        visible={showLanguageOnboarding}
        mode="onboarding"
        selectedLanguage={targetLanguage}
        onSelect={(lang) => {
          completeLanguageOnboarding(lang);
          setShowLanguageOnboarding(false);
          const pending = pendingOnboardingActionRef.current;
          pendingOnboardingActionRef.current = null;
          if (pending === "lyrics") {
            openLyricsNow();
          } else if (pending === "lesson") {
            openDashboardLessonNow(lang);
          }
        }}
        onClose={() => setShowLanguageOnboarding(false)}
      />

      <StudyModePickerModal
        visible={showStudyModePicker}
        activeMode={effectiveStudyMode}
        isPro={isPro}
        hasTranslationEnabled={lineLayout.includes("tr")}
        onSelectMode={(mode) => void handleSelectStudyMode(mode)}
        onClose={() => setShowStudyModePicker(false)}
      />

      <LyricDeepDiveModal
        visible={deepDiveLineIndex !== null && Boolean(lyricsData?.[deepDiveLineIndex ?? -1])}
        trackTitle={track?.title ?? "Unknown track"}
        artistName={track?.artist ?? "Unknown artist"}
        line={
          deepDiveLineIndex !== null && lyricsData
            ? (lyricsData[deepDiveLineIndex] ?? null)
            : null
        }
        previousLine={
          deepDiveLineIndex !== null && deepDiveLineIndex > 0 && lyricsData
            ? lyricsData[deepDiveLineIndex - 1]?.o
            : undefined
        }
        nextLine={
          deepDiveLineIndex !== null &&
          lyricsData &&
          deepDiveLineIndex + 1 < lyricsData.length
            ? lyricsData[deepDiveLineIndex + 1]?.o
            : undefined
        }
        targetLanguage={targetLanguage}
        showPlaybackControl={isAutoSessionActive}
        isPlaying={isAutoSessionActive ? isPlaying : false}
        onTogglePlayback={handleDeepDiveTogglePlayback}
        onClose={handleCloseDeepDive}
      />

      <SongLessonModal
        visible={songLessonSnapshot !== null}
        initialTab={songLessonInitialTab}
        snapshot={songLessonSnapshot}
        showPlaybackControl={isAutoSessionActive}
        isPlaying={isAutoSessionActive ? isPlaying : false}
        onTogglePlayback={handleLessonTogglePlayback}
        onClose={handleCloseSongLesson}
      />

      <ShareLyricsCardModal
        visible={shareCardSnapshot !== null}
        snapshot={shareCardSnapshot}
        onClose={() => setShareCardSnapshot(null)}
        onShareComplete={() => {
          setShareCardSnapshot(null);
          clearShareSelection();
        }}
      />
    </View>
  );
}
