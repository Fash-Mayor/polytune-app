import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { GoogleSigninButton } from "@react-native-google-signin/google-signin";
import { useIsFocused } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as WebBrowser from "expo-web-browser";
import Constants from "expo-constants";
import { SettingsSection } from "../../../components/settings/SettingsSection";
import { SettingsSubHeader } from "../../../components/settings/SettingsSubHeader";
import { useTheme } from "../../../hooks/useTheme";
import { useAuth } from "../../../hooks/useAuth";
import { usePurchases } from "../../../hooks/usePurchases";
import { PRIVACY_POLICY_URL, TERMS_URL } from "../../../constants/legal";
import { AccountLifecycleService } from "../../../services/accountLifecycleService";
import { clearAllLocalCaches } from "../../../services/localCache";
import { clearDeepDiveSessionCache } from "../../../services/deepDiveService";
import { clearSongLessonMemoryCache } from "../../../services/songLessonService";
import {
  formatEndedDate,
  formatTrialRemaining,
} from "../../../utils/entitlement";

export default function AccountSettingsScreen() {
  const insets = useSafeAreaInsets();
  const { accentColor } = useTheme();
  const { user, isSigningIn, signInWithGoogle, signOut } = useAuth();
  const isFocused = useIsFocused();
  const {
    isPro,
    isPaidPro,
    isTrialActive,
    trialEndsAt,
    lastExpiredEvent,
    isLoading: purchasesLoading,
    trialLoading,
    entitlementVerified,
    refreshEntitlements,
    presentPaywall,
    restorePurchases,
  } = usePurchases();
  const [isPaywallBusy, setIsPaywallBusy] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [isRefreshingStatus, setIsRefreshingStatus] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const trialCountdown = isTrialActive
    ? formatTrialRemaining(trialEndsAt)
    : null;
  const expiredEndedDate = lastExpiredEvent
    ? formatEndedDate(lastExpiredEvent.endedAt)
    : null;

  useEffect(() => {
    if (isFocused && user) {
      void refreshEntitlements();
    }
  }, [isFocused, user, refreshEntitlements]);

  const handleRetrySync = async () => {
    if (isRefreshingStatus) return;
    setIsRefreshingStatus(true);
    try {
      await refreshEntitlements();
    } finally {
      setIsRefreshingStatus(false);
    }
  };

  const handleGoogleSignIn = async () => {
    try {
      await signInWithGoogle();
    } catch (e: any) {
      Alert.alert(
        "Sign-in failed",
        e?.message ?? "Something went wrong. Please try again.",
      );
    }
  };

  const handleUpgrade = async () => {
    setIsPaywallBusy(true);
    try {
      const becamePro = await presentPaywall({ feature: "general" });
      if (becamePro) {
        Alert.alert("Welcome to the Encore.", "Unlimited translations and all Encore perks are unlocked.");
      }
    } catch (e: any) {
      Alert.alert(
        "Upgrade failed",
        e?.message ?? "Something went wrong. Please try again.",
      );
    } finally {
      setIsPaywallBusy(false);
    }
  };

  const handleRestore = async () => {
    setIsRestoring(true);
    try {
      const restored = await restorePurchases();
      Alert.alert(
        restored ? "Restored" : "Nothing to restore",
        restored
          ? "Your PolyTune Encore membership is active again."
          : "No previous purchase was found for this account.",
      );
    } catch (e: any) {
      Alert.alert(
        "Restore failed",
        e?.message ?? "Something went wrong. Please try again.",
      );
    } finally {
      setIsRestoring(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (isDeleting || deleteConfirmText.trim().toUpperCase() !== "DELETE") {
      return;
    }

    setIsDeleting(true);
    try {
      const deletedUserId = user?.id ?? "";
      await AccountLifecycleService.deleteUserAccount();

      await clearAllLocalCaches();
      clearDeepDiveSessionCache();
      clearSongLessonMemoryCache();

      try {
        const allKeys = await AsyncStorage.getAllKeys();
        const removeKeys = allKeys.filter(
          (k) =>
            k.startsWith("@offline_lyrics_") ||
            (deletedUserId && k.includes(deletedUserId)) ||
            k === "@polytheme:theme",
        );
        if (removeKeys.length > 0) {
          await AsyncStorage.multiRemove(removeKeys);
        }
      } catch {
        // Non-fatal local storage cleanup warning
      }

      setShowDeleteModal(false);
      setDeleteConfirmText("");
      await signOut().catch(() => {});
      Alert.alert(
        "Account Deleted",
        "Your PolyTune account and learning history have been permanently deleted.",
      );
    } catch (e: any) {
      Alert.alert(
        "Could Not Delete Account",
        e?.message ?? "Please try again in a moment.",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <ScrollView
      className="flex-1 bg-mine-bg"
      contentContainerStyle={{
        paddingTop: insets.top + 12,
        paddingBottom: insets.bottom + 24,
        paddingHorizontal: 20,
      }}
      showsVerticalScrollIndicator={false}
    >
      <SettingsSubHeader
        title="Account & Subscription"
        description="Manage your account, PolyTune Encore, and legal information."
      />

      <SettingsSection
        icon="account-circle-outline"
        title="Account"
        description={
          user
            ? "Signed in with Google."
            : "Sign in to save your preferences and unlock more later."
        }
        accentColor={accentColor}
      >
        {user ? (
          <>
            <View className="flex-row items-center px-4 py-3 border rounded-xl border-mine-border bg-mine-input">
              {user.user_metadata?.avatar_url ? (
                <Image
                  source={{ uri: user.user_metadata.avatar_url }}
                  className="w-10 h-10 mr-3 rounded-full"
                />
              ) : (
                <View
                  className="items-center justify-center w-10 h-10 mr-3 rounded-full"
                  style={{ backgroundColor: `${accentColor}33` }}
                >
                  <MaterialCommunityIcons
                    name="account"
                    size={20}
                    color={accentColor}
                  />
                </View>
              )}
              <View className="flex-1">
                <Text
                  className="text-sm font-outfit-semibold text-mine-white"
                  numberOfLines={1}
                >
                  {user.user_metadata?.full_name ??
                    user.user_metadata?.name ??
                    "Signed in"}
                </Text>
                <Text
                  className="mt-0.5 text-xs font-sans text-mine-muted"
                  numberOfLines={1}
                >
                  {user.email}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={() => void signOut()}
              className="px-4 py-3 mt-3 border rounded-pill border-mine-border"
            >
              <Text className="text-sm text-center font-outfit-semibold text-mine-white">
                Sign Out
              </Text>
            </TouchableOpacity>
          </>
        ) : (
          <GoogleSigninButton
            size={GoogleSigninButton.Size.Wide}
            color={GoogleSigninButton.Color.Dark}
            disabled={isSigningIn}
            onPress={() => void handleGoogleSignIn()}
            style={{ width: "100%", height: 48 }}
          />
        )}
      </SettingsSection>

      <SettingsSection
        icon={isPaidPro ? "crown" : isTrialActive ? "timer-sand" : "star-outline"}
        title="Subscription"
        description={
          isPaidPro
            ? "Encore Member — unlimited translations, Deep Dives, Lessons & Pronunciation."
            : isTrialActive
              ? "Your 3-day PolyTune Encore trial is active. Subscribe before it ends to keep all perks."
              : "Free plan: Unlimited cached tracks, 3 new songs/day, 2 Deep Dives/day, 2 Song Lessons/week."
        }
        accentColor={accentColor}
      >
        {!entitlementVerified &&
        !isPro &&
        (purchasesLoading || trialLoading) ? (
          <View className="flex-row items-center justify-center py-4">
            <ActivityIndicator color={accentColor} />
            <Text className="ml-2.5 text-xs font-sans text-mine-muted">
              Checking subscription status...
            </Text>
          </View>
        ) : isPaidPro ? (
          <View className="flex-row items-center px-4 py-3 border rounded-xl border-mine-border bg-mine-input">
            <MaterialCommunityIcons name="crown" size={20} color={accentColor} />
            <Text className="ml-2 text-sm font-outfit-semibold text-mine-white">
              PolyTune Encore — Active
            </Text>
          </View>
        ) : (
          <>
            {!entitlementVerified && !isPro ? (
              <View className="flex-row items-center justify-between px-4 py-3 mb-3 border rounded-xl border-amber-500/40 bg-amber-500/10">
                <Text className="flex-1 pr-2 text-xs font-sans text-amber-200">
                  Couldn't verify plan status while offline.
                </Text>
                <TouchableOpacity
                  onPress={() => void handleRetrySync()}
                  disabled={isRefreshingStatus}
                  className="px-3 py-1.5 rounded-pill border border-amber-400/50"
                >
                  <Text className="text-xs font-outfit-bold text-amber-200">
                    {isRefreshingStatus ? "Syncing..." : "Retry"}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {isTrialActive ? (
              <View
                className="flex-row items-center justify-between px-4 py-3 mb-3 border rounded-xl"
                style={{
                  borderColor: `${accentColor}55`,
                  backgroundColor: `${accentColor}16`,
                }}
              >
                <View className="flex-row items-center flex-1 pr-2">
                  <MaterialCommunityIcons
                    name="crown-outline"
                    size={20}
                    color={accentColor}
                  />
                  <View className="ml-2.5 flex-1">
                    <Text className="text-sm font-outfit-semibold text-mine-white">
                      Encore Trial Active
                    </Text>
                    <Text className="text-xs font-sans text-mine-muted">
                      {trialCountdown ?? "Less than 1 minute left"} • 5 pronunciation checks/day
                    </Text>
                  </View>
                </View>
              </View>
            ) : lastExpiredEvent ? (
              <View
                className={`flex-row items-start px-4 py-3 mb-3 border rounded-xl ${
                  lastExpiredEvent.hasBillingIssue
                    ? "border-amber-500/40 bg-amber-500/10"
                    : "border-mine-border bg-mine-input"
                }`}
              >
                <MaterialCommunityIcons
                  name={
                    lastExpiredEvent.hasBillingIssue
                      ? "alert-circle-outline"
                      : lastExpiredEvent.reason === "trial_ended"
                        ? "timer-sand-empty"
                        : "crown-outline"
                  }
                  size={20}
                  color={lastExpiredEvent.hasBillingIssue ? "#FBBF24" : "#A1A1AA"}
                  style={{ marginTop: 1 }}
                />
                <View className="flex-1 ml-2.5">
                  <Text
                    className={`text-sm font-outfit-semibold ${
                      lastExpiredEvent.hasBillingIssue
                        ? "text-amber-200"
                        : "text-mine-white"
                    }`}
                  >
                    {lastExpiredEvent.hasBillingIssue
                      ? "Google Play Billing Issue"
                      : lastExpiredEvent.reason === "trial_ended"
                        ? "3-Day Encore Trial Ended"
                        : "PolyTune Encore — Expired"}
                  </Text>
                  <Text className="mt-0.5 text-xs font-sans text-mine-muted">
                    {expiredEndedDate ? `Ended ${expiredEndedDate} • ` : ""}
                    {lastExpiredEvent.reason === "trial_ended"
                      ? "Your saved progress is safe. Unlock Encore anytime for unlimited access."
                      : lastExpiredEvent.hasBillingIssue
                        ? "Update your Google Play payment method or renew below to restore Encore."
                        : "Renew anytime to restore all Encore perks."}
                  </Text>
                </View>
              </View>
            ) : null}

            <TouchableOpacity
              onPress={() => void handleUpgrade()}
              disabled={isPaywallBusy}
              className="px-4 py-3 rounded-pill"
              style={{
                backgroundColor: accentColor,
                opacity: isPaywallBusy ? 0.6 : 1,
              }}
            >
              <Text className="text-sm text-center font-outfit-semibold text-mine-bg">
                {isPaywallBusy
                  ? "Loading..."
                  : lastExpiredEvent?.reason === "subscription_expired" &&
                      !isTrialActive
                    ? "Renew Encore"
                    : "Unlock Encore"}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => void handleRestore()}
              disabled={isRestoring}
              className="px-4 py-3 mt-3 border rounded-pill border-mine-border"
            >
              <Text className="text-sm text-center font-outfit-semibold text-mine-white">
                {isRestoring ? "Restoring..." : "Restore Purchases"}
              </Text>
            </TouchableOpacity>
          </>
        )}
      </SettingsSection>

      <SettingsSection
        icon="file-document-outline"
        title="Legal"
        description="Privacy Policy and Terms & Conditions."
        accentColor={accentColor}
      >
        <TouchableOpacity
          onPress={() => void WebBrowser.openBrowserAsync(PRIVACY_POLICY_URL)}
          className="flex-row items-center justify-between px-4 py-3 border rounded-xl border-mine-border bg-mine-input"
        >
          <Text className="text-sm font-outfit-semibold text-mine-white">
            Privacy Policy
          </Text>
          <MaterialCommunityIcons
            name="open-in-new"
            size={16}
            color="#A1A1AA"
          />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => void WebBrowser.openBrowserAsync(TERMS_URL)}
          className="flex-row items-center justify-between px-4 py-3 mt-3 border rounded-xl border-mine-border bg-mine-input"
        >
          <Text className="text-sm font-outfit-semibold text-mine-white">
            Terms &amp; Conditions
          </Text>
          <MaterialCommunityIcons
            name="open-in-new"
            size={16}
            color="#A1A1AA"
          />
        </TouchableOpacity>
      </SettingsSection>

      {user ? (
        <SettingsSection
          icon="alert-circle-outline"
          title="Danger Zone"
          description="Permanently delete your PolyTune account, flashcards, and learning history."
          accentColor="#EF4444"
        >
          <TouchableOpacity
            onPress={() => {
              setDeleteConfirmText("");
              setShowDeleteModal(true);
            }}
            className="px-4 py-3 border rounded-pill border-red-500/50 bg-red-500/10"
          >
            <Text className="text-sm text-center text-red-400 font-outfit-semibold">
              Delete Account
            </Text>
          </TouchableOpacity>
        </SettingsSection>
      ) : null}

      <Text className="mt-2 mb-2 text-xs text-center font-sans text-mine-dim">
        PolyTune {Constants.expoConfig?.version ?? ""}
      </Text>

      <Modal
        visible={showDeleteModal}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {
          if (!isDeleting) setShowDeleteModal(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          className="justify-center flex-1 px-5 bg-black/80"
        >
          <View className="p-5 border rounded-3xl border-red-500/40 bg-mine-card">
            <View className="flex-row items-center">
              <MaterialCommunityIcons
                name="alert-octagon-outline"
                size={24}
                color="#F87171"
              />
              <Text className="ml-2.5 text-lg font-outfit-bold text-mine-white">
                Delete Account?
              </Text>
            </View>

            <Text className="mt-3 text-xs leading-5 font-sans text-mine-muted">
              This permanently removes your PolyTune profile, flashcards, song
              lessons, and mastery progress. This cannot be undone.
            </Text>
            <Text className="mt-2 text-xs leading-5 font-outfit-semibold text-amber-300">
              Note: Deleting your PolyTune account does not cancel an active
              Google Play subscription. Cancel in Google Play Subscriptions first
              if you are subscribed.
            </Text>

            <Text className="mt-4 text-xs font-outfit-semibold text-mine-white">
              Type DELETE to confirm:
            </Text>
            <TextInput
              value={deleteConfirmText}
              onChangeText={setDeleteConfirmText}
              placeholder="DELETE"
              placeholderTextColor="#71717A"
              autoCapitalize="characters"
              autoCorrect={false}
              editable={!isDeleting}
              className="px-4 py-3 mt-2 text-sm border rounded-xl border-mine-border bg-mine-input text-mine-white"
            />

            <View className="flex-row gap-3 mt-5">
              <TouchableOpacity
                onPress={() => setShowDeleteModal(false)}
                disabled={isDeleting}
                className="flex-1 py-3 border rounded-pill border-mine-border"
              >
                <Text className="text-sm text-center font-outfit-semibold text-mine-white">
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void handleDeleteAccount()}
                disabled={
                  isDeleting ||
                  deleteConfirmText.trim().toUpperCase() !== "DELETE"
                }
                className="flex-1 py-3 rounded-pill bg-red-500"
                style={{
                  opacity:
                    isDeleting ||
                    deleteConfirmText.trim().toUpperCase() !== "DELETE"
                      ? 0.45
                      : 1,
                }}
              >
                {isDeleting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text className="text-sm text-center text-white font-outfit-bold">
                    Delete Forever
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ScrollView>
  );
}
