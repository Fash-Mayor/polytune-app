import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ENV_PATH = path.join(ROOT, ".env.stress");
const TOKENS_PATH = path.join(__dirname, "tokens.json");

function loadEnvFile(filePath) {
  const env = {};
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    env[line.slice(0, eqIdx).trim()] = line.slice(eqIdx + 1).trim();
  }
  return env;
}

const env = loadEnvFile(ENV_PATH);
const SUPABASE_URL = env.STAGING_SUPABASE_URL;
const SERVICE_ROLE_KEY = env.STAGING_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  throw new Error("Missing STAGING_SUPABASE_URL or STAGING_SERVICE_ROLE_KEY in load-tests/.env.stress");
}
if (SUPABASE_URL.includes("ygsgbihhzmyrnqmxdfdv")) {
  throw new Error("ABORTED: STAGING_SUPABASE_URL points to Production (LyricsMine).");
}
if (!SUPABASE_URL.includes("ashqryqxzodvqnawykop") && !SUPABASE_URL.includes("127.0.0.1")) {
  throw new Error(`ABORTED: Unexpected target URL ${SUPABASE_URL}`);
}

const tokens = JSON.parse(fs.readFileSync(TOKENS_PATH, "utf8"));
const allUsers = [...tokens.free, ...tokens.trial, ...tokens.pro];
const userIds = allUsers.map((u) => u.userId);
const inList = `(${userIds.join(",")})`;

const headers = {
  apikey: SERVICE_ROLE_KEY,
  Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
  "Content-Type": "application/json",
  Prefer: "return=minimal",
};

const USER_TABLES = [
  "deep_dive_usage",
  "song_lesson_usage",
  "pronunciation_usage",
  "lyrics_upload_usage",
  "translation_usage",
  "user_vocabulary",
  "user_learning_stats",
];

async function deleteByColumn(table, col) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${col}=in.${inList}`, {
    method: "DELETE",
    headers,
  });
  if (!res.ok) {
    throw new Error(`DELETE ${table} (${col}) failed (${res.status}): ${await res.text()}`);
  }
}

async function restoreSubscribers() {
  const nowMs = Date.now();
  const rows = [
    ...tokens.free.map((u) => ({
      user_id: u.userId,
      is_pro: false,
      entitlement: null,
      expires_at: null,
      trial_started_at: null,
      trial_ends_at: null,
      updated_at: new Date(nowMs).toISOString(),
      last_event_timestamp_ms: 0,
      last_event_id: null,
    })),
    ...tokens.trial.map((u) => ({
      user_id: u.userId,
      is_pro: false,
      entitlement: null,
      expires_at: null,
      trial_started_at: new Date(nowMs - 3600_000).toISOString(),
      trial_ends_at: new Date(nowMs + 3 * 86400_000).toISOString(),
      updated_at: new Date(nowMs).toISOString(),
      last_event_timestamp_ms: 0,
      last_event_id: null,
    })),
    ...tokens.pro.map((u) => ({
      user_id: u.userId,
      is_pro: true,
      entitlement: "encore",
      expires_at: new Date(nowMs + 365 * 86400_000).toISOString(),
      trial_started_at: null,
      trial_ends_at: null,
      updated_at: new Date(nowMs).toISOString(),
      last_event_timestamp_ms: nowMs,
      last_event_id: null,
    })),
  ];

  const res = await fetch(`${SUPABASE_URL}/rest/v1/subscribers?on_conflict=user_id`, {
    method: "POST",
    headers: {
      ...headers,
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify(rows),
  });
  if (!res.ok) {
    throw new Error(`restore subscribers failed (${res.status}): ${await res.text()}`);
  }
}

async function main() {
  for (const table of USER_TABLES) {
    await deleteByColumn(table, "user_id");
  }
  await deleteByColumn("trial_claims", "first_user_id");
  await restoreSubscribers();
  console.log(
    `Reset ${USER_TABLES.length} tables + trial_claims + subscribers cleanly for ${userIds.length} lt_* synthetic users.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
