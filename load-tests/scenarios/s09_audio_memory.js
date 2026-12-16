import { check, sleep } from "k6";
import http from "k6/http";
import { Counter } from "k6/metrics";
import { FUNCTIONS_URL } from "../lib/config.js";
import { bearerHeaders, getProUser } from "../lib/auth.js";
import { buildAudioBase64, MAX_VALID_AUDIO_BASE64, OVERSIZED_AUDIO_BASE64 } from "../lib/payloads.js";

const server500Or546 = new Counter("s09_server_500_or_546");

// ~350 KB payload (> MAX_REQUEST_BODY_BYTES = 300,000) for fast concurrent 413 testing over home Wi-Fi
const OVER_CAP_350KB_BODY = JSON.stringify({
  expectedText: "東京の夜に光る電車",
  targetLanguage: "en",
  mimeType: "audio/mp4",
  audioBase64: buildAudioBase64(350_000),
  durationMs: 4000,
});

// ~1.5 MB payload for multi-x oversized 413 test
const OVERSIZED_15MB_BODY = JSON.stringify({
  expectedText: "東京の夜に光る電車",
  targetLanguage: "en",
  mimeType: "audio/mp4",
  audioBase64: OVERSIZED_AUDIO_BASE64,
  durationMs: 4000,
});

// ~240 KB base64 (~180 KB raw audio — within MAX_BASE64_CHARS=260,000 & MAX_REQUEST_BODY_BYTES=300,000)
const VALID_MAX_BODY = JSON.stringify({
  expectedText: "東京の夜に光る電車",
  targetLanguage: "en",
  mimeType: "audio/mp4",
  audioBase64: MAX_VALID_AUDIO_BASE64,
  durationMs: 9000,
});

export const options = {
  scenarios: {
    oversized_350kb_burst: {
      executor: "per-vu-iterations",
      exec: "oversized350kb",
      vus: 4,
      iterations: 2,
      maxDuration: "60s",
    },
    oversized_15mb_check: {
      executor: "per-vu-iterations",
      exec: "oversized15mb",
      vus: 1,
      iterations: 2,
      startTime: "8s",
      maxDuration: "60s",
    },
    valid_max_audio_concurrency: {
      executor: "constant-vus",
      exec: "validMaxAudio",
      vus: 5,
      duration: "15s",
      startTime: "16s",
    },
  },
  thresholds: {
    checks: ["rate==1.0"],
    s09_server_500_or_546: ["count==0"],
  },
};

function assert413(res, labelPrefix) {
  if (res.status >= 500 || res.status === 546) {
    server500Or546.add(1);
  }
  let body = null;
  try {
    body = res.json();
  } catch {
    body = null;
  }
  check(res, {
    [`${labelPrefix} fast-rejected 413`]: (r) => r.status === 413,
    [`${labelPrefix} code == audio_too_large`]: () => Boolean(body && body.code === "audio_too_large"),
  });
}

export function oversized350kb() {
  const pro = getProUser(__VU - 1);
  const res = http.post(`${FUNCTIONS_URL}/score-pronunciation`, OVER_CAP_350KB_BODY, {
    headers: bearerHeaders(pro.jwt),
    tags: { name: "s09-oversized-350kb" },
  });
  assert413(res, "oversized 350KB");
}

export function oversized15mb() {
  const pro = getProUser(__VU - 1);
  const res = http.post(`${FUNCTIONS_URL}/score-pronunciation`, OVERSIZED_15MB_BODY, {
    headers: bearerHeaders(pro.jwt),
    tags: { name: "s09-oversized-1.5MB" },
  });
  assert413(res, "oversized 1.5MB");
}

export function validMaxAudio() {
  const pro = getProUser(__VU - 1);
  const res = http.post(`${FUNCTIONS_URL}/score-pronunciation`, VALID_MAX_BODY, {
    headers: bearerHeaders(pro.jwt),
    tags: { name: "s09-valid-max" },
  });
  if (res.status >= 500 || res.status === 546) {
    server500Or546.add(1);
  }

  check(res, {
    "valid max audio no 500/546": (r) => r.status < 500 && r.status !== 546,
    "valid max audio expected status": (r) => [200, 402, 409, 429].includes(r.status),
  });

  sleep(0.5);
}
