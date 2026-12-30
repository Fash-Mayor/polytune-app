import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Platform, View } from "react-native";
import { vars } from "nativewind";
import * as SystemUI from "expo-system-ui";
import {
  DISCO_THEME_COLORS,
  THEME_PRESETS,
  THEME_STORAGE_KEY,
  type ThemeMode,
  type ThemeSurface,
} from "../constants/themePresets";
import { useAuth } from "../hooks/useAuth";
import { usePurchases } from "../hooks/usePurchases";
import {
  buildThemeCssVars,
  clampAccentForDarkMode,
  resolveAppThemePalette,
  type AppThemeColors,
} from "../utils/color";

type ThemeContextValue = {
  themeMode: ThemeMode;
  surface: ThemeSurface;
  accentColor: string;
  rawAccentColor: string;
  colors: AppThemeColors;
  isLightMode: boolean;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  setSurface: (surface: ThemeSurface) => Promise<void>;
  setCustomAccentColor: (color: string) => Promise<void>;
  isDiscoMode: boolean;
  isCustomTheme: boolean;
  didRevertPremiumTheme: boolean;
  clearThemeRevertedNotice: () => void;
  resetTheme: () => Promise<void>;
};

export const ThemeContext = createContext<ThemeContextValue | null>(null);

const DEFAULT_ACCENT = "#22C55E";
const DEFAULT_SURFACE: ThemeSurface = "dark";

function sanitizeSurface(raw: unknown): ThemeSurface {
  if (raw === "dark" || raw === "tinted" || raw === "light") {
    return raw;
  }
  return DEFAULT_SURFACE;
}

