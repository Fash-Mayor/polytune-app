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
import { DISCO_THEME_COLORS } from "../../constants/themePresets";
import type { TargetLanguageCode } from "../../constants/languages";
import type { LineKind, LyricLine } from "../../types/lyrics";

export const MAX_SHARE_LYRIC_LINES = 4;

const POLYTUNE_LOGO = require("../../assets/PolyTuneLogo.png");

export type ShareLyricsSnapshot = {
  trackTitle: string;
  artistName: string;
  albumArt?: string;
  lines: LyricLine[];
  selectedIndices: number[];
  targetLanguage: TargetLanguageCode;
  initialLayers: LineKind[];
  lineOrder: LineKind[];
};

type ShareLyricsCardModalProps = {
  visible: boolean;
  snapshot: ShareLyricsSnapshot | null;
  onClose: () => void;
  onShareComplete?: () => void;
};

type CardStyleId = "signature" | "tinted" | "paper";

type CardPalette = {
  id: CardStyleId;
  label: string;
  cardBg: string;
  headerBg: string;
  border: string;
  primaryText: string;
  secondaryText: string;
  mutedText: string;
  romanizedText: string;
  accent: string;
  orbGlow: string;
  divider: string;
  swatchBg: string;
};

const LAYER_META: Record<LineKind, { label: string }> = {
  o: { label: "Original" },
  r: { label: "Romanised" },
  tr: { label: "Translation" },
};

