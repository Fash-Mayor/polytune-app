import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Localization from "expo-localization";
import React, {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { LineKind } from "../types/lyrics";
import type { StudyMode, StudyReminderPrefs } from "../types/learning";
import {
  DEFAULT_TARGET_LANGUAGE,
  isSupportedTargetLanguage,
  sanitizeTargetLanguage,
  type TargetLanguageCode,
} from "../constants/languages";
import { DEFAULT_STUDY_REMINDER_PREFS } from "../utils/studyReminder";
import {
  ALL_LINE_KINDS,
  DEFAULT_LINE_LAYOUT,
  insertLineKindAtDefault,
  mergeDisplayLineOrder,
} from "../utils/lineLayout";

export type { LineKind, TargetLanguageCode, StudyMode, StudyReminderPrefs };
export {
  ALL_LINE_KINDS,
  DEFAULT_LINE_LAYOUT,
  insertLineKindAtDefault,
  mergeDisplayLineOrder,
};

type PreferencesContextValue = {
  karaokeMode: boolean;
  setKaraokeMode: (enabled: boolean) => void;
  autoDetectEnabled: boolean;
  setAutoDetectEnabled: (enabled: boolean) => void;
  lineLayout: LineKind[];
  setLineLayout: (layout: LineKind[]) => void;
  resetLineLayout: () => void;
  targetLanguage: TargetLanguageCode;
  setTargetLanguage: (language: TargetLanguageCode) => void;
  studyMode: StudyMode;
  setStudyMode: (mode: StudyMode) => void;
  /** Backward-compatible convenience getter/setter synced with `studyMode === "blur"`. */
  blurTranslations: boolean;
  setBlurTranslations: (enabled: boolean) => void;
  studyReminder: StudyReminderPrefs;
  setStudyReminder: (patch: Partial<StudyReminderPrefs>) => void;
  dismissReminderPrompt: () => void;
  deepDiveHintDismissed: boolean;
  dismissDeepDiveHint: () => void;
  languageOnboardingCompleted: boolean;
  completeLanguageOnboarding: (language?: TargetLanguageCode) => void;
  preferencesLoaded: boolean;
};

export const PreferencesContext = createContext<PreferencesContextValue | null>(
  null,
);

const PREFERENCES_STORAGE_KEY = "@polytune:preferences";

type StoredPreferences = {
  karaokeMode?: boolean;
  autoDetectEnabled?: boolean;
  lineLayout?: unknown;
  targetLanguage?: unknown;
  studyMode?: unknown;
  blurTranslations?: boolean;
  studyReminder?: Partial<StudyReminderPrefs>;
  deepDiveHintDismissed?: boolean;
  languageOnboardingCompleted?: boolean;
};

function detectDeviceTargetLanguage(): TargetLanguageCode {
  try {
    const code = Localization.getLocales?.()[0]?.languageCode;
    if (typeof code === "string") {
      const normalized = code.trim().toLowerCase();
      if (isSupportedTargetLanguage(normalized)) {
        return normalized;
      }
    }
  } catch {
    // Fallback to English if localization lookup fails.
  }
  return DEFAULT_TARGET_LANGUAGE;
}

function sanitizeLineLayout(raw: unknown): LineKind[] {
  if (!Array.isArray(raw)) return DEFAULT_LINE_LAYOUT;
  const seen = new Set<LineKind>();
  const valid: LineKind[] = [];
  for (const item of raw) {
    if (
      (item === "o" || item === "r" || item === "tr") &&
      !seen.has(item)
    ) {
      seen.add(item);
      valid.push(item);
    }
  }
  return valid.length > 0 ? valid : DEFAULT_LINE_LAYOUT;
}

function sanitizeStudyMode(raw: unknown, legacyBlur?: boolean): StudyMode {
  if (
    raw === "learn" ||
    raw === "blur" ||
    raw === "cloze" ||
    raw === "immersion"
  ) {
    return raw;
  }
  return legacyBlur ? "blur" : "learn";
}

function sanitizeStudyReminder(raw?: Partial<StudyReminderPrefs>): StudyReminderPrefs {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_STUDY_REMINDER_PREFS };
  }
  const hour =
    typeof raw.hour === "number" && Number.isInteger(raw.hour) && raw.hour >= 0 && raw.hour <= 23
      ? raw.hour
      : DEFAULT_STUDY_REMINDER_PREFS.hour;
  const minute =
    typeof raw.minute === "number" && Number.isInteger(raw.minute) && raw.minute >= 0 && raw.minute <= 59
      ? raw.minute
      : DEFAULT_STUDY_REMINDER_PREFS.minute;
  return {
    enabled: Boolean(raw.enabled),
    hour,
    minute,
    promptDismissed: Boolean(raw.promptDismissed),
  };
}

function parseStoredPreferences(value: string | null): StoredPreferences {
  if (!value) return {};
  try {
    return JSON.parse(value) as StoredPreferences;
  } catch {
    return {};
  }
}

