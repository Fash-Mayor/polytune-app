import { useCallback, useState } from "react";
import { showAppAlert } from "../utils/appAlert";
import { EncoreDowngradeModal } from "./EncoreDowngradeModal";
import { useAuth } from "../hooks/useAuth";
import { useLearning } from "../hooks/useLearning";
import { usePurchases } from "../hooks/usePurchases";
import { useTheme } from "../hooks/useTheme";

/**
 * Mounted inside `<SafeAreaProvider>` in `app/_layout.tsx` right before
 * `<EncoreComparisonModalHost />`. Displays once per trial/subscription lapse
 * and routes "Unlock / Renew PolyTune Encore" straight to RevenueCat Plans.
 */
export function EncoreDowngradeModalHost() {
  const { user } = useAuth();
  const {
    pendingDowngradeEvent,
    dismissDowngradeModal,
    presentPaywall,
    restorePurchases,
  } = usePurchases();
  const { vocab, songProgress, stats } = useLearning();
  const { didRevertPremiumTheme, clearThemeRevertedNotice } = useTheme();
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const handleContinueFree = useCallback(async () => {
    if (busy || restoring) return;
    await dismissDowngradeModal();
    clearThemeRevertedNotice();
  }, [busy, restoring, dismissDowngradeModal, clearThemeRevertedNotice]);

  const handleUpgrade = useCallback(async () => {
    if (busy || restoring) return;
    setBusy(true);
    try {
      await dismissDowngradeModal();
      clearThemeRevertedNotice();
      // Allow the downgrade RN Modal to close before presenting RevenueCat's native paywall.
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
  }, [
    busy,
    restoring,
    dismissDowngradeModal,
    clearThemeRevertedNotice,
    presentPaywall,
  ]);

  const handleRestore = useCallback(async () => {
    if (busy || restoring) return;
    setRestoring(true);
    try {
      const restored = await restorePurchases();
      if (restored) {
        await dismissDowngradeModal();
        clearThemeRevertedNotice();
        showAppAlert(
          "Welcome to the Encore.",
          "Your PolyTune Encore membership has been restored.",
        );
      } else {
        showAppAlert(
          "No active subscription found",
          "We couldn't find an active PolyTune Encore subscription on this Google Play account.",
        );
      }
    } catch (e: any) {
      showAppAlert(
        "Restore failed",
        e?.message ?? "Something went wrong. Please try again.",
      );
    } finally {
      setRestoring(false);
    }
  }, [
    busy,
    restoring,
    restorePurchases,
    dismissDowngradeModal,
    clearThemeRevertedNotice,
  ]);

  if (!user || !pendingDowngradeEvent) {
    return null;
  }

  return (
    <EncoreDowngradeModal
      visible
      event={pendingDowngradeEvent}
      vocabCount={vocab.length}
      songsStudiedCount={songProgress.length}
      levelQuizPasses={stats.levelQuizPasses}
      didRevertPremiumTheme={didRevertPremiumTheme}
      busy={busy}
      restoring={restoring}
      onUpgrade={() => void handleUpgrade()}
      onContinueFree={() => void handleContinueFree()}
      onRestore={
        pendingDowngradeEvent.reason === "subscription_expired"
          ? () => void handleRestore()
          : undefined
      }
    />
  );
}
