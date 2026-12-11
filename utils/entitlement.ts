export const ENCORE_FREE_VOCAB_LIMIT = 20;
export const ENCORE_FREE_NEW_LYRICS_PER_DAY = 3;
export const ENCORE_FREE_DEEP_DIVE_PER_DAY = 2;
export const ENCORE_FREE_SONG_LESSONS_PER_WEEK = 2;
export const ENCORE_TRIAL_DAYS = 3;
export const ENCORE_TRIAL_PRONUNCIATION_PER_DAY = 5;
export const ENCORE_TRIAL_REGEN_PER_DAY = 2;
export const ENCORE_PAID_PRONUNCIATION_PER_DAY = 30;
export const ENCORE_PAID_REGEN_PER_DAY = 5;

export type EntitlementTier = "paid" | "trial" | "free";

export type CachedEntitlementSnapshot = {
  isPaidPro: boolean;
  paidExpiresAt: string | null;
  trialEndsAt: string | null;
  verifiedAt: number;
};

export type ResolvedEntitlement = {
  tier: EntitlementTier;
  isPaidPro: boolean;
  isTrialActive: boolean;
  isPro: boolean;
  trialEndsAt: string | null;
};

export function parseCachedEntitlementSnapshot(
  raw: string | null,
): CachedEntitlementSnapshot | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    if (typeof parsed.isPaidPro !== "boolean") return null;

    const paidExpiresAt =
      typeof parsed.paidExpiresAt === "string" && parsed.paidExpiresAt
        ? parsed.paidExpiresAt
        : null;
    const trialEndsAt =
      typeof parsed.trialEndsAt === "string" && parsed.trialEndsAt
        ? parsed.trialEndsAt
        : null;
    const verifiedAt =
      typeof parsed.verifiedAt === "number" && Number.isFinite(parsed.verifiedAt)
        ? parsed.verifiedAt
        : 0;

    return {
      isPaidPro: parsed.isPaidPro,
      paidExpiresAt,
      trialEndsAt,
      verifiedAt,
    };
  } catch {
    return null;
  }
}

export function resolveEntitlementState(params: {
  isPaidPro: boolean;
  paidExpiresAt?: string | null;
  trialEndsAt: string | null;
  nowMs?: number;
}): ResolvedEntitlement {
  const nowMs = params.nowMs ?? Date.now();
  const parsedPaidExpiresMs = params.paidExpiresAt
    ? Date.parse(params.paidExpiresAt)
    : Number.NaN;
  const isPaidPro =
    Boolean(params.isPaidPro) &&
    (!params.paidExpiresAt ||
      !Number.isFinite(parsedPaidExpiresMs) ||
      parsedPaidExpiresMs > nowMs);

  const parsedTrialMs = params.trialEndsAt
    ? Date.parse(params.trialEndsAt)
    : Number.NaN;
  const isTrialActive =
    !isPaidPro && Number.isFinite(parsedTrialMs) && parsedTrialMs > nowMs;

  const tier: EntitlementTier = isPaidPro
    ? "paid"
    : isTrialActive
      ? "trial"
      : "free";

  return {
    tier,
    isPaidPro,
    isTrialActive,
    isPro: isPaidPro || isTrialActive,
    trialEndsAt: params.trialEndsAt,
  };
}

export function formatTrialRemaining(
  trialEndsAt: string | null,
  nowMs = Date.now(),
): string | null {
  if (!trialEndsAt) return null;
  const endMs = Date.parse(trialEndsAt);
  if (!Number.isFinite(endMs)) return null;
  const diffMs = endMs - nowMs;
  if (diffMs <= 0) return null;

  const totalMinutes = Math.max(1, Math.floor(diffMs / 60_000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h left` : `${days}d left`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m left`;
  }
  return `${minutes}m left`;
}
