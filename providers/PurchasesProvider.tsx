import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState } from "react-native";
import Purchases, { type CustomerInfo } from "react-native-purchases";
import RevenueCatUI, { PAYWALL_RESULT } from "react-native-purchases-ui";
import { useAuth } from "../hooks/useAuth";
import { AccountLifecycleService } from "../services/accountLifecycleService";
import { ReminderService } from "../services/reminderService";
import {
  EncoreComparisonModal,
  type EncoreFeatureKey,
} from "../components/EncoreComparisonModal";
import {
  detectDowngradeEvent,
  parseCachedEntitlementSnapshot,
  resolveEntitlementState,
  type CachedEntitlementSnapshot,
  type DowngradeEvent,
} from "../utils/entitlement";
import {
  getActiveTrialAlertCheckpoint,
  getNextTrialAlertBoundaryMs,
  type ActiveTrialAlert,
} from "../utils/trialAlerts";

// Step 5 (Monetization). Entitlement/offering identifiers remain "pro"
// internally across RevenueCat, Supabase, and client code while all
// user-facing copy says "PolyTune Encore" / "Encore".
const REVENUECAT_ANDROID_API_KEY =
  process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY;
const PRO_ENTITLEMENT_ID = "pro";
const MAX_TIMEOUT_MS = 2_147_483_647;
const RC_FETCH_TIMEOUT_MS = 8_000;
const OFFLINE_RETRY_INTERVAL_MS = 15_000;

function entitlementCacheKey(userId: string): string {
  return `@polytune:entitlement_cache:${userId}`;
}

function downgradeSeenKey(userId: string): string {
  return `@polytune:downgrade_seen:${userId}`;
}

function trialAlertSeenKey(userId: string): string {
  return `@polytune:trial_alert_seen:${userId}`;
}

function parseSeenDowngradeKeys(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string" && item.length > 0);
  } catch {
    return [];
  }
}

export type PresentPaywallOptions = {
  feature?: EncoreFeatureKey;
  skipComparison?: boolean;
};

type PaywallAction = "proceed" | "cancel";

type PurchasesContextValue = {
  /** True when either paid Encore OR active 3-day Reverse Trial is active. */
  isPro: boolean;
  /** True strictly when paid Encore entitlement is active. */
  isPaidPro: boolean;
  /** True when user is currently inside their 3-day cardless Encore trial (and not yet paid). */
  isTrialActive: boolean;
  /** ISO timestamp when the 3-day trial ends (or ended), if claimed. */
  trialEndsAt: string | null;
  /** True while RevenueCat CustomerInfo is initially loading without cached state. */
  isLoading: boolean;
  /** True while account-lifecycle claim_trial is settling without cached state. */
  trialLoading: boolean;
  /** True once either live server/RC OR a persisted local snapshot has verified status. */
  entitlementVerified: boolean;
  /** True on the session where the user was newly granted the 3-day Reverse Trial. */
  trialNewlyGranted: boolean;
  dismissTrialWelcome: () => void;
  /** Most recent expired trial or paid subscription event (even if modal already seen). */
  lastExpiredEvent: DowngradeEvent | null;
  /** Unseen recent downgrade event (within 30 days) ready to display once. */
  pendingDowngradeEvent: DowngradeEvent | null;
  dismissDowngradeModal: () => Promise<void>;
  /** Active undismissed trial-ending banner checkpoint (48h / 24h / 3h). */
  activeTrialAlert: ActiveTrialAlert | null;
  dismissTrialAlertBanner: () => Promise<void>;
  /** Unseen 24h-left in-app modal checkpoint. */
  pendingTrialAlertModal: ActiveTrialAlert | null;
  dismissTrialAlertModal: () => Promise<void>;
  customerInfo: CustomerInfo | null;
  refreshEntitlements: () => Promise<void>;
  /**
   * Presents the Free-vs-Encore comparison modal first (unless `skipComparison`
   * is true), then launches the RevenueCat paywall if the user taps
   * "Continue to Plans". Resolves true if they ended up paid Encore.
   */
  presentPaywall: (options?: PresentPaywallOptions) => Promise<boolean>;
  restorePurchases: () => Promise<boolean>;
};

type ComparisonInternalContextValue = {
  visible: boolean;
  feature: EncoreFeatureKey;
  isTrialActive: boolean;
  trialEndsAt: string | null;
  busy: boolean;
  onContinue: () => void;
  onCancel: () => void;
};

