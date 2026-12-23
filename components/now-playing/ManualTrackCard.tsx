import React, { useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useTheme } from "../../hooks/useTheme";

export type ManualLookupEntry = {
  title: string;
  artist: string;
};

type ManualTrackCardProps = {
  initialTitle?: string;
  initialArtist?: string;
  recentLookups: readonly ManualLookupEntry[];
  onSubmit: (title: string, artist: string) => void;
  isCompact?: boolean;
};

export function ManualTrackCard({
  initialTitle = "",
  initialArtist = "",
  recentLookups,
  onSubmit,
  isCompact = false,
}: ManualTrackCardProps) {
  const { accentColor } = useTheme();
  const [title, setTitle] = useState(initialTitle);
  const [artist, setArtist] = useState(initialArtist);
  const artistInputRef = useRef<TextInput>(null);

  useEffect(() => {
    if (initialTitle) setTitle(initialTitle);
  }, [initialTitle]);

  useEffect(() => {
    if (initialArtist) setArtist(initialArtist);
  }, [initialArtist]);

  const trimmedTitle = title.trim();
  const trimmedArtist = artist.trim();
  const canSubmit = trimmedTitle.length > 0 && trimmedArtist.length > 0;

  const handleSubmit = () => {
    if (!canSubmit) return;
    onSubmit(trimmedTitle, trimmedArtist);
  };

  const handlePickRecent = (entry: ManualLookupEntry) => {
    setTitle(entry.title);
    setArtist(entry.artist);
    onSubmit(entry.title, entry.artist);
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          paddingHorizontal: 16,
          paddingVertical: isCompact ? 10 : 16,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View
          className="w-full border bg-mine-surface border-mine-border/80"
          style={{
            borderRadius: 26,
            paddingHorizontal: isCompact ? 18 : 22,
            paddingVertical: isCompact ? 20 : 26,
          }}
        >
          <View className="items-center mb-5">
            <View
              className="items-center justify-center mb-3 rounded-full"
              style={{
                width: isCompact ? 50 : 56,
                height: isCompact ? 50 : 56,
                backgroundColor: `${accentColor}20`,
              }}
            >
              <MaterialCommunityIcons
                name="music-note-plus"
                size={isCompact ? 24 : 28}
                color={accentColor}
              />
            </View>
            <Text
              className="text-center font-outfit-bold text-mine-white"
              style={{ fontSize: isCompact ? 19 : 22 }}
            >
              Look up any song
            </Text>
            <Text className="mt-1.5 text-xs leading-5 text-center font-sans text-mine-muted">
              Enter a song title and artist to translate lyrics, open Deep
              Dives, and unlock Song Lessons & Quizzes.
            </Text>
          </View>

          <View className="gap-3">
            <View>
              <Text className="mb-1.5 ml-1 text-[11px] uppercase tracking-wider font-outfit-semibold text-mine-muted">
                Song Title
              </Text>
              <TextInput
                value={title}
                onChangeText={setTitle}
                placeholder="e.g. Anytime Anywhere"
                placeholderTextColor="#71717A"
                returnKeyType="next"
                onSubmitEditing={() => artistInputRef.current?.focus()}
                maxLength={140}
                autoCorrect={false}
                className="px-4 py-3 text-sm border rounded-2xl border-mine-border bg-mine-input text-mine-white font-sans"
                accessibilityLabel="Song title"
              />
            </View>

            <View>
              <Text className="mb-1.5 ml-1 text-[11px] uppercase tracking-wider font-outfit-semibold text-mine-muted">
                Artist
              </Text>
              <TextInput
                ref={artistInputRef}
                value={artist}
                onChangeText={setArtist}
                placeholder="e.g. milet"
                placeholderTextColor="#71717A"
                returnKeyType="search"
                onSubmitEditing={handleSubmit}
                maxLength={140}
                autoCorrect={false}
                className="px-4 py-3 text-sm border rounded-2xl border-mine-border bg-mine-input text-mine-white font-sans"
                accessibilityLabel="Artist name"
              />
            </View>

            <TouchableOpacity
              onPress={handleSubmit}
              disabled={!canSubmit}
              activeOpacity={0.85}
              className="flex-row items-center justify-center w-full py-3.5 mt-2 rounded-pill"
              style={{
                backgroundColor: accentColor,
                opacity: canSubmit ? 1 : 0.45,
              }}
              accessibilityRole="button"
              accessibilityLabel="View lyrics and study"
            >
              <MaterialCommunityIcons
                name="magnify"
                size={19}
                color="#121212"
              />
              <Text
                numberOfLines={1}
                className="ml-2 text-sm font-outfit-bold text-mine-bg"
                style={{ includeFontPadding: false }}
              >
                View Lyrics & Study
              </Text>
            </TouchableOpacity>
          </View>

          {recentLookups.length > 0 ? (
            <View className="pt-4 mt-5 border-t border-mine-border/80">
              <Text className="mb-2.5 text-[11px] uppercase tracking-wider font-outfit-semibold text-mine-muted">
                Recent lookups
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {recentLookups.map((entry) => (
                  <TouchableOpacity
                    key={`${entry.title}::${entry.artist}`}
                    onPress={() => handlePickRecent(entry)}
                    activeOpacity={0.78}
                    className="flex-row items-center max-w-full px-3 py-1.5 border rounded-full border-mine-border bg-mine-card"
                  >
                    <MaterialCommunityIcons
                      name="history"
                      size={13}
                      color={accentColor}
                    />
                    <Text
                      numberOfLines={1}
                      className="ml-1.5 text-xs font-outfit-medium text-mine-white"
                      style={{ flexShrink: 1 }}
                    >
                      {entry.title}
                      <Text className="text-mine-muted"> · {entry.artist}</Text>
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
