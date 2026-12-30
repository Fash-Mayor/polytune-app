import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  PanResponder,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { CURATED_ACCENT_SWATCHES } from "../../constants/themePresets";
import { useTheme } from "../../hooks/useTheme";
import {
  ACCENT_MAX_LIGHTNESS,
  ACCENT_MIN_LIGHTNESS,
  clampAccentForDarkMode,
  hexToHsl,
  hslToHex,
  isValidHexColor,
  resolveAppThemePalette,
} from "../../utils/color";

const HUE_STOPS = Array.from({ length: 24 }, (_, idx) =>
  hslToHex(Math.round((idx / 23) * 350), 0.85, 0.58),
);

type TrackMetrics = {
  pageX: number;
  width: number;
};

type VisualColorPickerProps = {
  value: string;
  onChange: (nextHex: string) => void;
  onDragStateChange?: (isDragging: boolean) => void;
};

function clampRatio(raw: number): number {
  return Math.max(0, Math.min(1, raw));
}

function clampLightness(raw: number): number {
  return Math.max(
    ACCENT_MIN_LIGHTNESS,
    Math.min(ACCENT_MAX_LIGHTNESS, raw),
  );
}

function clampSaturation(raw: number): number {
  return Math.max(0.4, Math.min(0.95, raw));
}

