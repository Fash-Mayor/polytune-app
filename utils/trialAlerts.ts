export type TrialAlertCheckpointId = "48h" | "24h" | "3h";

export type TrialAlertUrgency = "normal" | "urgent";

export type TrialAlertChannel = "banner" | "modal";

export type TrialAlertMilestone = {
  id: TrialAlertCheckpointId;
  leadMs: number;
  urgency: TrialAlertUrgency;
  showInAppModal: boolean;
  notifTitle: string;
  notifBody: string;
  modalHeadline: string;
  modalBody: string;
};

export type ScheduledTrialAlert = {
  checkpointId: TrialAlertCheckpointId;
  fireDate: Date;
  title: string;
  body: string;
};

export type ActiveTrialAlert = {
  checkpointId: TrialAlertCheckpointId;
  eventKey: string;
  urgency: TrialAlertUrgency;
  notifTitle: string;
  modalHeadline: string;
  modalBody: string;
  remainingMs: number;
};

const HOUR_MS = 60 * 60 * 1000;
const MIN_FUTURE_SCHEDULE_MS = 60 * 1000;

export const TRIAL_ALERT_MILESTONES: readonly TrialAlertMilestone[] = [
  {
    id: "48h",
    leadMs: 48 * HOUR_MS,
    urgency: "normal",
    showInAppModal: false,
    notifTitle: "2 days left in your Encore trial",
    notifBody:
      "Make the most of unlimited lyrics, Deep Dives, Song Lessons & Pronunciation Coach.",
    modalHeadline: "2 days left in your Encore trial",
    modalBody:
      "You still have 2 days of full PolyTune Encore access. Everything you study and save stays yours.",
  },
  {
    id: "24h",
    leadMs: 24 * HOUR_MS,
    urgency: "normal",
    showInAppModal: true,
    notifTitle: "1 day left in your Encore trial",
    notifBody:
      "Your 3-day Encore trial ends tomorrow. Everything you studied stays safe — keep unlimited access with Encore.",
    modalHeadline: "1 day left in your Encore trial",
    modalBody:
      "Your 3-day Encore trial wraps up tomorrow. Everything you studied and saved stays safe, and you can lock in PolyTune Encore anytime to keep unlimited access.",
  },
  {
    id: "3h",
    leadMs: 3 * HOUR_MS,
    urgency: "urgent",
    showInAppModal: false,
    notifTitle: "Your Encore trial ends in 3 hours",
    notifBody:
      "Everything you studied stays safe. Unlock PolyTune Encore anytime to keep unlimited translations, lessons & speaking feedback.",
    modalHeadline: "Your Encore trial ends soon",
    modalBody:
      "Your 3-day Encore trial wraps up in just a few hours. Everything you studied stays safe, and you can keep unlimited access with Encore.",
  },
] as const;

export function buildTrialAlertKey(
  trialEndsAt: string,
  checkpointId: TrialAlertCheckpointId,
  channel: TrialAlertChannel,
): string {
  return `trial:${trialEndsAt}:${checkpointId}:${channel}`;
}

export function computeTrialAlertSchedule(params: {
  trialEndsAt: string | null;
  nowMs?: number;
}): ScheduledTrialAlert[] {
  if (!params.trialEndsAt) return [];
  const endMs = Date.parse(params.trialEndsAt);
  if (!Number.isFinite(endMs)) return [];
  const nowMs = params.nowMs ?? Date.now();
  if (endMs <= nowMs) return [];

  const scheduled: ScheduledTrialAlert[] = [];
  for (const milestone of TRIAL_ALERT_MILESTONES) {
    const fireMs = endMs - milestone.leadMs;
    if (fireMs > nowMs + MIN_FUTURE_SCHEDULE_MS) {
      scheduled.push({
        checkpointId: milestone.id,
        fireDate: new Date(fireMs),
        title: milestone.notifTitle,
        body: milestone.notifBody,
      });
    }
  }
  return scheduled;
}

export function getActiveTrialAlertCheckpoint(params: {
  isTrialActive: boolean;
  trialEndsAt: string | null;
  nowMs?: number;
  dismissedKeys: readonly string[];
  channel: TrialAlertChannel;
}): ActiveTrialAlert | null {
  if (!params.isTrialActive || !params.trialEndsAt) return null;
  const endMs = Date.parse(params.trialEndsAt);
  if (!Number.isFinite(endMs)) return null;
  const nowMs = params.nowMs ?? Date.now();
  const remainingMs = endMs - nowMs;
  if (remainingMs <= 0) return null;

  // Milestones are ordered longest-lead (48h) -> shortest-lead (3h).
  // Reverse to pick the most urgent matching milestone first.
  const matching = [...TRIAL_ALERT_MILESTONES]
    .reverse()
    .filter((milestone) => {
      if (params.channel === "modal" && !milestone.showInAppModal) {
        return false;
      }
      return remainingMs <= milestone.leadMs;
    });

  if (matching.length === 0) return null;

  const current = matching[0]!;
  const eventKey = buildTrialAlertKey(
    params.trialEndsAt,
    current.id,
    params.channel,
  );
  if (params.dismissedKeys.includes(eventKey)) {
    return null;
  }

  return {
    checkpointId: current.id,
    eventKey,
    urgency: current.urgency,
    notifTitle: current.notifTitle,
    modalHeadline: current.modalHeadline,
    modalBody: current.modalBody,
    remainingMs,
  };
}

export function getNextTrialAlertBoundaryMs(params: {
  trialEndsAt: string | null;
  nowMs?: number;
}): number | null {
  if (!params.trialEndsAt) return null;
  const endMs = Date.parse(params.trialEndsAt);
  if (!Number.isFinite(endMs)) return null;
  const nowMs = params.nowMs ?? Date.now();

  const candidates = [
    ...TRIAL_ALERT_MILESTONES.map((milestone) => endMs - milestone.leadMs),
    endMs,
  ]
    .filter((ts) => ts > nowMs)
    .sort((a, b) => a - b);

  return candidates[0] ?? null;
}

export function formatTrialAlertBannerText(
  checkpointId: TrialAlertCheckpointId,
  remainingLabel: string | null,
): string {
  if (checkpointId === "3h") {
    return remainingLabel
      ? `Encore trial ending · ${remainingLabel}`
      : "Encore trial ends soon";
  }
  if (checkpointId === "24h") {
    return remainingLabel
      ? `Encore trial · ${remainingLabel}`
      : "1 day left in your Encore trial";
  }
  return remainingLabel
    ? `Encore trial · ${remainingLabel}`
    : "2 days left in your Encore trial";
}
