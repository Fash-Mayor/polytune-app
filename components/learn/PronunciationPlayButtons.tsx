import React, { useCallback } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useTheme } from "../../hooks/useTheme";
import {
  SpeechService,
  useActiveSpeechId,
} from "../../services/speechService";

type PronunciationPlayButtonsProps = {
  id: string;
  text: string;
  sourceLanguage?: string | null;
  contextText?: string | null;
  pauseMusic?: boolean;
  size?: "sm" | "md";
};

export function PronunciationPlayButtons({
  id,
  text,
  sourceLanguage,
  contextText,
  pauseMusic = true,
  size = "sm",
}: PronunciationPlayButtonsProps) {
  const { accentColor } = useTheme();
  const activeSpeechId = useActiveSpeechId();

  const normalId = `${id}::normal`;
  const slowId = `${id}::slow`;
  const isNormalActive = activeSpeechId === normalId;
  const isSlowActive = activeSpeechId === slowId;

  const handleSpeak = useCallback(
    (slow: boolean) => {
      void SpeechService.speak({
        id: slow ? slowId : normalId,
        text,
        slow,
        sourceLanguage,
        contextText,
        pauseMusic,
      });
    },
    [slowId, normalId, text, sourceLanguage, contextText, pauseMusic],
  );

  if (!text.trim()) return null;

  const isMd = size === "md";

  return (
    <View className="flex-row items-center gap-1.5">
      <TouchableOpacity
        onPress={() => handleSpeak(false)}
        activeOpacity={0.78}
        className={`flex-row items-center border rounded-pill ${
          isMd ? "px-3 py-1.5" : "px-2.5 py-1"
        }`}
        style={
          isNormalActive
            ? { borderColor: accentColor, backgroundColor: `${accentColor}26` }
            : { borderColor: "#3F3F46", backgroundColor: "#1E1E1E" }
        }
        accessibilityLabel={
          isNormalActive ? "Stop pronunciation" : `Listen to ${text}`
        }
      >
        <MaterialCommunityIcons
          name={isNormalActive ? "stop" : "volume-high"}
          size={isMd ? 15 : 13}
          color={isNormalActive ? accentColor : "#FFFFFF"}
        />
        {isMd ? (
          <Text
            className="ml-1 text-xs font-outfit-semibold"
            style={{ color: isNormalActive ? accentColor : "#FFFFFF" }}
          >
            {isNormalActive ? "Stop" : "Listen"}
          </Text>
        ) : null}
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => handleSpeak(true)}
        activeOpacity={0.78}
        className={`flex-row items-center border rounded-pill ${
          isMd ? "px-2.5 py-1.5" : "px-2 py-1"
        }`}
        style={
          isSlowActive
            ? { borderColor: accentColor, backgroundColor: `${accentColor}26` }
            : { borderColor: "#3F3F46", backgroundColor: "#1E1E1E" }
        }
        accessibilityLabel={
          isSlowActive
            ? "Stop slow pronunciation"
            : `Listen slowly (0.7x) to ${text}`
        }
      >
        <MaterialCommunityIcons
          name={isSlowActive ? "stop" : "speedometer-slow"}
          size={isMd ? 14 : 12}
          color={isSlowActive ? accentColor : "#A1A1AA"}
        />
        <Text
          className={`ml-1 font-outfit-bold ${isMd ? "text-xs" : "text-[11px]"}`}
          style={{ color: isSlowActive ? accentColor : "#A1A1AA" }}
        >
          0.7x
        </Text>
      </TouchableOpacity>
    </View>
  );
}
