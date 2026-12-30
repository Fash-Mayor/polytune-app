import { useEffect, useRef } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { useTheme } from "../hooks/useTheme";
import type {
  AppAlertButton,
  AppAlertRequest,
} from "../utils/appAlert";

type AppAlertModalProps = {
  request: AppAlertRequest | null;
  onPressButton: (button?: AppAlertButton) => void;
  onBackdropDismiss: () => void;
};

export function AppAlertModal({
  request,
  onPressButton,
  onBackdropDismiss,
}: AppAlertModalProps) {
  const insets = useSafeAreaInsets();
  const { accentColor, colors } = useTheme();
  const lastHapticIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!request || lastHapticIdRef.current === request.id) return;
    lastHapticIdRef.current = request.id;

    if (request.tone === "error") {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error,
      ).catch(() => {});
    } else if (request.tone === "warning") {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Warning,
      ).catch(() => {});
    } else if (request.tone === "success" || request.tone === "encore") {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});
    } else {
      void Haptics.selectionAsync().catch(() => {});
    }
  }, [request]);

  const tone = request?.tone ?? "default";
  const stripColor =
    tone === "error"
      ? "#EF4444"
      : tone === "warning"
        ? "#F59E0B"
        : accentColor;
  const borderColor =
    tone === "error"
      ? "#EF44444D"
      : tone === "warning"
        ? "#F59E0B4D"
        : `${accentColor}48`;
  const badgeBgColor =
    tone === "error"
      ? "#EF444422"
      : tone === "warning"
        ? "#F59E0B22"
        : `${accentColor}22`;
  const badgeBorderColor =
    tone === "error"
      ? "#EF444455"
      : tone === "warning"
        ? "#F59E0B55"
        : `${accentColor}55`;
  const iconColor =
    tone === "error"
      ? "#F87171"
      : tone === "warning"
        ? "#FBBF24"
        : accentColor;

  const buttons = request?.buttons ?? [];
  const isTwoButtonRow = buttons.length === 2;
  const hasCancelButton = buttons.some((b) => b.style === "cancel");

  const resolveButtonVariant = (
    btn: AppAlertButton,
    index: number,
  ): "primary" | "secondary" | "destructive" => {
    if (btn.style === "destructive") return "destructive";
    if (btn.style === "cancel") return "secondary";
    if (isTwoButtonRow && !hasCancelButton && index === 0) return "secondary";
    return "primary";
  };

  const renderButton = (btn: AppAlertButton, index: number, flexOne: boolean) => {
    const variant = resolveButtonVariant(btn, index);
    const isPrimary = variant === "primary";
    const isDestructive = variant === "destructive";
    const isSecondary = variant === "secondary";

    return (
      <TouchableOpacity
        key={`${btn.text}-${index}`}
        activeOpacity={0.84}
        onPress={() => onPressButton(btn)}
        className={`${flexOne ? "flex-1 px-3" : "w-full px-4"} py-3.5 rounded-2xl items-center justify-center ${
          isSecondary ? "border border-mine-border bg-mine-input" : ""
        }`}
        style={
          isPrimary
            ? { backgroundColor: accentColor }
            : isDestructive
              ? { backgroundColor: "#EF4444" }
              : undefined
        }
      >
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={isPrimary ? { color: colors.onAccent } : undefined}
          className={`text-sm text-center ${
            isPrimary
              ? "font-outfit-bold"
              : isDestructive
                ? "font-outfit-bold text-white"
                : "font-outfit-semibold text-mine-white"
          }`}
        >
          {btn.text}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <Modal
      visible={Boolean(request)}
      transparent
      animationType="fade"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      onRequestClose={() => {
        if (request?.cancelable !== false) {
          onBackdropDismiss();
        }
      }}
    >
      <View
        className="justify-center flex-1 px-5 bg-black/80"
        style={{
          paddingTop: Math.max(insets.top + 16, 24),
          paddingBottom: Math.max(insets.bottom + 16, 24),
        }}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            if (request?.cancelable !== false) {
              onBackdropDismiss();
            }
          }}
        />

        {request ? (
          <View
            className="w-full max-w-[360px] mx-auto overflow-hidden border rounded-3xl bg-mine-card"
            style={{ borderColor }}
          >
            <View style={{ height: 3, backgroundColor: stripColor }} />

            <View className="px-5 pt-6 pb-5">
              <View
                className="items-center self-center justify-center w-12 h-12 border rounded-full"
                style={{
                  backgroundColor: badgeBgColor,
                  borderColor: badgeBorderColor,
                }}
              >
                <MaterialCommunityIcons
                  name={request.icon}
                  size={24}
                  color={iconColor}
                />
              </View>

              <Text className="mt-3.5 text-lg text-center font-outfit-bold text-mine-white">
                {request.title}
              </Text>

              {request.message ? (
                <ScrollView
                  style={{ maxHeight: 220 }}
                  showsVerticalScrollIndicator={false}
                  bounces={false}
                >
                  <Text className="mt-2 text-sm leading-5 text-center font-sans text-mine-muted">
                    {request.message}
                  </Text>
                </ScrollView>
              ) : null}

              <View className="mt-6">
                {isTwoButtonRow ? (
                  <View className="flex-row gap-2.5">
                    {buttons.map((btn, idx) => renderButton(btn, idx, true))}
                  </View>
                ) : (
                  <View className="gap-2.5">
                    {buttons.map((btn, idx) => renderButton(btn, idx, false))}
                  </View>
                )}
              </View>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}