export function VisualColorPicker({
  value,
  onChange,
  onDragStateChange,
}: VisualColorPickerProps) {
  const { surface, colors } = useTheme();
  const initialHsl = useMemo(() => hexToHsl(value), []);
  const initialHue = initialHsl.h;
  const initialSat = clampSaturation(initialHsl.s || 0.8);
  const initialLig = clampLightness(initialHsl.l);

  const [hue, setHue] = useState(initialHue);
  const [saturation, setSaturation] = useState(initialSat);
  const [lightness, setLightness] = useState(initialLig);
  const [showAdvancedHex, setShowAdvancedHex] = useState(false);
  const [hexDraft, setHexDraft] = useState(
    value.replace("#", "").toUpperCase(),
  );
  const [contrastNote, setContrastNote] = useState<string | null>(null);

  // Refs keep live HSL/callbacks accessible inside stable PanResponders without recreating them mid-drag.
  const hueRef = useRef(initialHue);
  const saturationRef = useRef(initialSat);
  const lightnessRef = useRef(initialLig);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onDragStateChangeRef = useRef(onDragStateChange);
  onDragStateChangeRef.current = onDragStateChange;

  const isDraggingRef = useRef(false);
  const lastEmittedHexRef = useRef(value.toUpperCase());
  const pendingEmitRafRef = useRef<number | null>(null);
  const pendingEmitHexRef = useRef<string | null>(null);

  const hueTrackRef = useRef<View | null>(null);
  const brightTrackRef = useRef<View | null>(null);
  const hueTrackMetricsRef = useRef<TrackMetrics>({ pageX: 0, width: 1 });
  const brightTrackMetricsRef = useRef<TrackMetrics>({ pageX: 0, width: 1 });

  const cancelPendingEmit = () => {
    if (pendingEmitRafRef.current !== null) {
      cancelAnimationFrame(pendingEmitRafRef.current);
      pendingEmitRafRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cancelPendingEmit();
    };
  }, []);

  // Sync internal HSL state only when parent `value` changes externally (e.g., preset tap or resetTheme).
  useEffect(() => {
    if (isDraggingRef.current) return;
    const normalized = value.toUpperCase();
    if (normalized === lastEmittedHexRef.current) return;

    const next = hexToHsl(value);
    const nextSat = clampSaturation(next.s || 0.78);
    const nextLig = clampLightness(next.l);

    hueRef.current = next.h;
    saturationRef.current = nextSat;
    lightnessRef.current = nextLig;
    lastEmittedHexRef.current = normalized;

    setHue(next.h);
    setSaturation(nextSat);
    setLightness(nextLig);
    setHexDraft(normalized.replace("#", ""));
  }, [value]);

  const flushPendingEmit = () => {
    cancelPendingEmit();
    const pendingHex = pendingEmitHexRef.current;
    if (pendingHex !== null) {
      pendingEmitHexRef.current = null;
      onChangeRef.current(pendingHex);
    }
  };

  const commitHsl = (
    nextH: number,
    nextS: number,
    nextL: number,
    immediate = false,
  ) => {
    const clampedH = ((Math.round(nextH) % 360) + 360) % 360;
    const clampedS = clampSaturation(nextS);
    const clampedL = clampLightness(nextL);
    const nextHex = hslToHex(clampedH, clampedS, clampedL);

    hueRef.current = clampedH;
    saturationRef.current = clampedS;
    lightnessRef.current = clampedL;
    lastEmittedHexRef.current = nextHex.toUpperCase();

    setHue(clampedH);
    setSaturation(clampedS);
    setLightness(clampedL);
    setHexDraft(nextHex.replace("#", ""));
    setContrastNote(null);

    if (immediate) {
      cancelPendingEmit();
      pendingEmitHexRef.current = null;
      onChangeRef.current(nextHex);
      return;
    }

    pendingEmitHexRef.current = nextHex;
    if (pendingEmitRafRef.current === null) {
      pendingEmitRafRef.current = requestAnimationFrame(() => {
        pendingEmitRafRef.current = null;
        const queuedHex = pendingEmitHexRef.current;
        if (queuedHex !== null) {
          pendingEmitHexRef.current = null;
          onChangeRef.current(queuedHex);
        }
      });
    }
  };

  const commitHslRef = useRef(commitHsl);
  commitHslRef.current = commitHsl;

  const measureTrack = (
    trackRef: RefObject<View | null>,
    metricsRef: { current: TrackMetrics },
    onMeasured?: (pageX: number, width: number) => void,
  ) => {
    trackRef.current?.measureInWindow((x, _y, width) => {
      if (width > 0) {
        metricsRef.current = { pageX: x, width };
        onMeasured?.(x, width);
      }
    });
  };

  const hueResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: (evt) => {
          isDraggingRef.current = true;
          onDragStateChangeRef.current?.(true);

          const grantPageX = evt.nativeEvent.pageX;
          const metrics = hueTrackMetricsRef.current;
          if (metrics.width > 1) {
            const ratio = clampRatio((grantPageX - metrics.pageX) / metrics.width);
            commitHslRef.current(
              Math.round(ratio * 359),
              saturationRef.current,
              lightnessRef.current,
              true,
            );
          }

          measureTrack(hueTrackRef, hueTrackMetricsRef, (pageX, width) => {
            if (!isDraggingRef.current) return;
            const ratio = clampRatio((grantPageX - pageX) / width);
            commitHslRef.current(
              Math.round(ratio * 359),
              saturationRef.current,
              lightnessRef.current,
              true,
            );
          });
        },
        onPanResponderMove: (evt, gestureState) => {
          const touchX =
            gestureState.moveX > 0
              ? gestureState.moveX
              : evt.nativeEvent.pageX;
          const metrics = hueTrackMetricsRef.current;
          const ratio = clampRatio((touchX - metrics.pageX) / metrics.width);
          commitHslRef.current(
            Math.round(ratio * 359),
            saturationRef.current,
            lightnessRef.current,
            false,
          );
        },
        onPanResponderRelease: () => {
          isDraggingRef.current = false;
          onDragStateChangeRef.current?.(false);
          flushPendingEmit();
        },
        onPanResponderTerminate: () => {
          isDraggingRef.current = false;
          onDragStateChangeRef.current?.(false);
          flushPendingEmit();
        },
      }),
    [],
  );

  const brightnessResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: (evt) => {
          isDraggingRef.current = true;
          onDragStateChangeRef.current?.(true);

          const grantPageX = evt.nativeEvent.pageX;
          const metrics = brightTrackMetricsRef.current;
          if (metrics.width > 1) {
            const ratio = clampRatio((grantPageX - metrics.pageX) / metrics.width);
            const nextL =
              ACCENT_MIN_LIGHTNESS +
              ratio * (ACCENT_MAX_LIGHTNESS - ACCENT_MIN_LIGHTNESS);
            commitHslRef.current(
              hueRef.current,
              saturationRef.current,
              nextL,
              true,
            );
          }

          measureTrack(brightTrackRef, brightTrackMetricsRef, (pageX, width) => {
            if (!isDraggingRef.current) return;
            const ratio = clampRatio((grantPageX - pageX) / width);
            const nextL =
              ACCENT_MIN_LIGHTNESS +
              ratio * (ACCENT_MAX_LIGHTNESS - ACCENT_MIN_LIGHTNESS);
            commitHslRef.current(
              hueRef.current,
              saturationRef.current,
              nextL,
              true,
            );
          });
        },
        onPanResponderMove: (evt, gestureState) => {
          const touchX =
            gestureState.moveX > 0
              ? gestureState.moveX
              : evt.nativeEvent.pageX;
          const metrics = brightTrackMetricsRef.current;
          const ratio = clampRatio((touchX - metrics.pageX) / metrics.width);
          const nextL =
            ACCENT_MIN_LIGHTNESS +
            ratio * (ACCENT_MAX_LIGHTNESS - ACCENT_MIN_LIGHTNESS);
          commitHslRef.current(
            hueRef.current,
            saturationRef.current,
            nextL,
            false,
          );
        },
        onPanResponderRelease: () => {
          isDraggingRef.current = false;
          onDragStateChangeRef.current?.(false);
          flushPendingEmit();
        },
        onPanResponderTerminate: () => {
          isDraggingRef.current = false;
          onDragStateChangeRef.current?.(false);
          flushPendingEmit();
        },
      }),
    [],
  );

  const previewHex = clampAccentForDarkMode(
    hslToHex(hue, saturation, lightness),
  ).hex;
  const hueRatio = clampRatio(hue / 359);
  const brightRatio = clampRatio(
    (lightness - ACCENT_MIN_LIGHTNESS) /
      (ACCENT_MAX_LIGHTNESS - ACCENT_MIN_LIGHTNESS),
  );
  const brightnessStops = useMemo(
    () =>
      Array.from({ length: 12 }, (_, idx) => {
        const t = idx / 11;
        return hslToHex(
          hue,
          saturation,
          ACCENT_MIN_LIGHTNESS +
            t * (ACCENT_MAX_LIGHTNESS - ACCENT_MIN_LIGHTNESS),
        );
      }),
    [hue, saturation],
  );

  const handleHexChange = (text: string) => {
    const clean = text.replace(/[^0-9a-fA-F]/g, "").slice(0, 6).toUpperCase();
    setHexDraft(clean);
    if (clean.length === 6 && isValidHexColor(clean)) {
      const clamped = clampAccentForDarkMode(clean);
      const hsl = hexToHsl(clamped.hex);
      const nextSat = clampSaturation(hsl.s || 0.78);
      const nextLig = clampLightness(hsl.l);

      hueRef.current = hsl.h;
      saturationRef.current = nextSat;
      lightnessRef.current = nextLig;
      lastEmittedHexRef.current = clamped.hex.toUpperCase();
      cancelPendingEmit();
      pendingEmitHexRef.current = null;

      setHue(hsl.h);
      setSaturation(nextSat);
      setLightness(nextLig);
      setContrastNote(
        clamped.wasClamped
          ? "Adjusted slightly so buttons and lyrics stay easy to read on dark backgrounds."
          : null,
      );
      onChange(clamped.hex);
    } else {
      setContrastNote(null);
    }
  };

  const miniPalette = resolveAppThemePalette(previewHex, surface, false);

  return (
    <View className="mt-4">
      {/* Live Mini Preview */}
      <View
        className="p-3.5 border rounded-2xl"
        style={{
          backgroundColor: miniPalette.bg,
          borderColor: miniPalette.border,
        }}
      >
        <Text
          className="text-[10px] tracking-widest uppercase font-outfit-bold"
          style={{ color: miniPalette.muted }}
        >
          Live Preview
        </Text>
        <Text
          className="mt-2 text-base font-outfit-bold"
          style={{ color: miniPalette.accent }}
        >
          君の声を聴かせて
        </Text>
        <Text
          className="mt-0.5 text-xs font-sans"
          style={{ color: miniPalette.muted }}
        >
          Let me hear your voice
        </Text>
        <View
          className="self-start flex-row items-center px-4 py-2 mt-3 rounded-pill"
          style={{ backgroundColor: miniPalette.accent }}
        >
          <MaterialCommunityIcons
            name="translate"
            size={14}
            color={miniPalette.onAccent}
          />
          <Text
            className="ml-1.5 text-xs font-outfit-bold"
            style={{ color: miniPalette.onAccent }}
          >
            Start Translation
          </Text>
        </View>
      </View>

      {/* 24-Color Swatch Grid */}
      <Text className="mt-4 mb-2 text-xs font-outfit-semibold text-mine-muted">
        Tap a Color
      </Text>
      <View className="flex-row flex-wrap gap-2.5">
        {CURATED_ACCENT_SWATCHES.map((swatch) => {
          const selected = previewHex === swatch.hex.toUpperCase();
          return (
            <TouchableOpacity
              key={swatch.hex}
              onPress={() => {
                const hsl = hexToHsl(swatch.hex);
                const nextSat = clampSaturation(hsl.s || 0.8);
                const nextLig = clampLightness(hsl.l);

                hueRef.current = hsl.h;
                saturationRef.current = nextSat;
                lightnessRef.current = nextLig;
                lastEmittedHexRef.current = swatch.hex.toUpperCase();
                cancelPendingEmit();
                pendingEmitHexRef.current = null;

                setHue(hsl.h);
                setSaturation(nextSat);
                setLightness(nextLig);
                setHexDraft(swatch.hex.replace("#", "").toUpperCase());
                setContrastNote(null);
                onChange(swatch.hex);
              }}
              accessibilityLabel={swatch.name}
              className="items-center justify-center w-9 h-9 border rounded-full"
              style={{
                backgroundColor: swatch.hex,
                borderColor: selected ? colors.text : colors.border,
                borderWidth: selected ? 2.5 : 1,
              }}
            >
              {selected ? (
                <MaterialCommunityIcons
                  name="check"
                  size={16}
                  color="#121212"
                />
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Interactive Hue Spectrum Slider */}
      <Text className="mt-5 mb-2 text-xs font-outfit-semibold text-mine-muted">
        Color Shade
      </Text>
      <View
        ref={hueTrackRef}
        collapsable={false}
        onLayout={(e: LayoutChangeEvent) => {
          hueTrackMetricsRef.current.width = Math.max(
            1,
            e.nativeEvent.layout.width,
          );
          measureTrack(hueTrackRef, hueTrackMetricsRef);
        }}
        {...hueResponder.panHandlers}
        className="relative justify-center h-10"
      >
        <View
          pointerEvents="none"
          className="flex-row h-4 overflow-hidden border rounded-full border-white/20"
        >
          {HUE_STOPS.map((stopHex, index) => (
            <View
              key={`${stopHex}-${index}`}
              className="flex-1 h-full"
              style={{ backgroundColor: stopHex }}
            />
          ))}
        </View>
        <View
          pointerEvents="none"
          className="absolute w-6 h-6 -ml-3 border-2 border-white rounded-full shadow"
          style={{
            left: `${hueRatio * 100}%`,
            backgroundColor: hslToHex(hue, 0.85, 0.58),
          }}
        />
      </View>

      {/* Interactive Vibrancy / Brightness Slider */}
      <Text className="mt-3 mb-2 text-xs font-outfit-semibold text-mine-muted">
        Brightness
      </Text>
      <View
        ref={brightTrackRef}
        collapsable={false}
        onLayout={(e: LayoutChangeEvent) => {
          brightTrackMetricsRef.current.width = Math.max(
            1,
            e.nativeEvent.layout.width,
          );
          measureTrack(brightTrackRef, brightTrackMetricsRef);
        }}
        {...brightnessResponder.panHandlers}
        className="relative justify-center h-10"
      >
        <View
          pointerEvents="none"
          className="flex-row h-4 overflow-hidden border rounded-full border-white/20"
        >
          {brightnessStops.map((stopHex, index) => (
            <View
              key={`${stopHex}-${index}`}
              className="flex-1 h-full"
              style={{ backgroundColor: stopHex }}
            />
          ))}
        </View>
        <View
          pointerEvents="none"
          className="absolute w-6 h-6 -ml-3 border-2 border-white rounded-full shadow"
          style={{
            left: `${brightRatio * 100}%`,
            backgroundColor: previewHex,
          }}
        />
      </View>

      {/* Optional Collapsed Hex Input */}
      <TouchableOpacity
        onPress={() => setShowAdvancedHex((prev) => !prev)}
        activeOpacity={0.75}
        className="flex-row items-center self-start mt-4"
      >
        <MaterialCommunityIcons
          name={showAdvancedHex ? "chevron-up" : "chevron-down"}
          size={16}
          color="#A1A1AA"
        />
        <Text className="ml-1 text-xs font-outfit-semibold text-mine-muted">
          Advanced: Hex code
        </Text>
      </TouchableOpacity>

      {showAdvancedHex ? (
        <View className="mt-2.5">
          <View className="flex-row items-center px-3.5 border rounded-xl border-mine-border bg-mine-input">
            <Text className="text-base font-outfit-bold text-mine-muted">#</Text>
            <TextInput
              className="flex-1 py-2.5 pl-1.5 text-base font-outfit-medium text-mine-white"
              value={hexDraft}
              onChangeText={handleHexChange}
              placeholder="22C55E"
              placeholderTextColor="#71717A"
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={6}
            />
          </View>
          {contrastNote ? (
            <Text className="mt-1.5 text-[11px] font-sans text-amber-300">
              {contrastNote}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