function parseStoredTheme(value: string | null): {
  mode: ThemeMode;
  accent: string;
  surface: ThemeSurface;
} {
  if (!value) {
    return {
      mode: "default",
      accent: DEFAULT_ACCENT,
      surface: DEFAULT_SURFACE,
    };
  }

  try {
    const parsed = JSON.parse(value) as {
      mode?: ThemeMode;
      accent?: string;
      surface?: ThemeSurface;
    };
    const mode = parsed.mode ?? "default";
    const accent =
      mode === "custom" && parsed.accent
        ? clampAccentForDarkMode(parsed.accent).hex
        : (parsed.accent ?? DEFAULT_ACCENT);
    const surface = sanitizeSurface(parsed.surface);
    return { mode, accent, surface };
  } catch {
    return {
      mode: "default",
      accent: DEFAULT_ACCENT,
      surface: DEFAULT_SURFACE,
    };
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const {
    isPro,
    isLoading: purchasesLoading,
    trialLoading,
    entitlementVerified,
  } = usePurchases();
  const [themeMode, setThemeModeState] = useState<ThemeMode>("default");
  const [rawAccentColor, setRawAccentColor] = useState(DEFAULT_ACCENT);
  const [surface, setSurfaceState] = useState<ThemeSurface>(DEFAULT_SURFACE);
  const [isLoaded, setIsLoaded] = useState(false);
  const [didRevertPremiumTheme, setDidRevertPremiumTheme] = useState(false);

  const clearThemeRevertedNotice = useCallback(() => {
    setDidRevertPremiumTheme(false);
  }, []);

  const persistTheme = useCallback(
    async (mode: ThemeMode, color: string, nextSurface: ThemeSurface) => {
      await AsyncStorage.setItem(
        THEME_STORAGE_KEY,
        JSON.stringify({ mode, accent: color, surface: nextSurface }),
      );
    },
    [],
  );

  useEffect(() => {
    let mounted = true;

    const loadTheme = async () => {
      try {
        const storedValue = await AsyncStorage.getItem(THEME_STORAGE_KEY);
        if (!mounted) return;

        const storedTheme = parseStoredTheme(storedValue);
        setThemeModeState(storedTheme.mode);
        setRawAccentColor(storedTheme.accent);
        setSurfaceState(storedTheme.surface);
      } catch (error) {
        console.warn("Theme load failed", error);
      } finally {
        if (mounted) setIsLoaded(true);
      }
    };

    void loadTheme();

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setDidRevertPremiumTheme(false);
    }
  }, [user]);

  // Safely revert Encore-only themes ("custom" / "disco") back to Classic Green
  // when a user's trial or Encore expires — strictly only once entitlement has
  // been verified (from live sync or persisted local snapshot), so offline
  // launches never erase a user's saved theme. All 3 surface styles stay free.
  useEffect(() => {
    if (
      !isLoaded ||
      !user ||
      purchasesLoading ||
      trialLoading ||
      !entitlementVerified
    ) {
      return;
    }
    if (!isPro && (themeMode === "custom" || themeMode === "disco")) {
      setThemeModeState("default");
      setRawAccentColor(DEFAULT_ACCENT);
      setDidRevertPremiumTheme(true);
      void persistTheme("default", DEFAULT_ACCENT, surface);
    }
  }, [
    isLoaded,
    user,
    purchasesLoading,
    trialLoading,
    entitlementVerified,
    isPro,
    themeMode,
    surface,
    persistTheme,
  ]);

  const setThemeMode = useCallback(
    async (mode: ThemeMode) => {
      if (mode === "custom") {
        setThemeModeState("custom");
        return;
      }

      const preset = THEME_PRESETS.find((entry) => entry.id === mode);
      const nextAccent = preset?.accent ?? DEFAULT_ACCENT;
      setThemeModeState(mode);
      setRawAccentColor(nextAccent);
      if (isLoaded) {
        await persistTheme(mode, nextAccent, surface);
      }
    },
    [isLoaded, persistTheme, surface],
  );

  const setSurface = useCallback(
    async (nextSurface: ThemeSurface) => {
      const safeSurface = sanitizeSurface(nextSurface);
      setSurfaceState(safeSurface);
      if (isLoaded) {
        const persistedAccent =
          themeMode === "disco"
            ? (THEME_PRESETS.find((entry) => entry.id === "default")?.accent ??
              DEFAULT_ACCENT)
            : rawAccentColor;
        await persistTheme(themeMode, persistedAccent, safeSurface);
      }
    },
    [isLoaded, persistTheme, rawAccentColor, themeMode],
  );

  const setCustomAccentColor = useCallback(
    async (color: string) => {
      const clamped = clampAccentForDarkMode(color).hex;
      setThemeModeState("custom");
      setRawAccentColor(clamped);
      if (isLoaded) {
        await persistTheme("custom", clamped, surface);
      }
    },
    [isLoaded, persistTheme, surface],
  );

  const resetTheme = useCallback(async () => {
    setThemeModeState("default");
    setRawAccentColor(DEFAULT_ACCENT);
    setSurfaceState(DEFAULT_SURFACE);
    if (isLoaded) {
      await AsyncStorage.removeItem(THEME_STORAGE_KEY);
    }
  }, [isLoaded]);

  const isDiscoMode = themeMode === "disco";
  const isCustomTheme = themeMode === "custom";

  useEffect(() => {
    if (!isLoaded) return;
    if (themeMode === "disco") return;
    void persistTheme(themeMode, rawAccentColor, surface);
  }, [rawAccentColor, isLoaded, persistTheme, surface, themeMode]);

  useEffect(() => {
    if (!isLoaded) return;
    if (themeMode !== "disco") return;

    const interval = setInterval(() => {
      setRawAccentColor(
        DISCO_THEME_COLORS[
          Math.floor(Math.random() * DISCO_THEME_COLORS.length)
        ],
      );
    }, 900);

    return () => clearInterval(interval);
  }, [isLoaded, themeMode]);

  const colors = useMemo(
    () => resolveAppThemePalette(rawAccentColor, surface, isDiscoMode),
    [rawAccentColor, surface, isDiscoMode],
  );

  const themeVarsStyle = useMemo(
    () => vars(buildThemeCssVars(colors)),
    [colors],
  );

  useEffect(() => {
    if (Platform.OS === "web") return;
    void SystemUI.setBackgroundColorAsync(colors.bg).catch(() => {});
  }, [colors.bg]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeMode,
      surface,
      accentColor: colors.accent,
      rawAccentColor,
      colors,
      isLightMode: colors.isLight,
      setThemeMode,
      setSurface,
      setCustomAccentColor,
      isDiscoMode,
      isCustomTheme,
      didRevertPremiumTheme,
      clearThemeRevertedNotice,
      resetTheme,
    }),
    [
      colors,
      rawAccentColor,
      surface,
      isCustomTheme,
      isDiscoMode,
      didRevertPremiumTheme,
      clearThemeRevertedNotice,
      resetTheme,
      setCustomAccentColor,
      setSurface,
      setThemeMode,
      themeMode,
    ],
  );

  return (
    <ThemeContext.Provider value={value}>
      <View style={[{ flex: 1, backgroundColor: colors.bg }, themeVarsStyle]}>
        {children}
      </View>
    </ThemeContext.Provider>
  );
}
