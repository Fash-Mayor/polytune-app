import { useCallback, useState } from "react";
import { TrialEndingModal } from "./TrialEndingModal";
import { useAuth } from "../hooks/useAuth";
import { useLearning } from "../hooks/useLearning";
import { usePreferences } from "../hooks/usePreferences";
import { usePurchases } from "../hooks/usePurchases";
import { showAppAlert } from "../utils/appAlert";
import { formatTrialRemaining } from "../utils/entitlement";

/**
 * Mounted inside `<SafeAreaProvider>` in `app/_layout.tsx` after
 * `<EncoreDowngradeModalHost />`. Displays once at the 24h-left checkpoint
 * (and suppresses while language onboarding is still pending).
 */
export function TrialEndingModalHost() {
  const { user } = useAuth();
  const {
    pendingTrialAlertModal,
    trialEndsAt,
    dismissTrialAlertModal,
    presentPaywall,
  } = usePurchases();
  const { vocab, songProgress } = useLearning();
  const { preferencesLoaded, languageOnboardingCompleted } = usePreferences();
  const [busy, setBusy] = useState(false);

  const handleDismiss = useCallback(async () => {
    if (busy) return;
    await dismissTrialAlertModal();
  }, [busy, dismissTrialAlertModal]);

  const handleUpgrade = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      await dismissTrialAlertModal();
      // Allow the RN Modal to close before presenting RevenueCat's native paywall.
      await new Promise((resolve) => setTimeout(resolve, 140));
      const becamePro = await presentPaywall({
        feature: "general",
        skipComparison: true,
      });
      if (becamePro) {
        showAppAlert(
          "Welcome to the Encore.",
          "Unlimited translations, Song Lessons, Deep Dives, and all Encore perks are active.",
        );
      }
    } catch (e: any) {
      showAppAlert(
        "Upgrade failed",
        e?.message ?? "Something went wrong. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }, [busy, dismissTrialAlertModal, presentPaywall]);

  if (
    !user ||
    !pendingTrialAlertModal ||
    !preferencesLoaded ||
    !languageOnboardingCompleted
  ) {
    return null;
  }

  return (
    <TrialEndingModal
      visible
      alert={pendingTrialAlertModal}
      remainingLabel={formatTrialRemaining(trialEndsAt)}
      vocabCount={vocab.length}
      songsStudiedCount={songProgress.length}
      busy={busy}
      onUpgrade={() => void handleUpgrade()}
      onDismiss={() => void handleDismiss()}
    />
  );
}