export const PurchasesContext = createContext<PurchasesContextValue | null>(null);
const PurchasesComparisonInternalContext =
  createContext<ComparisonInternalContextValue | null>(null);

function deriveIsPro(info: CustomerInfo | null): boolean {
  return !!info?.entitlements.active[PRO_ENTITLEMENT_ID];
}

function derivePaidExpiresAt(info: CustomerInfo | null): string | null {
  const exp = info?.entitlements.active[PRO_ENTITLEMENT_ID]?.expirationDate;
  return typeof exp === "string" && exp ? exp : null;
}

function deriveExpiredPaidInfo(info: CustomerInfo | null): {
  expiredAt: string | null;
  hasBillingIssue: boolean;
} {
  const ent = info?.entitlements.all?.[PRO_ENTITLEMENT_ID];
  if (!ent || ent.isActive) {
    return { expiredAt: null, hasBillingIssue: false };
  }
  const expiredAt =
    typeof ent.expirationDate === "string" && ent.expirationDate
      ? ent.expirationDate
      : typeof info?.latestExpirationDate === "string" && info.latestExpirationDate
        ? info.latestExpirationDate
        : null;
  return {
    expiredAt,
    hasBillingIssue: Boolean(ent.billingIssueDetectedAt),
  };
}

function buildPaidSnapshotPatch(
  info: CustomerInfo,
): Partial<CachedEntitlementSnapshot> {
  const activeExpiresAt = derivePaidExpiresAt(info);
  const expiredAt = deriveExpiredPaidInfo(info).expiredAt;
  const observedPaidExpiresAt = activeExpiresAt ?? expiredAt;

  return {
    isPaidPro: deriveIsPro(info),
    paidExpiresAt: activeExpiresAt,
    ...(observedPaidExpiresAt
      ? { lastPaidExpiresAt: observedPaidExpiresAt }
      : {}),
  };
}

