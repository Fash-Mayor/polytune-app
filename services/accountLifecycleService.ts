import { Platform } from "react-native";
import * as Application from "expo-application";
import { supabase } from "../utils/supabase";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import type { EntitlementTier } from "../utils/entitlement";

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_FUNCTION_URL =
  process.env.EXPO_PUBLIC_SUPABASE_FUNCTION_URL ?? "";
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

const LIFECYCLE_TIMEOUT_MS = 18_000;

function resolveAccountLifecycleUrl(): string {
  if (SUPABASE_FUNCTION_URL.includes("/fetch-lyrics")) {
    return SUPABASE_FUNCTION_URL.replace("/fetch-lyrics", "/account-lifecycle");
  }
  const base = SUPABASE_URL.replace(/\/+$/, "");
  return `${base}/functions/v1/account-lifecycle`;
}

const ACCOUNT_LIFECYCLE_URL = resolveAccountLifecycleUrl();

export type ClaimReverseTrialResult = {
  tier: EntitlementTier;
  isPro: boolean;
  isPaidPro: boolean;
  isTrialActive: boolean;
  trialEndsAt: string | null;
  newlyGranted: boolean;
  blocked: boolean;
};

export function getDeviceIdSafe(): string | null {
  if (Platform.OS !== "android") return null;
  try {
    const raw = Application.getAndroidId();
    return typeof raw === "string" && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export const AccountLifecycleService = {
  async claimReverseTrial(): Promise<ClaimReverseTrialResult | null> {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    const accessToken = session?.access_token;
    if (!accessToken || !SUPABASE_URL) return null;

    const deviceId = getDeviceIdSafe();
    const response = await fetchWithTimeout(
      ACCOUNT_LIFECYCLE_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          action: "claim_trial",
          ...(deviceId ? { deviceId } : {}),
        }),
        timeoutMessage: "Checking Encore trial status timed out.",
      },
      LIFECYCLE_TIMEOUT_MS,
    );

    let data: any = null;
    try {
      data = await response.json();
    } catch {
      return null;
    }

    if (!response.ok || data?.error) {
      throw new Error(
        data?.error || `Trial status check failed (HTTP ${response.status}).`,
      );
    }

    return {
      tier:
        data.tier === "paid" || data.tier === "trial" ? data.tier : "free",
      isPro: Boolean(data.isPro),
      isPaidPro: Boolean(data.isPaidPro),
      isTrialActive: Boolean(data.isTrialActive),
      trialEndsAt:
        typeof data.trialEndsAt === "string" && data.trialEndsAt
          ? data.trialEndsAt
          : null,
      newlyGranted: Boolean(data.newlyGranted),
      blocked: Boolean(data.blocked),
    };
  },

  async deleteUserAccount(): Promise<void> {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    const accessToken = session?.access_token;
    if (!accessToken) {
      throw new Error("Please sign in again before deleting your account.");
    }

    const deviceId = getDeviceIdSafe();
    const response = await fetchWithTimeout(
      ACCOUNT_LIFECYCLE_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          action: "delete_account",
          confirm: "DELETE",
          ...(deviceId ? { deviceId } : {}),
        }),
        timeoutMessage:
          "Account deletion timed out. Please check your connection and try again.",
      },
      LIFECYCLE_TIMEOUT_MS,
    );

    let data: any = null;
    try {
      data = await response.json();
    } catch {
      throw new Error(`Account deletion failed (HTTP ${response.status}).`);
    }

    if (!response.ok || !data?.deleted) {
      throw new Error(
        data?.error || `Account deletion failed (HTTP ${response.status}).`,
      );
    }
  },
};
