function parseEnvText(rawText) {
  const env = {};
  for (const rawLine of rawText.split(/\r?\n/)) {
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

const env = parseEnvText(open("../.env.stress"));

export const SUPABASE_URL = env.STAGING_SUPABASE_URL;
export const FUNCTIONS_URL = env.STAGING_FUNCTIONS_URL;
export const ANON_KEY = env.STAGING_ANON_KEY;
export const SERVICE_ROLE_KEY = env.STAGING_SERVICE_ROLE_KEY;
export const REVENUECAT_WEBHOOK_SECRET = env.REVENUECAT_WEBHOOK_SECRET;
export const LOAD_TEST_SECRET = env.LOAD_TEST_SECRET;

if (!SUPABASE_URL || !FUNCTIONS_URL || !ANON_KEY || !SERVICE_ROLE_KEY) {
  throw new Error("Missing required staging keys in load-tests/.env.stress");
}

// Fail-closed Production guard: k6 will abort immediately if pointed anywhere else.
if (SUPABASE_URL.includes("ygsgbihhzmyrnqmxdfdv") || FUNCTIONS_URL.includes("ygsgbihhzmyrnqmxdfdv")) {
  throw new Error("ABORTED: Refusing to run load tests against Production (ygsgbihhzmyrnqmxdfdv).");
}
if (!SUPABASE_URL.includes("ashqryqxzodvqnawykop") && !SUPABASE_URL.includes("127.0.0.1")) {
  throw new Error(`ABORTED: Expected polytune-staging URL, got ${SUPABASE_URL}`);
}

// Seeded ASCII tracks from S-04 (`i % 10 === 3` guarantees ASCII title + `Artist ((i % 1500) + 1)`)
export const CACHED_SONGS = [
  { trackTitle: "Song Title 7503", artistName: "Artist 4", targetLanguage: "en" },
  { trackTitle: "Song Title 1003", artistName: "Artist 1004", targetLanguage: "en" },
  { trackTitle: "Song Title 2503", artistName: "Artist 1004", targetLanguage: "en" },
  { trackTitle: "Song Title 5003", artistName: "Artist 504", targetLanguage: "en" },
  { trackTitle: "Song Title 9003", artistName: "Artist 4", targetLanguage: "en" },
];
