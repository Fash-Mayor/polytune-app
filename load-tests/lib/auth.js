import { ANON_KEY, SERVICE_ROLE_KEY } from "./config.js";

export const TOKENS = JSON.parse(open("../seed/tokens.json"));

if (
  !TOKENS ||
  !Array.isArray(TOKENS.free) ||
  !Array.isArray(TOKENS.trial) ||
  !Array.isArray(TOKENS.pro) ||
  TOKENS.free.length < 15 ||
  TOKENS.trial.length < 5 ||
  TOKENS.pro.length < 5
) {
  throw new Error("tokens.json must contain >= 15 free, >= 5 trial, and >= 5 pro accounts.");
}

export function getFreeUser(idx) {
  return TOKENS.free[Math.abs(idx) % TOKENS.free.length];
}

export function getTrialUser(idx) {
  return TOKENS.trial[Math.abs(idx) % TOKENS.trial.length];
}

export function getProUser(idx) {
  return TOKENS.pro[Math.abs(idx) % TOKENS.pro.length];
}

export function bearerHeaders(jwt, extra = {}) {
  return Object.assign(
    {
      Authorization: `Bearer ${jwt}`,
      apikey: ANON_KEY,
      "Content-Type": "application/json",
    },
    extra,
  );
}

export function restHeaders(jwt, extra = {}) {
  return Object.assign(
    {
      Authorization: `Bearer ${jwt}`,
      apikey: ANON_KEY,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    extra,
  );
}

export function adminRestHeaders(extra = {}) {
  return Object.assign(
    {
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      apikey: SERVICE_ROLE_KEY,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    extra,
  );
}
