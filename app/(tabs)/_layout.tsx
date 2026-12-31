import { Tabs } from "expo-router";
import { AppIcon } from "../../components/ui/AppIcon";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../hooks/useTheme";
import { useLearning } from "../../hooks/useLearning";

export default function TabLayout() {
  const { accentColor, colors } = useTheme();
  const { dueCount } = useLearning();
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, 10);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: colors.bg,
          borderTopColor: accentColor,
          borderTopWidth: 1,
          height: 62 + bottomInset,
          paddingBottom: bottomInset,
          paddingTop: 8,
        },
        tabBarActiveTintColor: accentColor,
        tabBarInactiveTintColor: colors.dim,
        tabBarLabelStyle: {
          fontSize: 11,
          fontFamily: "Outfit_600SemiBold",
          marginTop: 2,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Now Playing",
          tabBarIcon: ({ focused, color, size }) => (
            <AppIcon
              name="music-circle"
              size={size + 2}
              color={color}
              weight={focused ? "duotone" : "regular"}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="learn"
        options={{
          title: "Learn",
          tabBarBadge:
            dueCount > 0 ? (dueCount > 99 ? "99+" : dueCount) : undefined,
          tabBarBadgeStyle: {
            backgroundColor: accentColor,
            color: colors.onAccent,
            fontSize: 10,
            fontFamily: "Outfit_700Bold",
          },
          tabBarIcon: ({ focused, color, size }) => (
            <AppIcon
              name="book-open-variant"
              size={size}
              color={color}
              weight={focused ? "duotone" : "regular"}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="feedback"
        options={{
          title: "Feedback",
          tabBarIcon: ({ focused, color, size }) => (
            <AppIcon
              name="message-text-outline"
              size={size}
              color={color}
              weight={focused ? "duotone" : "regular"}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: "Settings",
          tabBarIcon: ({ focused, color, size }) => (
            <AppIcon
              name="cog-outline"
              size={size}
              color={color}
              weight={focused ? "duotone" : "regular"}
            />
          ),
        }}
      />
    </Tabs>
  );
}
