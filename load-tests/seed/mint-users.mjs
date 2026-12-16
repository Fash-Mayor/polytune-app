import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ENV_PATH = path.join(ROOT, ".env.stress");
const OUT_PATH = path.join(__dirname, "tokens.json");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing ${filePath}. Create load-tests/.env.stress first.`);
  }
  const env = {};
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    env[key] = val;
  }
  return env;
}

const env = loadEnvFile(ENV_PATH);
const SUPABASE_URL = env.STAGING_SUPABASE_URL;
const ANON_KEY = env.STAGING_ANON_KEY;
const SERVICE_ROLE_KEY = env.STAGING_SERVICE_ROLE_KEY;
const TEST_PASSWORD = env.STRESS_TEST_PASSWORD || "StressTest!Polytune2026";

if (!SUPABASE_URL || !ANON_KEY || !SERVICE_ROLE_KEY) {
  throw new Error(
    "load-tests/.env.stress must define STAGING_SUPABASE_URL, STAGING_ANON_KEY, and STAGING_SERVICE_ROLE_KEY.",
  );
}

// Fail-closed Production guard: NEVER run synthetic minting against Prod!
if (SUPABASE_URL.includes("ygsgbihhzmyrnqmxdfdv")) {
  throw new Error("ABORTED: STAGING_SUPABASE_URL points to Production (LyricsMine).");
}
if (!SUPABASE_URL.includes("ashqryqxzodvqnawykop") && !SUPABASE_URL.includes("127.0.0.1")) {
  throw new Error(`ABORTED: Unexpected target URL ${SUPABASE_URL}`);
}

const adminHeaders = {
  apikey: SERVICE_ROLE_KEY,
  Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
  "Content-Type": "application/json",
};

async function findUserByEmail(email) {
  // GoTrue admin listUsers supports filter or small pages; paginate cleanly
  for (let page = 1; page <= 10; page++) {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users?page=${page}&per_page=100`, {
      headers: adminHeaders,
    });
    if (!res.ok) {
      throw new Error(`admin/users list failed (${res.status}): ${await res.text()}`);
    }
    const data = await res.json();
    const users = Array.isArray(data?.users) ? data.users : [];
    const found = users.find((u) => (u.email || "").toLowerCase() === email.toLowerCase());
    if (found) return found;
    if (users.length < 100) break;
  }
  return null;
}

async function ensureUser(email) {
  const createRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      email,
      password: TEST_PASSWORD,
      email_confirm: true,
    }),
  });

  if (createRes.ok) {
    const created = await createRes.json();
    return created.id || created.user?.id;
  }

  const existing = await findUserByEmail(email);
  if (!existing) {
    throw new Error(`Could not create or locate user ${email}: ${await createRes.text()}`);
  }

  const updRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${existing.id}`, {
    method: "PUT",
    headers: adminHeaders,
    body: JSON.stringify({
      password: TEST_PASSWORD,
      email_confirm: true,
    }),
  });
  if (!updRes.ok) {
    throw new Error(`Failed updating password for ${email}: ${await updRes.text()}`);
  }
  return existing.id;
}

async function signInUser(email) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: ANON_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password: TEST_PASSWORD }),
  });
  if (!res.ok) {
    throw new Error(`Sign-in failed for ${email} (${res.status}): ${await res.text()}`);
  }
  const data = await res.json();
  return data.access_token;
}

async function upsertSubscribers(rows) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/subscribers?on_conflict=user_id`, {
    method: "POST",
    headers: {
      ...adminHeaders,
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify(rows),
  });
  if (!res.ok) {
    throw new Error(`subscribers upsert failed (${res.status}): ${await res.text()}`);
  }
}

async function main() {
  const specs = [
    ...Array.from({ length: 15 }, (_, i) => ({
      tier: "free",
      email: `lt_free_${i + 1}@stress.polytune.local`,
    })),
    ...Array.from({ length: 5 }, (_, i) => ({
      tier: "trial",
      email: `lt_trial_${i + 1}@stress.polytune.local`,
    })),
    ...Array.from({ length: 5 }, (_, i) => ({
      tier: "pro",
      email: `lt_pro_${i + 1}@stress.polytune.local`,
    })),
  ];

  const pool = {
    generatedAt: new Date().toISOString(),
    targetUrl: SUPABASE_URL,
    free: [],
    trial: [],
    pro: [],
  };
  const subRows = [];
  const nowMs = Date.now();

  for (const spec of specs) {
    const userId = await ensureUser(spec.email);
    const jwt = await signInUser(spec.email);
    pool[spec.tier].push({ userId, email: spec.email, tier: spec.tier, jwt });

    if (spec.tier === "pro") {
      subRows.push({
        user_id: userId,
        is_pro: true,
        entitlement: "encore",
        expires_at: new Date(nowMs + 365 * 86400_000).toISOString(),
        trial_started_at: null,
        trial_ends_at: null,
        updated_at: new Date(nowMs).toISOString(),
        last_event_timestamp_ms: nowMs,
      });
    } else if (spec.tier === "trial") {
      subRows.push({
        user_id: userId,
        is_pro: false,
        entitlement: null,
        expires_at: null,
        trial_started_at: new Date(nowMs - 3600_000).toISOString(),
        trial_ends_at: new Date(nowMs + 3 * 86400_000).toISOString(),
        updated_at: new Date(nowMs).toISOString(),
        last_event_timestamp_ms: 0,
      });
    } else {
      subRows.push({
        user_id: userId,
        is_pro: false,
        entitlement: null,
        expires_at: null,
        trial_started_at: null,
        trial_ends_at: null,
        updated_at: new Date(nowMs).toISOString(),
        last_event_timestamp_ms: 0,
      });
    }
  }

  await upsertSubscribers(subRows);

  // Also ensure none of the 25 synthetic users hit old quotas during fresh smoke/abuse minting?
  // Note: S-08 resets or picks fresh counters cleanly per test user; mint-users keeps quota state untouched.
  fs.writeFileSync(OUT_PATH, JSON.stringify(pool, null, 2), "utf8");
  console.log(
    `Minted tokens.json cleanly: free=${pool.free.length}, trial=${pool.trial.length}, pro=${pool.pro.length}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
