import { useEffect, useMemo, useRef, useState } from "react";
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
import {
  ACCENT_MAX_LIGHTNESS,
  ACCENT_MIN_LIGHTNESS,
  clampAccentForDarkMode,
  hexToHsl,
  hslToHex,
  isValidHexColor,
} from "../../utils/color";

const HUE_STOPS = Array.from({ length: 24 }, (_, idx) =>
  hslToHex(Math.round((idx / 23) * 350), 0.85, 0.58),
);

type VisualColorPickerProps = {
  value: string;
  onChange: (nextHex: string) => void;
};

export function VisualColorPicker({ value, onChange }: VisualColorPickerProps) {
  const initialHsl = useMemo(() => hexToHsl(value), []);
  const [hue, setHue] = useState(initialHsl.h);
  const [saturation, setSaturation] = useState(Math.max(0.45, initialHsl.s || 0.8));
  const [lightness, setLightness] = useState(
    Math.max(ACCENT_MIN_LIGHTNESS, Math.min(ACCENT_MAX_LIGHTNESS, initialHsl.l)),
  );
  const [showAdvancedHex, setShowAdvancedHex] = useState(false);
  const [hexDraft, setHexDraft] = useState(value.replace("#", "").toUpperCase());
  const [contrastNote, setContrastNote] = useState<string | null>(null);

  const hueBarWidthRef = useRef(1);
  const brightBarWidthRef = useRef(1);

  // Sync internal HSL state if parent changes `value` externally (e.g., resetTheme)
  useEffect(() => {
    const normalized = value.toUpperCase();
    const currentHex = hslToHex(hue, saturation, lightness);
    if (normalized !== currentHex) {
      const next = hexToHsl(value);
      setHue(next.h);
      setSaturation(Math.max(0.4, next.s || 0.78));
      setLightness(
        Math.max(ACCENT_MIN_LIGHTNESS, Math.min(ACCENT_MAX_LIGHTNESS, next.l)),
      );
      setHexDraft(normalized.replace("#", ""));
    }
  }, [value]);

  const commitHsl = (nextH: number, nextS: number, nextL: number) => {
    const clampedL = Math.max(
      ACCENT_MIN_LIGHTNESS,
      Math.min(ACCENT_MAX_LIGHTNESS, nextL),
    );
    const clampedS = Math.max(0.4, Math.min(0.95, nextS));
    const nextHex = hslToHex(nextH, clampedS, clampedL);
    setHue(nextH);
    setSaturation(clampedS);
    setLightness(clampedL);
    setHexDraft(nextHex.replace("#", ""));
    setContrastNote(null);
    onChange(nextHex);
  };

  const hueResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          const ratio = Math.max(
            0,
            Math.min(1, evt.nativeEvent.locationX / hueBarWidthRef.current),
          );
          commitHsl(Math.round(ratio * 359), saturation, lightness);
        },
        onPanResponderMove: (evt) => {
          const ratio = Math.max(
            0,
            Math.min(1, evt.nativeEvent.locationX / hueBarWidthRef.current),
          );
          commitHsl(Math.round(ratio * 359), saturation, lightness);
        },
      }),
    [saturation, lightness],
  );

  const brightnessResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          const ratio = Math.max(
            0,
            Math.min(1, evt.nativeEvent.locationX / brightBarWidthRef.current),
          );
          const nextL =
            ACCENT_MIN_LIGHTNESS +
            ratio * (ACCENT_MAX_LIGHTNESS - ACCENT_MIN_LIGHTNESS);
          commitHsl(hue, saturation, nextL);
        },
        onPanResponderMove: (evt) => {
          const ratio = Math.max(
            0,
            Math.min(1, evt.nativeEvent.locationX / brightBarWidthRef.current),
          );
          const nextL =
            ACCENT_MIN_LIGHTNESS +
            ratio * (ACCENT_MAX_LIGHTNESS - ACCENT_MIN_LIGHTNESS);
          commitHsl(hue, saturation, nextL);
        },
      }),
    [hue, saturation],
  );

  const previewHex = clampAccentForDarkMode(value).hex;
  const hueRatio = Math.max(0, Math.min(1, hue / 359));
  const brightRatio = Math.max(
    0,
    Math.min(
      1,
      (lightness - ACCENT_MIN_LIGHTNESS) /
        (ACCENT_MAX_LIGHTNESS - ACCENT_MIN_LIGHTNESS),
    ),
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
      setHue(hsl.h);
      setSaturation(Math.max(0.4, hsl.s || 0.78));
      setLightness(hsl.l);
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

  return (
    <View className="mt-4">
      {/* Live Mini Preview */}
      <View className="p-3.5 border rounded-2xl border-mine-border bg-mine-bg">
        <Text className="text-[10px] tracking-widest uppercase font-outfit-bold text-mine-muted">
          Live Preview
        </Text>
        <Text
          className="mt-2 text-base font-outfit-bold"
          style={{ color: previewHex }}
        >
          君の声を聴かせて
        </Text>
        <Text className="mt-0.5 text-xs font-sans text-mine-muted">
          Let me hear your voice
        </Text>
        <View
          className="self-start flex-row items-center px-4 py-2 mt-3 rounded-pill"
          style={{ backgroundColor: previewHex }}
        >
          <MaterialCommunityIcons name="translate" size={14} color="#121212" />
          <Text className="ml-1.5 text-xs font-outfit-bold text-[#121212]">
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
                setHue(hsl.h);
                setSaturation(Math.max(0.4, hsl.s || 0.8));
                setLightness(
                  Math.max(
                    ACCENT_MIN_LIGHTNESS,
                    Math.min(ACCENT_MAX_LIGHTNESS, hsl.l),
                  ),
                );
                setHexDraft(swatch.hex.replace("#", ""));
                setContrastNote(null);
                onChange(swatch.hex);
              }}
              accessibilityLabel={swatch.name}
              className="items-center justify-center w-9 h-9 border rounded-full"
              style={{
                backgroundColor: swatch.hex,
                borderColor: selected ? "#FFFFFF" : "rgba(255,255,255,0.22)",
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
        onLayout={(e: LayoutChangeEvent) => {
          hueBarWidthRef.current = Math.max(1, e.nativeEvent.layout.width);
        }}
        {...hueResponder.panHandlers}
        className="relative justify-center h-9"
      >
        <View className="flex-row h-4 overflow-hidden border rounded-full border-white/20">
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
        onLayout={(e: LayoutChangeEvent) => {
          brightBarWidthRef.current = Math.max(1, e.nativeEvent.layout.width);
        }}
        {...brightnessResponder.panHandlers}
        className="relative justify-center h-9"
      >
        <View className="flex-row h-4 overflow-hidden border rounded-full border-white/20">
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