export function PreferencesProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [karaokeMode, setKaraokeModeState] = useState(false);
  const [autoDetectEnabled, setAutoDetectEnabledState] = useState(true);
  const [lineLayout, setLineLayoutState] =
    useState<LineKind[]>(DEFAULT_LINE_LAYOUT);
  const [targetLanguage, setTargetLanguageState] =
    useState<TargetLanguageCode>(DEFAULT_TARGET_LANGUAGE);
  const [studyMode, setStudyModeState] = useState<StudyMode>("learn");
  const [studyReminder, setStudyReminderState] = useState<StudyReminderPrefs>(
    DEFAULT_STUDY_REMINDER_PREFS,
  );
  const [deepDiveHintDismissed, setDeepDiveHintDismissedState] = useState(false);
  const [languageOnboardingCompleted, setLanguageOnboardingCompletedState] =
    useState(true);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    let mounted = true;

    const loadPreferences = async () => {
      try {
        const storedValue = await AsyncStorage.getItem(
          PREFERENCES_STORAGE_KEY,
        );
        if (!mounted) return;
        if (storedValue === null) {
          // Fresh install: pre-select device locale and prompt once before first lyrics/lesson.
          setTargetLanguageState(detectDeviceTargetLanguage());
          setLanguageOnboardingCompletedState(false);
        } else {
          const stored = parseStoredPreferences(storedValue);
          setKaraokeModeState(stored.karaokeMode ?? false);
          setAutoDetectEnabledState(
            typeof stored.autoDetectEnabled === "boolean"
              ? stored.autoDetectEnabled
              : true,
          );
          setLineLayoutState(sanitizeLineLayout(stored.lineLayout));
          setTargetLanguageState(sanitizeTargetLanguage(stored.targetLanguage));
          setStudyModeState(
            sanitizeStudyMode(stored.studyMode, stored.blurTranslations),
          );
          setStudyReminderState(sanitizeStudyReminder(stored.studyReminder));
          setDeepDiveHintDismissedState(Boolean(stored.deepDiveHintDismissed));
          // Existing users upgrading without this key default to completed so we don't interrupt them.
          setLanguageOnboardingCompletedState(
            typeof stored.languageOnboardingCompleted === "boolean"
              ? stored.languageOnboardingCompleted
              : true,
          );
        }
      } catch (error) {
        console.warn("Preferences load failed", error);
      } finally {
        if (mounted) setIsLoaded(true);
      }
    };

    void loadPreferences();

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!isLoaded) return;
    void AsyncStorage.setItem(
      PREFERENCES_STORAGE_KEY,
      JSON.stringify({
        karaokeMode,
        autoDetectEnabled,
        lineLayout,
        targetLanguage,
        studyMode,
        blurTranslations: studyMode === "blur",
        studyReminder,
        deepDiveHintDismissed,
        languageOnboardingCompleted,
      }),
    );
  }, [
    isLoaded,
    karaokeMode,
    autoDetectEnabled,
    lineLayout,
    targetLanguage,
    studyMode,
    studyReminder,
    deepDiveHintDismissed,
    languageOnboardingCompleted,
  ]);

  const setKaraokeMode = useCallback((enabled: boolean) => {
    setKaraokeModeState(enabled);
  }, []);

  const setAutoDetectEnabled = useCallback((enabled: boolean) => {
    setAutoDetectEnabledState(enabled);
  }, []);

  const setLineLayout = useCallback((layout: LineKind[]) => {
    setLineLayoutState(sanitizeLineLayout(layout));
  }, []);

  const resetLineLayout = useCallback(() => {
    setLineLayoutState(DEFAULT_LINE_LAYOUT);
  }, []);

  const setTargetLanguage = useCallback((language: TargetLanguageCode) => {
    setTargetLanguageState(sanitizeTargetLanguage(language));
    setLanguageOnboardingCompletedState(true);
  }, []);

  const completeLanguageOnboarding = useCallback(
    (language?: TargetLanguageCode) => {
      if (language !== undefined) {
        setTargetLanguageState(sanitizeTargetLanguage(language));
      }
      setLanguageOnboardingCompletedState(true);
    },
    [],
  );

  const setStudyMode = useCallback((mode: StudyMode) => {
    setStudyModeState(sanitizeStudyMode(mode));
  }, []);

  const setBlurTranslations = useCallback((enabled: boolean) => {
    setStudyModeState(enabled ? "blur" : "learn");
  }, []);

  const setStudyReminder = useCallback((patch: Partial<StudyReminderPrefs>) => {
    setStudyReminderState((prev) =>
      sanitizeStudyReminder({ ...prev, ...patch }),
    );
  }, []);

  const dismissReminderPrompt = useCallback(() => {
    setStudyReminderState((prev) => ({ ...prev, promptDismissed: true }));
  }, []);

  const dismissDeepDiveHint = useCallback(() => {
    setDeepDiveHintDismissedState(true);
  }, []);

  const blurTranslations = studyMode === "blur";

  const value = useMemo<PreferencesContextValue>(
    () => ({
      karaokeMode,
      setKaraokeMode,
      autoDetectEnabled,
      setAutoDetectEnabled,
      lineLayout,
      setLineLayout,
      resetLineLayout,
      targetLanguage,
      setTargetLanguage,
      studyMode,
      setStudyMode,
      blurTranslations,
      setBlurTranslations,
      studyReminder,
      setStudyReminder,
      dismissReminderPrompt,
      deepDiveHintDismissed,
      dismissDeepDiveHint,
      languageOnboardingCompleted,
      completeLanguageOnboarding,
      preferencesLoaded: isLoaded,
    }),
    [
      karaokeMode,
      setKaraokeMode,
      autoDetectEnabled,
      setAutoDetectEnabled,
      lineLayout,
      setLineLayout,
      resetLineLayout,
      targetLanguage,
      setTargetLanguage,
      studyMode,
      setStudyMode,
      blurTranslations,
      setBlurTranslations,
      studyReminder,
      setStudyReminder,
      dismissReminderPrompt,
      deepDiveHintDismissed,
      dismissDeepDiveHint,
      languageOnboardingCompleted,
      completeLanguageOnboarding,
      isLoaded,
    ],
  );

  return (
    <PreferencesContext.Provider value={value}>
      {children}
    </PreferencesContext.Provider>
  );
}
