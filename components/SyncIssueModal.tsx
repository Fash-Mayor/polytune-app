import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../hooks/useTheme";
import { MAX_SYNC_NOTE_CHARS } from "../services/reportingService";

const MIN_LYRIC_OFFSET_MS = -5_000;
const MAX_LYRIC_OFFSET_MS = 5_000;
const LYRIC_OFFSET_STEP_MS = 500;

type SyncIssueModalProps = {
  visible: boolean;
  trackTitle: string;
  trackArtist: string;
  isSynced?: boolean;
  lyricOffsetMs?: number;
  onChangeLyricOffsetMs?: (nextOffsetMs: number) => void;
  onClose: () => void;
  onSubmit: (note: string) => Promise<void>;
};

type SubmitState = "form" | "submitting" | "success" | "error";

export function SyncIssueModal({
  visible,
  trackTitle,
  trackArtist,
  isSynced = false,
  lyricOffsetMs = 0,
  onChangeLyricOffsetMs,
  onClose,
  onSubmit,
}: SyncIssueModalProps) {
  const { accentColor, colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [note, setNote] = useState("");
  const [state, setState] = useState<SubmitState>("form");
  const [errorMessage, setErrorMessage] = useState("");
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  // Reset to a clean form every time the modal is (re)opened for a new report.
  useEffect(() => {
    if (visible) {
      setNote("");
      setState("form");
      setErrorMessage("");
      setKeyboardHeight(0);
    }
  }, [visible]);

  useEffect(() => {
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

    const showSub = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(e.endCoordinates.height);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });

    const formattedOffset =
    lyricOffsetMs === 0
      ? "0.0s"
      : `${lyricOffsetMs > 0 ? "+" : ""}${(lyricOffsetMs / 1000).toFixed(1)}s`;
  const canDecreaseOffset = lyricOffsetMs > MIN_LYRIC_OFFSET_MS;
  const canIncreaseOffset = lyricOffsetMs < MAX_LYRIC_OFFSET_MS;

  return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const handleSubmit = async () => {
    Keyboard.dismiss();
    setState("submitting");
    try {
      await onSubmit(note);
      setState("success");
    } catch (err: any) {
      setErrorMessage(err?.message ?? "Something went wrong.");
      setState("error");
    }
  };

  const bottomOffset =
    keyboardHeight > 0
      ? keyboardHeight + 16
      : Math.max(insets.bottom + 16, 32);

  const formattedOffset =
    lyricOffsetMs === 0
      ? "0.0s"
      : `${lyricOffsetMs > 0 ? "+" : ""}${(lyricOffsetMs / 1000).toFixed(1)}s`;
  const canDecreaseOffset = lyricOffsetMs > MIN_LYRIC_OFFSET_MS;
  const canIncreaseOffset = lyricOffsetMs < MAX_LYRIC_OFFSET_MS;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1 bg-black/80"
      >
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: "flex-end",
            paddingHorizontal: 16,
            paddingTop: insets.top + 24,
            paddingBottom: bottomOffset,
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Pressable
            className="flex-1"
            onPress={() => {
              if (keyboardHeight > 0) Keyboard.dismiss();
            }}
          />
          <View className="w-full p-6 border rounded-3xl border-mine-border bg-mine-card">
          {state === "success" ? (
            <View className="items-center py-2">
              <View
                className="items-center justify-center w-14 h-14 mb-4 rounded-full"
                style={{ backgroundColor: `${accentColor}22` }}
              >
                <MaterialCommunityIcons
                  name="check-circle-outline"
                  size={30}
                  color={accentColor}
                />
              </View>
              <Text className="text-lg text-center font-outfit-bold text-mine-white">
                Thank You!
              </Text>
              <Text className="mt-1 text-sm text-center font-sans text-mine-muted">
                The problem has been logged for correction.
              </Text>
              <TouchableOpacity
                onPress={onClose}
                className="w-full items-center justify-center rounded-pill py-3.5 mt-6"
                style={{ backgroundColor: accentColor }}
              >
                <Text className="text-base font-outfit-bold text-mine-bg">
                  Done
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <View className="items-center mb-5">
                <View
                  className="items-center justify-center w-14 h-14 mb-3 rounded-full"
                  style={{ backgroundColor: `${accentColor}22` }}
                >
                  <MaterialCommunityIcons
                    name="alert-circle-outline"
                    size={28}
                    color={accentColor}
                  />
                </View>
                <Text className="text-xl text-center font-outfit-bold text-mine-white">
                  Report an Issue
                </Text>
                <Text
                  className="mt-1 text-sm text-center font-sans text-mine-muted"
                  numberOfLines={1}
                >
                  {trackTitle} — {trackArtist}
                </Text>
              </View>

              {isSynced && onChangeLyricOffsetMs ? (
                <View className="p-3.5 mb-5 border rounded-2xl border-mine-border bg-mine-surface">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs tracking-widest font-outfit-bold text-mine-muted">
                      QUICK TIMING ADJUST
                    </Text>
                    {lyricOffsetMs !== 0 ? (
                      <TouchableOpacity
                        onPress={() => onChangeLyricOffsetMs(0)}
                        hitSlop={8}
                        activeOpacity={0.75}
                      >
                        <Text
                          className="text-xs font-outfit-semibold"
                          style={{ color: accentColor }}
                        >
                          Reset
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  <Text className="mt-1 text-xs font-sans text-mine-muted">
                    Lyrics behind? Tap +0.5s · Too early? Tap -0.5s
                  </Text>
                  <View className="flex-row items-center justify-between gap-2.5 mt-3">
                    <TouchableOpacity
                      onPress={() =>
                        onChangeLyricOffsetMs(
                          Math.max(
                            MIN_LYRIC_OFFSET_MS,
                            lyricOffsetMs - LYRIC_OFFSET_STEP_MS,
                          ),
                        )
                      }
                      disabled={!canDecreaseOffset || state === "submitting"}
                      activeOpacity={0.8}
                      className="items-center justify-center flex-1 py-2.5 border rounded-xl border-mine-border bg-mine-input"
                      style={{ opacity: canDecreaseOffset ? 1 : 0.4 }}
                    >
                      <Text className="text-sm font-outfit-semibold text-mine-white">
                        -0.5s
                      </Text>
                    </TouchableOpacity>

                    <View
                      className="items-center justify-center px-4 py-2 border rounded-xl min-w-[76px]"
                      style={{
                        borderColor:
                          lyricOffsetMs !== 0
                            ? `${accentColor}88`
                            : colors.border,
                        backgroundColor:
                          lyricOffsetMs !== 0
                            ? `${accentColor}1E`
                            : colors.card,
                      }}
                    >
                      <Text
                        className="text-sm font-outfit-bold"
                        style={{
                          color:
                            lyricOffsetMs !== 0 ? accentColor : colors.text,
                        }}
                      >
                        {formattedOffset}
                      </Text>
                    </View>

                    <TouchableOpacity
                      onPress={() =>
                        onChangeLyricOffsetMs(
                          Math.min(
                            MAX_LYRIC_OFFSET_MS,
                            lyricOffsetMs + LYRIC_OFFSET_STEP_MS,
                          ),
                        )
                      }
                      disabled={!canIncreaseOffset || state === "submitting"}
                      activeOpacity={0.8}
                      className="items-center justify-center flex-1 py-2.5 border rounded-xl border-mine-border bg-mine-input"
                      style={{ opacity: canIncreaseOffset ? 1 : 0.4 }}
                    >
                      <Text className="text-sm font-outfit-semibold text-mine-white">
                        +0.5s
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : null}

              <Text className="mb-2 text-xs tracking-widest font-outfit-bold text-mine-muted">
                WHAT'S WRONG? (OPTIONAL)
              </Text>
              <TextInput
                className="min-h-[100px] rounded-xl border border-mine-border bg-mine-input p-4 text-base font-sans text-mine-white"
                multiline
                textAlignVertical="top"
                maxLength={MAX_SYNC_NOTE_CHARS}
                value={note}
                onChangeText={setNote}
                placeholder="e.g. chorus lines missing, romanised text mixed in with the translation..."
                placeholderTextColor="#71717A"
                editable={state !== "submitting"}
              />

              {state === "error" ? (
                <Text className="mt-3 text-sm font-sans text-red-400">
                  {errorMessage}
                </Text>
              ) : null}

              <View className="gap-3 mt-5">
                <TouchableOpacity
                  onPress={handleSubmit}
                  disabled={state === "submitting"}
                  className="w-full flex-row items-center justify-center rounded-pill py-3.5"
                  style={{
                    backgroundColor: accentColor,
                    opacity: state === "submitting" ? 0.7 : 1,
                  }}
                >
                  {state === "submitting" ? (
                    <ActivityIndicator size="small" color="#121212" />
                  ) : (
                    <Text className="text-base font-outfit-bold text-mine-bg">
                      {state === "error" ? "Try Again" : "Submit Report"}
                    </Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={onClose}
                  disabled={state === "submitting"}
                  className="items-center justify-center w-full py-3 border rounded-pill border-mine-border"
                >
                  <Text className="text-sm font-outfit-semibold text-mine-white">
                    Cancel
                  </Text>
                </TouchableOpacity>
              </View>
            </>
          )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