export function PurchasesProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const [customerInfo, setCustomerInfo] = useState<CustomerInfo | null>(null);
  const [cachedSnapshot, setCachedSnapshot] =
    useState<CachedEntitlementSnapshot | null>(null);
  const [serverPaidPro, setServerPaidPro] = useState(false);
  const [trialEndsAt, setTrialEndsAt] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [trialLoading, setTrialLoading] = useState(false);
  const [entitlementVerified, setEntitlementVerified] = useState(false);
  const [trialSynced, setTrialSynced] = useState(false);
  const [trialNewlyGranted, setTrialNewlyGranted] = useState(false);
  const [seenDowngradeKeys, setSeenDowngradeKeys] = useState<string[]>([]);
  const [seenDowngradeLoaded, setSeenDowngradeLoaded] = useState(false);
  const [seenTrialAlertKeys, setSeenTrialAlertKeys] = useState<string[]>([]);
  const [seenTrialAlertLoaded, setSeenTrialAlertLoaded] = useState(false);
  const [appIsActive, setAppIsActive] = useState(
    () => AppState.currentState === "active",
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  const activeUserIdRef = useRef<string | null>(null);
  const configuredUserIdRef = useRef<string | null>(null);
  const trialSyncedUserIdRef = useRef<string | null>(null);
  const rcInFlightRef = useRef<string | null>(null);
  const trialInFlightRef = useRef<string | null>(null);
  const snapshotRef = useRef<CachedEntitlementSnapshot | null>(null);

  // Comparison modal single-flight state
  const [comparisonVisible, setComparisonVisible] = useState(false);
  const [comparisonFeature, setComparisonFeature] =
    useState<EncoreFeatureKey>("general");
  const [comparisonBusy, setComparisonBusy] = useState(false);
  const pendingActionRef = useRef<{
    resolve: (action: PaywallAction) => void;
  } | null>(null);

  const settlePendingComparison = useCallback((action: PaywallAction) => {
    const pending = pendingActionRef.current;
    pendingActionRef.current = null;
    setComparisonVisible(false);
    setComparisonBusy(false);
    if (pending) {
      pending.resolve(action);
    }
  }, []);

  const persistSnapshot = useCallback(
    async (
      targetUserId: string,
      patch: Partial<CachedEntitlementSnapshot>,
    ) => {
      if (activeUserIdRef.current !== targetUserId) return;
      const base = snapshotRef.current ?? {
        isPaidPro: false,
        paidExpiresAt: null,
        lastPaidExpiresAt: null,
        trialEndsAt: null,
        verifiedAt: Date.now(),
      };
      const merged: CachedEntitlementSnapshot = {
        ...base,
        ...patch,
        verifiedAt: Date.now(),
      };
      snapshotRef.current = merged;
      setCachedSnapshot(merged);
      try {
        await AsyncStorage.setItem(
          entitlementCacheKey(targetUserId),
          JSON.stringify(merged),
        );
      } catch {
        // Non-fatal persistence error
      }
    },
    [],
  );

  const syncCustomerInfo = useCallback(
    async (targetUserId: string, showSpinnerIfUnverified: boolean) => {
      if (!REVENUECAT_ANDROID_API_KEY) {
        if (activeUserIdRef.current === targetUserId) {
          setIsLoading(false);
        }
        return;
      }
      if (rcInFlightRef.current === targetUserId) return;
      rcInFlightRef.current = targetUserId;

      if (showSpinnerIfUnverified && activeUserIdRef.current === targetUserId) {
        setIsLoading(true);
      }

      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
      try {
        const fetchPromise = Purchases.getCustomerInfo()
          .then((info) => {
            if (activeUserIdRef.current !== targetUserId) return;
            setCustomerInfo(info);
            setEntitlementVerified(true);
            void persistSnapshot(targetUserId, buildPaidSnapshotPatch(info));
          })
          .catch((e) => {
            if (activeUserIdRef.current !== targetUserId) return;
            console.warn(
              "[PURCHASES] getCustomerInfo offline/failed:",
              e?.message ?? e,
            );
          });

        const timeoutPromise = new Promise<void>((resolve) => {
          timeoutHandle = setTimeout(resolve, RC_FETCH_TIMEOUT_MS);
        });

        await Promise.race([fetchPromise, timeoutPromise]);
      } finally {
        if (timeoutHandle !== null) {
          clearTimeout(timeoutHandle);
        }
        if (rcInFlightRef.current === targetUserId) {
          rcInFlightRef.current = null;
        }
        if (activeUserIdRef.current === targetUserId) {
          setIsLoading(false);
        }
      }
    },
    [persistSnapshot],
  );

  const syncTrialStatus = useCallback(
    async (targetUserId: string, showSpinnerIfUnverified: boolean) => {
      if (trialInFlightRef.current === targetUserId) return;
      trialInFlightRef.current = targetUserId;

      if (showSpinnerIfUnverified && activeUserIdRef.current === targetUserId) {
        setTrialLoading(true);
      }

      try {
        const res = await AccountLifecycleService.claimReverseTrial();
        if (activeUserIdRef.current !== targetUserId || !res) return;

        trialSyncedUserIdRef.current = targetUserId;
        setTrialSynced(true);
        setServerPaidPro(res.isPaidPro);
        setTrialEndsAt(res.trialEndsAt);
        setTrialNewlyGranted(res.newlyGranted);
        setEntitlementVerified(true);
        setNowMs(Date.now());

        const patch: Partial<CachedEntitlementSnapshot> = {
          trialEndsAt: res.trialEndsAt,
        };
        if (res.isPaidPro) {
          patch.isPaidPro = true;
        }
        void persistSnapshot(targetUserId, patch);
      } catch (err: any) {
        if (activeUserIdRef.current === targetUserId) {
          console.warn(
            "[PURCHASES] claimReverseTrial offline/skipped:",
            err?.message ?? err,
          );
        }
      } finally {
        if (trialInFlightRef.current === targetUserId) {
          trialInFlightRef.current = null;
        }
        if (activeUserIdRef.current === targetUserId) {
          setTrialLoading(false);
        }
      }
    },
    [persistSnapshot],
  );

  const refreshEntitlements = useCallback(async () => {
    const targetUserId = activeUserIdRef.current;
    if (!targetUserId) return;

    const hasVerifiedState = snapshotRef.current !== null;
    await Promise.all([
      syncCustomerInfo(targetUserId, !hasVerifiedState),
      syncTrialStatus(targetUserId, !hasVerifiedState),
    ]);
  }, [syncCustomerInfo, syncTrialStatus]);

  // Keep RevenueCat listener active once configured
  useEffect(() => {
    if (!REVENUECAT_ANDROID_API_KEY) return;
    const listener = (info: CustomerInfo) => {
      setCustomerInfo(info);
      setEntitlementVerified(true);
      const targetUserId = activeUserIdRef.current;
      if (targetUserId) {
        void persistSnapshot(targetUserId, buildPaidSnapshotPatch(info));
      }
    };
    Purchases.addCustomerInfoUpdateListener(listener);
    return () => {
      Purchases.removeCustomerInfoUpdateListener(listener);
    };
  }, [persistSnapshot]);

  // Master userId lifecycle: hydrate offline cache immediately, configure RC, then sync online
  useEffect(() => {
    activeUserIdRef.current = userId;

    if (!userId) {
      if (configuredUserIdRef.current) {
        Purchases.logOut().catch(() => {});
        configuredUserIdRef.current = null;
      }
      trialSyncedUserIdRef.current = null;
      rcInFlightRef.current = null;
      trialInFlightRef.current = null;
      snapshotRef.current = null;
      setCustomerInfo(null);
      setCachedSnapshot(null);
      setServerPaidPro(false);
      setTrialEndsAt(null);
      setTrialSynced(false);
      setTrialNewlyGranted(false);
      setSeenDowngradeKeys([]);
      setSeenDowngradeLoaded(false);
      setSeenTrialAlertKeys([]);
      setSeenTrialAlertLoaded(false);
      setEntitlementVerified(false);
      setIsLoading(false);
      setTrialLoading(false);
      settlePendingComparison("cancel");
      return;
    }

    if (configuredUserIdRef.current !== userId && REVENUECAT_ANDROID_API_KEY) {
      configuredUserIdRef.current = userId;
      Purchases.configure({
        apiKey: REVENUECAT_ANDROID_API_KEY,
        appUserID: userId,
      });
    }

    let isCurrentEffect = true;

    (async () => {
      let hasCached = false;
      try {
        const [rawEntitlement, rawSeenKeys, rawTrialAlertKeys] =
          await Promise.all([
            AsyncStorage.getItem(entitlementCacheKey(userId)),
            AsyncStorage.getItem(downgradeSeenKey(userId)),
            AsyncStorage.getItem(trialAlertSeenKey(userId)),
          ]);
        if (!isCurrentEffect || activeUserIdRef.current !== userId) return;
        setSeenDowngradeKeys(parseSeenDowngradeKeys(rawSeenKeys));
        setSeenDowngradeLoaded(true);
        setSeenTrialAlertKeys(parseSeenDowngradeKeys(rawTrialAlertKeys));
        setSeenTrialAlertLoaded(true);
        const parsed = parseCachedEntitlementSnapshot(rawEntitlement);
        if (parsed) {
          hasCached = true;
          snapshotRef.current = parsed;
          setCachedSnapshot(parsed);
          setTrialEndsAt(parsed.trialEndsAt);
          setEntitlementVerified(true);
          setNowMs(Date.now());
        }
      } catch {
        if (isCurrentEffect && activeUserIdRef.current === userId) {
          setSeenDowngradeLoaded(true);
          setSeenTrialAlertLoaded(true);
        }
      }

      if (!isCurrentEffect || activeUserIdRef.current !== userId) return;

      // Sync both RevenueCat and trial endpoint; never show blocking spinners if
      // we already hydrated the user's last known state from local storage.
      await Promise.all([
        syncCustomerInfo(userId, !hasCached),
        syncTrialStatus(userId, !hasCached),
      ]);
    })();

    return () => {
      isCurrentEffect = false;
    };
  }, [userId, syncCustomerInfo, syncTrialStatus, settlePendingComparison]);

  // Foreground listener: update trial clock AND auto-recover unsynced trials when back online
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      const active = state === "active";
      setAppIsActive(active);
      if (active) {
        setNowMs(Date.now());
        const uid = activeUserIdRef.current;
        if (uid && trialSyncedUserIdRef.current !== uid) {
          void syncTrialStatus(uid, snapshotRef.current === null);
          void syncCustomerInfo(uid, false);
        }
      }
    });
    return () => sub.remove();
  }, [syncTrialStatus, syncCustomerInfo]);

  // Periodic background recovery while signed in & still awaiting trial sync (e.g. turned Wi-Fi back on)
  useEffect(() => {
    if (!userId || !appIsActive || trialSynced) return;
    const interval = setInterval(() => {
      if (activeUserIdRef.current === userId && trialSyncedUserIdRef.current !== userId) {
        void syncTrialStatus(userId, false);
        void syncCustomerInfo(userId, false);
      }
    }, OFFLINE_RETRY_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [userId, appIsActive, trialSynced, syncTrialStatus, syncCustomerInfo]);

  // Exact trial alert checkpoint & expiration timer (48h -> 24h -> 3h -> end)
  useEffect(() => {
    if (!trialEndsAt) return;
    const nextBoundaryMs = getNextTrialAlertBoundaryMs({
      trialEndsAt,
      nowMs,
    });
    if (nextBoundaryMs === null) return;
    const remainingMs = nextBoundaryMs - Date.now();
    if (remainingMs <= 0) {
      setNowMs(Date.now());
      return;
    }
    const timeoutMs = Math.min(remainingMs + 250, MAX_TIMEOUT_MS);
    const timer = setTimeout(() => {
      setNowMs(Date.now());
    }, timeoutMs);
    return () => clearTimeout(timer);
  }, [trialEndsAt, nowMs]);

  useEffect(() => {
    return () => {
      settlePendingComparison("cancel");
    };
  }, [settlePendingComparison]);

  const effectiveIsPaidPro =
    deriveIsPro(customerInfo) ||
    serverPaidPro ||
    (customerInfo === null && Boolean(cachedSnapshot?.isPaidPro));
  const effectivePaidExpiresAt =
    customerInfo !== null
      ? derivePaidExpiresAt(customerInfo)
      : (cachedSnapshot?.paidExpiresAt ?? null);

  const entitlement = useMemo(
    () =>
      resolveEntitlementState({
        isPaidPro: effectiveIsPaidPro,
        paidExpiresAt: effectivePaidExpiresAt,
        trialEndsAt,
        nowMs,
      }),
    [effectiveIsPaidPro, effectivePaidExpiresAt, trialEndsAt, nowMs],
  );

  // Sync local OS trial-ending notifications (and cancel on paid upgrade, sign-out, or expiry).
  useEffect(() => {
    if (!userId) {
      void ReminderService.cancelTrialEndingNotifications();
      return;
    }
    if (!entitlementVerified) return;
    void ReminderService.syncTrialEndingNotifications({
      isTrialActive: entitlement.isTrialActive,
      isPaidPro: entitlement.isPaidPro,
      trialEndsAt: entitlement.trialEndsAt,
    });
  }, [
    userId,
    entitlementVerified,
    entitlement.isTrialActive,
    entitlement.isPaidPro,
    entitlement.trialEndsAt,
  ]);

  // Keep live countdown banner fresh once inside the final 24 hours.
  useEffect(() => {
    if (!userId || !appIsActive || !entitlement.isTrialActive || !trialEndsAt) {
      return;
    }
    const endMs = Date.parse(trialEndsAt);
    if (!Number.isFinite(endMs) || endMs - Date.now() > 24 * 60 * 60 * 1000) {
      return;
    }
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => clearInterval(interval);
  }, [userId, appIsActive, entitlement.isTrialActive, trialEndsAt]);

  const dismissTrialWelcome = useCallback(() => {
    setTrialNewlyGranted(false);
  }, []);

  const launchNativePaywall = useCallback(async (): Promise<boolean> => {
    if (!REVENUECAT_ANDROID_API_KEY) {
      throw new Error(
        "Subscriptions aren't set up yet - check back once PolyTune Encore is available.",
      );
    }
    const result = await RevenueCatUI.presentPaywallIfNeeded({
      requiredEntitlementIdentifier: PRO_ENTITLEMENT_ID,
    });
    return (
      result === PAYWALL_RESULT.PURCHASED || result === PAYWALL_RESULT.RESTORED
    );
  }, []);

  const openComparisonSheet = useCallback(
    (feature: EncoreFeatureKey): Promise<PaywallAction> => {
      if (pendingActionRef.current) {
        pendingActionRef.current.resolve("cancel");
        pendingActionRef.current = null;
      }

      return new Promise<PaywallAction>((resolve) => {
        pendingActionRef.current = { resolve };
        setComparisonFeature(feature);
        setComparisonBusy(false);
        setComparisonVisible(true);
      });
    },
    [],
  );

  const handleComparisonContinue = useCallback(() => {
    settlePendingComparison("proceed");
  }, [settlePendingComparison]);

  const handleComparisonCancel = useCallback(() => {
    settlePendingComparison("cancel");
  }, [settlePendingComparison]);

  const presentPaywall = useCallback(
    async (options?: PresentPaywallOptions): Promise<boolean> => {
      if (entitlement.isPaidPro) return true;

      if (!options?.skipComparison) {
        const action = await openComparisonSheet(options?.feature ?? "general");
        if (action !== "proceed") {
          return false;
        }
        await new Promise((resolve) => setTimeout(resolve, 140));
      }

      return launchNativePaywall();
    },
    [entitlement.isPaidPro, openComparisonSheet, launchNativePaywall],
  );

  const restorePurchases = useCallback(async () => {
    if (!REVENUECAT_ANDROID_API_KEY) {
      throw new Error(
        "Subscriptions aren't set up yet - check back once PolyTune Encore is available.",
      );
    }
    const info = await Purchases.restorePurchases();
    setCustomerInfo(info);
    setEntitlementVerified(true);
    const targetUserId = activeUserIdRef.current;
    if (targetUserId) {
      void persistSnapshot(targetUserId, buildPaidSnapshotPatch(info));
    }
    return deriveIsPro(info);
  }, [persistSnapshot]);

  const rcExpiredInfo = deriveExpiredPaidInfo(customerInfo);
  const expiredPaidAt =
    rcExpiredInfo.expiredAt ??
    cachedSnapshot?.lastPaidExpiresAt ??
    (customerInfo === null && cachedSnapshot?.isPaidPro
      ? cachedSnapshot.paidExpiresAt
      : null);
  const expiredHasBillingIssue =
    customerInfo !== null ? rcExpiredInfo.hasBillingIssue : false;

  const lastExpiredEvent = useMemo(
    () =>
      detectDowngradeEvent({
        tier: entitlement.tier,
        entitlementVerified,
        trialEndsAt: entitlement.trialEndsAt,
        expiredPaidAt,
        hasBillingIssue: expiredHasBillingIssue,
        nowMs,
      }),
    [
      entitlement.tier,
      entitlementVerified,
      entitlement.trialEndsAt,
      expiredPaidAt,
      expiredHasBillingIssue,
      nowMs,
    ],
  );

  const pendingDowngradeEvent = useMemo(() => {
    if (
      !userId ||
      !seenDowngradeLoaded ||
      isLoading ||
      trialLoading ||
      comparisonVisible ||
      !lastExpiredEvent ||
      !lastExpiredEvent.isWithinModalWindow
    ) {
      return null;
    }
    if (seenDowngradeKeys.includes(lastExpiredEvent.eventKey)) {
      return null;
    }
    return lastExpiredEvent;
  }, [
    userId,
    seenDowngradeLoaded,
    isLoading,
    trialLoading,
    comparisonVisible,
    lastExpiredEvent,
    seenDowngradeKeys,
  ]);

  const dismissDowngradeModal = useCallback(async () => {
    const targetUserId = activeUserIdRef.current;
    const eventKey = lastExpiredEvent?.eventKey;
    if (!targetUserId || !eventKey) return;

    const nextKeys = Array.from(new Set([...seenDowngradeKeys, eventKey])).slice(
      -20,
    );
    setSeenDowngradeKeys(nextKeys);
    try {
      await AsyncStorage.setItem(
        downgradeSeenKey(targetUserId),
        JSON.stringify(nextKeys),
      );
    } catch {
      // Non-fatal local storage write warning
    }
  }, [lastExpiredEvent?.eventKey, seenDowngradeKeys]);

  const activeTrialAlert = useMemo(() => {
    if (!userId || !seenTrialAlertLoaded) return null;
    return getActiveTrialAlertCheckpoint({
      isTrialActive: entitlement.isTrialActive,
      trialEndsAt: entitlement.trialEndsAt,
      nowMs,
      dismissedKeys: seenTrialAlertKeys,
      channel: "banner",
    });
  }, [
    userId,
    seenTrialAlertLoaded,
    entitlement.isTrialActive,
    entitlement.trialEndsAt,
    nowMs,
    seenTrialAlertKeys,
  ]);

  const pendingTrialAlertModal = useMemo(() => {
    if (
      !userId ||
      !seenTrialAlertLoaded ||
      isLoading ||
      trialLoading ||
      comparisonVisible ||
      pendingDowngradeEvent
    ) {
      return null;
    }
    return getActiveTrialAlertCheckpoint({
      isTrialActive: entitlement.isTrialActive,
      trialEndsAt: entitlement.trialEndsAt,
      nowMs,
      dismissedKeys: seenTrialAlertKeys,
      channel: "modal",
    });
  }, [
    userId,
    seenTrialAlertLoaded,
    isLoading,
    trialLoading,
    comparisonVisible,
    pendingDowngradeEvent,
    entitlement.isTrialActive,
    entitlement.trialEndsAt,
    nowMs,
    seenTrialAlertKeys,
  ]);

  const persistDismissedTrialAlertKey = useCallback(
    async (eventKey: string | undefined) => {
      const targetUserId = activeUserIdRef.current;
      if (!targetUserId || !eventKey) return;

      const nextKeys = Array.from(
        new Set([...seenTrialAlertKeys, eventKey]),
      ).slice(-30);
      setSeenTrialAlertKeys(nextKeys);
      try {
        await AsyncStorage.setItem(
          trialAlertSeenKey(targetUserId),
          JSON.stringify(nextKeys),
        );
      } catch {
        // Non-fatal local storage write warning
      }
    },
    [seenTrialAlertKeys],
  );

  const dismissTrialAlertBanner = useCallback(async () => {
    await persistDismissedTrialAlertKey(activeTrialAlert?.eventKey);
  }, [persistDismissedTrialAlertKey, activeTrialAlert?.eventKey]);

  const dismissTrialAlertModal = useCallback(async () => {
    await persistDismissedTrialAlertKey(pendingTrialAlertModal?.eventKey);
  }, [persistDismissedTrialAlertKey, pendingTrialAlertModal?.eventKey]);

  const value = useMemo<PurchasesContextValue>(
    () => ({
      isPro: entitlement.isPro,
      isPaidPro: entitlement.isPaidPro,
      isTrialActive: entitlement.isTrialActive,
      trialEndsAt: entitlement.trialEndsAt,
      isLoading,
      trialLoading,
      entitlementVerified,
      trialNewlyGranted,
      dismissTrialWelcome,
      lastExpiredEvent,
      pendingDowngradeEvent,
      dismissDowngradeModal,
      activeTrialAlert,
      dismissTrialAlertBanner,
      pendingTrialAlertModal,
      dismissTrialAlertModal,
      customerInfo,
      refreshEntitlements,
      presentPaywall,
      restorePurchases,
    }),
    [
      entitlement.isPro,
      entitlement.isPaidPro,
      entitlement.isTrialActive,
      entitlement.trialEndsAt,
      isLoading,
      trialLoading,
      entitlementVerified,
      trialNewlyGranted,
      dismissTrialWelcome,
      lastExpiredEvent,
      pendingDowngradeEvent,
      dismissDowngradeModal,
      activeTrialAlert,
      dismissTrialAlertBanner,
      pendingTrialAlertModal,
      dismissTrialAlertModal,
      customerInfo,
      refreshEntitlements,
      presentPaywall,
      restorePurchases,
    ],
  );

  const comparisonValue = useMemo<ComparisonInternalContextValue>(
    () => ({
      visible: comparisonVisible,
      feature: comparisonFeature,
      isTrialActive: entitlement.isTrialActive,
      trialEndsAt: entitlement.trialEndsAt,
      busy: comparisonBusy,
      onContinue: handleComparisonContinue,
      onCancel: handleComparisonCancel,
    }),
    [
      comparisonVisible,
      comparisonFeature,
      entitlement.isTrialActive,
      entitlement.trialEndsAt,
      comparisonBusy,
      handleComparisonContinue,
      handleComparisonCancel,
    ],
  );

  return (
    <PurchasesContext.Provider value={value}>
      <PurchasesComparisonInternalContext.Provider value={comparisonValue}>
        {children}
      </PurchasesComparisonInternalContext.Provider>
    </PurchasesContext.Provider>
  );
}

/**
 * Mounted inside SafeAreaProvider & below ThemeProvider in `app/_layout.tsx`
 * so the Free-vs-Encore comparison sheet inherits active theme & safe areas.
 */
export function EncoreComparisonModalHost() {
  const ctx = useContext(PurchasesComparisonInternalContext);
  if (!ctx) return null;

  return (
    <EncoreComparisonModal
      visible={ctx.visible}
      feature={ctx.feature}
      isTrialActive={ctx.isTrialActive}
      trialEndsAt={ctx.trialEndsAt}
      busy={ctx.busy}
      onContinue={ctx.onContinue}
      onCancel={ctx.onCancel}
    />
  );
}
