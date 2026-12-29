import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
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
import {
  formatSuggestionDuration,
  searchLrclibTracks,
  type TrackSuggestion,
} from "../../services/trackSearchService";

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
  const [suggestions, setSuggestions] = useState<TrackSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const artistInputRef = useRef<TextInput>(null);
  const suppressQueryRef = useRef<string | null>(null);

  useEffect(() => {
    if (initialTitle) setTitle(initialTitle);
  }, [initialTitle]);

  useEffect(() => {
    if (initialArtist) setArtist(initialArtist);
  }, [initialArtist]);

  const trimmedTitle = title.trim();
  const trimmedArtist = artist.trim();
  const canSubmit = trimmedTitle.length > 0 && trimmedArtist.length > 0;
  const searchQuery = [trimmedTitle, trimmedArtist]
    .filter(Boolean)
    .join(" ")
    .trim();

  useEffect(() => {
    if (
      !suggestionsOpen ||
      searchQuery.length < 2 ||
      suppressQueryRef.current === searchQuery
    ) {
      setSuggestions([]);
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setIsSearching(true);
      void searchLrclibTracks(searchQuery, controller.signal).then(
        (results) => {
          if (controller.signal.aborted) return;
          setSuggestions(results);
          setIsSearching(false);
        },
      );
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, suggestionsOpen]);

  const handleChangeTitle = (next: string) => {
    suppressQueryRef.current = null;
    setTitle(next);
    setSuggestionsOpen(true);
  };

  const handleChangeArtist = (next: string) => {
    suppressQueryRef.current = null;
    setArtist(next);
    setSuggestionsOpen(true);
  };

  const handleSubmit = () => {
    if (!canSubmit) return;
    suppressQueryRef.current = searchQuery;
    setSuggestionsOpen(false);
    setSuggestions([]);
    setIsSearching(false);
    onSubmit(trimmedTitle, trimmedArtist);
  };

  const handlePickSuggestion = (item: TrackSuggestion) => {
    suppressQueryRef.current = `${item.title} ${item.artist}`.trim();
    setTitle(item.title);
    setArtist(item.artist);
    setSuggestionsOpen(false);
    setSuggestions([]);
    setIsSearching(false);
    onSubmit(item.title, item.artist);
  };

  const handlePickRecent = (entry: ManualLookupEntry) => {
    suppressQueryRef.current = `${entry.title} ${entry.artist}`.trim();
    setTitle(entry.title);
    setArtist(entry.artist);
    setSuggestionsOpen(false);
    setSuggestions([]);
    setIsSearching(false);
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
              Type a song title or artist to pick from live suggestions — or
              enter both manually to study lyrics, Deep Dives, and Quizzes.
            </Text>
          </View>

          <View className="gap-3">
            <View>
              <Text className="mb-1.5 ml-1 text-[11px] uppercase tracking-wider font-outfit-semibold text-mine-muted">
                Song Title
              </Text>
              <TextInput
                value={title}
                onChangeText={handleChangeTitle}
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
                onChangeText={handleChangeArtist}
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

            {suggestionsOpen &&
            searchQuery.length >= 2 &&
            (isSearching || suggestions.length > 0) ? (
              <View className="mt-1 overflow-hidden border rounded-2xl border-mine-border bg-mine-bg">
                <View className="flex-row items-center justify-between px-3.5 py-2 border-b border-mine-border/70">
                  <View className="flex-row items-center gap-2">
                    <Text className="text-[11px] uppercase tracking-wider font-outfit-semibold text-mine-muted">
                      Suggestions
                    </Text>
                    {isSearching ? (
                      <ActivityIndicator size="small" color={accentColor} />
                    ) : null}
                  </View>
                  <TouchableOpacity
                    onPress={() => setSuggestionsOpen(false)}
                    hitSlop={{ top: 8, bottom: 8, left: 10, right: 6 }}
                    accessibilityRole="button"
                    accessibilityLabel="Hide suggestions"
                  >
                    <Text className="text-[11px] font-outfit-semibold text-mine-muted">
                      Hide
                    </Text>
                  </TouchableOpacity>
                </View>

                {suggestions.map((item, idx) => {
                  const durationLabel = formatSuggestionDuration(
                    item.durationSec,
                  );
                  return (
                    <TouchableOpacity
                      key={`${item.title}::${item.artist}::${idx}`}
                      onPress={() => handlePickSuggestion(item)}
                      activeOpacity={0.75}
                      className={`flex-row items-center justify-between px-3.5 py-2.5 ${idx > 0 ? "border-t border-mine-border/50" : ""}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Select ${item.title} by ${item.artist}`}
                    >
                      <View className="flex-1 min-w-0 pr-2">
                        <Text
                          numberOfLines={1}
                          className="text-xs font-outfit-semibold text-mine-white"
                        >
                          {item.title}
                        </Text>
                        <Text
                          numberOfLines={1}
                          className="mt-0.5 text-[11px] font-sans text-mine-muted"
                        >
                          {item.artist}
                          {durationLabel ? ` · ${durationLabel}` : ""}
                        </Text>
                      </View>

                      <View className="flex-row items-center flex-shrink-0 gap-1.5">
                        {item.hasSynced ? (
                          <View
                            className="px-1.5 py-0.5 rounded"
                            style={{ backgroundColor: `${accentColor}1E` }}
                          >
                            <Text
                              className="text-[9px] font-outfit-bold"
                              style={{
                                color: accentColor,
                                includeFontPadding: false,
                              }}
                            >
                              SYNCED
                            </Text>
                          </View>
                        ) : null}
                        <MaterialCommunityIcons
                          name="chevron-right"
                          size={16}
                          color="#71717A"
                        />
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}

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