const LAYER_ORDER_FALLBACK: LineKind[] = ["o", "r", "tr"];

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.replace(/^#/, "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function blendHex(fgHex: string, bgHex: string, fgWeight: number): string {
  const fg = parseHexRgb(fgHex);
  const bg = parseHexRgb(bgHex);
  if (!fg || !bg) return bgHex;
  const w = Math.max(0, Math.min(1, fgWeight));
  const toHex = (n: number) =>
    Math.round(n).toString(16).padStart(2, "0");
  const r = fg[0] * w + bg[0] * (1 - w);
  const g = fg[1] * w + bg[1] * (1 - w);
  const b = fg[2] * w + bg[2] * (1 - w);
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function getLineField(line: LyricLine, kind: LineKind): string {
  if (kind === "o") return line.o?.trim() ?? "";
  if (kind === "r") return line.r?.trim() ?? "";
  return line.tr?.trim() ?? "";
}

function getAvailableLayers(
  lines: LyricLine[],
  lineOrder: LineKind[],
): LineKind[] {
  const ordered = Array.from(
    new Set<LineKind>([...lineOrder, ...LAYER_ORDER_FALLBACK]),
  );

  const hasDistinctOriginal = lines.some((l) => Boolean(getLineField(l, "o")));
  const hasDistinctRomanised = lines.some((l) => {
    const r = getLineField(l, "r");
    const o = getLineField(l, "o");
    return Boolean(r) && (!hasDistinctOriginal || r !== o);
  });
  const hasDistinctTranslation = lines.some((l) => {
    const tr = getLineField(l, "tr");
    const o = getLineField(l, "o");
    return Boolean(tr) && (!hasDistinctOriginal || tr !== o);
  });

  const available = ordered.filter((kind) => {
    if (kind === "o") return hasDistinctOriginal;
    if (kind === "r") return hasDistinctRomanised;
    return hasDistinctTranslation;
  });

  if (available.length > 0) return available;

  // Fallback if all fields happened to be empty except one
  const anyKind = ordered.find((kind) =>
    lines.some((l) => Boolean(getLineField(l, kind))),
  );
  return anyKind ? [anyKind] : ["o"];
}

export function ShareLyricsCardModal({
  visible,
  snapshot,
  onClose,
  onShareComplete,
}: ShareLyricsCardModalProps) {
  const insets = useSafeAreaInsets();
  const posthog = usePostHog();
  const { accentColor, rawAccentColor, surface, colors, themeMode, isDiscoMode } =
    useTheme();

  const cardRef = useRef<View>(null);
  const [cardAccent, setCardAccent] = useState(rawAccentColor);
  const [styleId, setStyleId] = useState<CardStyleId>(
    surface === "light" ? "paper" : surface === "tinted" ? "tinted" : "signature",
  );
  const [activeLayers, setActiveLayers] = useState<LineKind[]>(["o", "tr"]);
  const [artLoadFailed, setArtLoadFailed] = useState(false);
  const [sharing, setSharing] = useState(false);

  const availableLayers = useMemo(() => {
    if (!snapshot || snapshot.lines.length === 0) return ["o"] as LineKind[];
    return getAvailableLayers(snapshot.lines, snapshot.lineOrder);
  }, [snapshot]);

  // Snapshot the active theme accent & surface when opening so Disco Mode's 900ms rotation
  // never flickers the preview or exported PNG mid-capture, and the card defaults to the
  // user's current App Look.
  useEffect(() => {
    if (!visible) return;
    setCardAccent(rawAccentColor);
    setStyleId(
      surface === "light"
        ? "paper"
        : surface === "tinted"
          ? "tinted"
          : "signature",
    );
    setArtLoadFailed(false);
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  // Initialize visible card layers whenever the snapshot opens/changes.
  useEffect(() => {
    if (!visible || !snapshot) return;
    const initial = snapshot.initialLayers.filter((kind) =>
      availableLayers.includes(kind),
    );
    setActiveLayers(
      initial.length > 0 ? initial : [availableLayers[0] ?? "o"],
    );
  }, [visible, snapshot, availableLayers]);

  const palettes = useMemo<CardPalette[]>(() => {
    const tintedBg = blendHex(cardAccent, "#0B0B0D", 0.24);
    const tintedHeader = blendHex(cardAccent, "#121216", 0.34);
    const paperAccent = blendHex(cardAccent, "#111114", 0.72);
    return [
      {
        id: "signature",
        label: "Dark Theme",
        cardBg: "#121215",
        headerBg: "#1A1A1F",
        border: `${cardAccent}66`,
        primaryText: "#FFFFFF",
        secondaryText: "#D4D4D8",
        mutedText: "#A1A1AA",
        romanizedText: cardAccent,
        accent: cardAccent,
        orbGlow: `${cardAccent}24`,
        divider: "rgba(255,255,255,0.10)",
        swatchBg: "#121215",
      },
      {
        id: "tinted",
        label: "Theme Tint",
        cardBg: tintedBg,
        headerBg: tintedHeader,
        border: `${cardAccent}88`,
        primaryText: "#FFFFFF",
        secondaryText: "#E4E4E7",
        mutedText: "#CBD5E1",
        romanizedText: blendHex("#FFFFFF", cardAccent, 0.55),
        accent: cardAccent,
        orbGlow: `${cardAccent}36`,
        divider: "rgba(255,255,255,0.14)",
        swatchBg: tintedBg,
      },
      {
        id: "paper",
        label: "Warm Light",
        cardBg: "#F4F1EA",
        headerBg: "#EAE4D7",
        border: `${cardAccent}77`,
        primaryText: "#141416",
        secondaryText: "#3F3F46",
        mutedText: "#71717A",
        romanizedText: paperAccent,
        accent: paperAccent,
        orbGlow: `${cardAccent}22`,
        divider: "rgba(20,20,22,0.10)",
        swatchBg: "#F4F1EA",
      },
    ];
  }, [cardAccent]);

  const activePalette = useMemo(
    () => palettes.find((p) => p.id === styleId) ?? palettes[0]!,
    [palettes, styleId],
  );

  const orderedActiveLayers = useMemo(() => {
    const order = Array.from(
      new Set<LineKind>([
        ...(snapshot?.lineOrder ?? LAYER_ORDER_FALLBACK),
        ...LAYER_ORDER_FALLBACK,
      ]),
    );
    return order.filter((kind) => activeLayers.includes(kind));
  }, [snapshot?.lineOrder, activeLayers]);

  // Build deduplicated sub-lines for each selected lyric row.
  const renderedLineBlocks = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.lines.map((line, lineIdx) => {
      const seen = new Set<string>();
      const subLines: { kind: LineKind; text: string }[] = [];

      for (const kind of orderedActiveLayers) {
        const text = getLineField(line, kind);
        if (!text || seen.has(text)) continue;
        seen.add(text);
        subLines.push({ kind, text });
      }

      if (subLines.length === 0) {
        const fallback =
          getLineField(line, "o") ||
          getLineField(line, "tr") ||
          getLineField(line, "r");
        if (fallback) {
          subLines.push({ kind: orderedActiveLayers[0] ?? "o", text: fallback });
        }
      }

      const prevSelectedIndex =
        lineIdx > 0 ? snapshot.selectedIndices[lineIdx - 1] : null;
      const currentSelectedIndex = snapshot.selectedIndices[lineIdx] ?? lineIdx;
      const hasGapBefore =
        prevSelectedIndex !== null &&
        currentSelectedIndex - prevSelectedIndex > 1;

      return {
        key: `${currentSelectedIndex}-${line.timeMs}`,
        subLines,
        hasGapBefore,
      };
    });
  }, [snapshot, orderedActiveLayers]);

  const totalSubLines = useMemo(
    () =>
      renderedLineBlocks.reduce((acc, block) => acc + block.subLines.length, 0),
    [renderedLineBlocks],
  );

  const typography = useMemo(() => {
    if (totalSubLines <= 4) {
      return {
        primarySize: 20,
        primaryLineHeight: 27,
        secondarySize: 14,
        secondaryLineHeight: 20,
        blockGap: 14,
      };
    }
    if (totalSubLines <= 8) {
      return {
        primarySize: 17,
        primaryLineHeight: 23,
        secondarySize: 13,
        secondaryLineHeight: 18,
        blockGap: 11,
      };
    }
    return {
      primarySize: 15,
      primaryLineHeight: 20,
      secondarySize: 12,
      secondaryLineHeight: 16,
      blockGap: 9,
    };
  }, [totalSubLines]);

  const handleToggleLayer = useCallback(
    (kind: LineKind) => {
      const isSelected = activeLayers.includes(kind);
      if (isSelected && activeLayers.length <= 1) {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Warning,
        ).catch(() => {});
        return;
      }
      void Haptics.selectionAsync().catch(() => {});
      setActiveLayers((prev) =>
        prev.includes(kind)
          ? prev.filter((item) => item !== kind)
          : [...prev, kind],
      );
    },
    [activeLayers],
  );

  const handleShuffleDiscoAccent = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    setCardAccent((prev) => {
      const currentIdx = DISCO_THEME_COLORS.findIndex(
        (c) => c.toLowerCase() === prev.toLowerCase(),
      );
      const nextIdx = (currentIdx + 1) % DISCO_THEME_COLORS.length;
      return DISCO_THEME_COLORS[nextIdx] ?? DISCO_THEME_COLORS[0]!;
    });
  }, []);

  const handleShareCard = useCallback(async () => {
    if (sharing || !cardRef.current || !snapshot) return;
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
        fileName: "polytune-lyrics-card",
      });

      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});

      await Sharing.shareAsync(capturedUri, {
        mimeType: "image/png",
        dialogTitle: `Share lyrics — ${snapshot.trackTitle}`,
        UTI: "public.png",
      });

      posthog?.capture("Lyrics_Card_Shared", {
        lineCount: snapshot.lines.length,
        layers: orderedActiveLayers,
        styleId,
        themeMode,
        targetLanguage: snapshot.targetLanguage,
      });

      onShareComplete?.();
    } catch (err: any) {
      showAppAlert(
        "Share failed",
        err?.message ?? "Could not capture your lyrics card right now.",
      );
    } finally {
      if (capturedUri) {
        try {
          releaseCapture(capturedUri);
        } catch {
          // Ignore cleanup errors
        }
      }
      setSharing(false);
    }
  }, [
    sharing,
    snapshot,
    posthog,
    orderedActiveLayers,
    styleId,
    themeMode,
    onShareComplete,
  ]);

  if (!snapshot) return null;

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
            <View className="flex-row items-center flex-1 pr-3">
              <View
                className="items-center justify-center w-9 h-9 mr-3 rounded-full"
                style={{ backgroundColor: `${cardAccent}22` }}
              >
                <MaterialCommunityIcons
                  name="card-text-outline"
                  size={19}
                  color={cardAccent}
                />
              </View>
              <View className="flex-1">
                <Text className="text-base font-outfit-bold text-mine-white">
                  Share Lyrics Card
                </Text>
                <Text className="text-xs font-sans text-mine-muted">
                  {snapshot.lines.length}{" "}
                  {snapshot.lines.length === 1 ? "line" : "lines"} selected
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={onClose}
              className="flex-row items-center px-3 py-1.5 mr-2 border rounded-full border-mine-border bg-mine-input"
              accessibilityLabel="Edit selected lines"
            >
              <Text className="text-xs font-outfit-semibold text-mine-white">
                Edit lines
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={onClose}
              className="items-center justify-center border rounded-full w-9 h-9 border-mine-border bg-mine-input"
              accessibilityLabel="Close Share Lyrics Card"
            >
              <MaterialCommunityIcons name="close" size={18} color="#A1A1AA" />
            </TouchableOpacity>
          </View>

          <ScrollView
            contentContainerStyle={{ padding: 18, paddingBottom: 24 }}
            showsVerticalScrollIndicator={false}
          >
            {/* Layer visibility chips */}
            {availableLayers.length > 1 ? (
              <View className="mb-4">
                <Text className="mb-2 text-[11px] tracking-wider uppercase font-outfit-bold text-mine-muted">
                  Layers Shown
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {availableLayers.map((kind) => {
                    const active = activeLayers.includes(kind);
                    return (
                      <TouchableOpacity
                        key={kind}
                        onPress={() => handleToggleLayer(kind)}
                        activeOpacity={0.8}
                        className="flex-row items-center px-3 py-1.5 border rounded-full"
                        style={{
                          borderColor: active ? accentColor : colors.border,
                          backgroundColor: active
                            ? `${accentColor}22`
                            : colors.surface,
                        }}
                      >
                        <MaterialCommunityIcons
                          name={active ? "check-circle" : "circle-outline"}
                          size={14}
                          color={active ? accentColor : colors.dim}
                        />
                        <Text
                          className="ml-1.5 text-xs font-outfit-semibold"
                          style={{ color: active ? colors.text : colors.muted }}
                        >
                          {LAYER_META[kind].label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* Capturable Share Card */}
            <View
              ref={cardRef}
              collapsable={false}
              className="p-5 overflow-hidden border rounded-3xl"
              style={{
                backgroundColor: activePalette.cardBg,
                borderColor: activePalette.border,
              }}
            >
              {/* Track Header */}
              <View
                className="flex-row items-center p-2.5 rounded-2xl"
                style={{ backgroundColor: activePalette.headerBg }}
              >
                {snapshot.albumArt && !artLoadFailed ? (
                  <Image
                    source={{ uri: snapshot.albumArt }}
                    onError={() => setArtLoadFailed(true)}
                    className="w-11 h-11 rounded-xl"
                    resizeMode="cover"
                  />
                ) : (
                  <View
                    className="items-center justify-center w-11 h-11 rounded-xl"
                    style={{ backgroundColor: `${cardAccent}26` }}
                  >
                    <MaterialCommunityIcons
                      name="music-note"
                      size={22}
                      color={activePalette.accent}
                    />
                  </View>
                )}

                <View className="flex-1 ml-3 min-w-0">
                  <Text
                    className="text-sm leading-5 font-outfit-bold"
                    style={{ color: activePalette.primaryText }}
                    numberOfLines={2}
                  >
                    {snapshot.trackTitle}
                  </Text>
                  <Text
                    className="text-xs font-outfit-medium"
                    style={{ color: activePalette.mutedText }}
                    numberOfLines={1}
                  >
                    {snapshot.artistName}
                  </Text>
                </View>
              </View>

              {/* Selected Lyrics Body */}
              <View
                className="mt-5 pl-3.5"
                style={{
                  borderLeftWidth: 3,
                  borderLeftColor: activePalette.accent,
                  gap: typography.blockGap,
                }}
              >
                {renderedLineBlocks.map((block) => (
                  <View key={block.key}>
                    {block.hasGapBefore ? (
                      <Text
                        className="mb-1.5 text-xs tracking-widest font-outfit-bold"
                        style={{ color: activePalette.mutedText }}
                      >
                        • • •
                      </Text>
                    ) : null}

                    {block.subLines.map((sub, subIdx) => {
                      const isPrimary = subIdx === 0;
                      const color = isPrimary
                        ? activePalette.primaryText
                        : sub.kind === "r"
                          ? activePalette.romanizedText
                          : activePalette.secondaryText;

                      return (
                        <Text
                          key={`${sub.kind}-${subIdx}`}
                          className={
                            isPrimary
                              ? "font-outfit-bold"
                              : sub.kind === "r"
                                ? "mt-0.5 font-outfit-semibold"
                                : "mt-0.5 font-outfit-medium"
                          }
                          style={{
                            color,
                            fontSize: isPrimary
                              ? typography.primarySize
                              : typography.secondarySize,
                            lineHeight: isPrimary
                              ? typography.primaryLineHeight
                              : typography.secondaryLineHeight,
                          }}
                        >
                          {sub.text}
                        </Text>
                      );
                    })}
                  </View>
                ))}
              </View>

              {/* PolyTune Logo Footer */}
              <View
                className="flex-row items-center justify-between pt-3.5 mt-5"
                style={{
                  borderTopWidth: 1,
                  borderTopColor: activePalette.divider,
                }}
              >
                <View className="flex-row items-center">
                  <Image
                    source={POLYTUNE_LOGO}
                    style={{ width: 22, height: 22 }}
                    resizeMode="contain"
                  />
                  <Text
                    className="ml-2 text-xs tracking-wider uppercase font-outfit-bold"
                    style={{ color: activePalette.primaryText }}
                  >
                    PolyTune
                  </Text>
                </View>

                <Text
                  className="text-[11px] font-outfit-medium"
                  style={{ color: activePalette.mutedText }}
                >
                  polytune.app
                </Text>
              </View>
            </View>

            {/* Theme Style Picker */}
            <Text className="mt-5 mb-2 text-xs tracking-wider uppercase font-outfit-bold text-mine-muted">
              Card Theme
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {palettes.map((palette) => {
                const selected = palette.id === styleId;
                return (
                  <TouchableOpacity
                    key={palette.id}
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      setStyleId(palette.id);
                    }}
                    activeOpacity={0.8}
                    className="flex-row items-center px-3 py-2 border rounded-full"
                    style={{
                      borderColor: selected ? accentColor : colors.border,
                      backgroundColor: selected
                        ? `${accentColor}22`
                        : colors.surface,
                    }}
                  >
                    <View
                      className="w-3.5 h-3.5 mr-2 rounded-full border"
                      style={{
                        backgroundColor: palette.swatchBg,
                        borderColor: cardAccent,
                      }}
                    />
                    <Text className="text-xs font-outfit-semibold text-mine-white">
                      {palette.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}

              {isDiscoMode ? (
                <TouchableOpacity
                  onPress={handleShuffleDiscoAccent}
                  activeOpacity={0.8}
                  className="flex-row items-center px-3 py-2 border rounded-full border-mine-border bg-mine-input"
                >
                  <MaterialCommunityIcons
                    name="shuffle-variant"
                    size={14}
                    color={cardAccent}
                  />
                  <Text className="ml-1.5 text-xs font-outfit-semibold text-mine-white">
                    Shuffle
                  </Text>
                </TouchableOpacity>
              ) : null}
            </ScrollView>

            {/* Share CTA */}
            <TouchableOpacity
              onPress={() => void handleShareCard()}
              disabled={sharing}
              activeOpacity={0.85}
              className="flex-row items-center justify-center py-4 mt-5 rounded-2xl"
              style={{
                backgroundColor: cardAccent,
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
                    Share Lyrics Card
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
