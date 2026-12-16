import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOKENS_PATH = path.join(__dirname, "tokens.json");
const ENV_PATH = path.resolve(__dirname, "..", ".env.stress");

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
const tokens = JSON.parse(fs.readFileSync(TOKENS_PATH, "utf8"));
const proUser = tokens.pro[0];
const fnUrl = env.STAGING_FUNCTIONS_URL;
const anonKey = env.STAGING_ANON_KEY;
const loadTestSecret = env.LOAD_TEST_SECRET;
const runId = `s02_${Date.now()}`;

if (!fnUrl.includes("ashqryqxzodvqnawykop")) {
  throw new Error(`ABORT: expected staging functions URL, got ${fnUrl}`);
}

const authHeaders = {
  Authorization: `Bearer ${proUser.jwt}`,
  apikey: anonKey,
  "Content-Type": "application/json",
};

// Small valid ~512-byte base64 payload (clean ASCII base64)
const tinyAudioBase64 = Buffer.from("polytune-s02-mock-audio-fixture-".repeat(16)).toString("base64");

async function testFetchLyrics() {
  const res = await fetch(`${fnUrl}/fetch-lyrics`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      trackTitle: `Tokyo Mock ${runId}`,
      artistName: "PolyTune Staging",
      targetLanguage: "es",
    }),
  });
  const text = await res.text();
  if (res.status !== 200) {
    throw new Error(`fetch-lyrics status=${res.status} body=${text.slice(0, 300)}`);
  }
  const hasMeta = text.includes('"type":"meta"') || text.includes('"meta"');
  const hasDone = text.includes('"done":true');
  const hasMockTag = text.includes("[Mock ES]");
  if (!hasDone || !hasMockTag) {
    throw new Error(`fetch-lyrics unexpected SSE: hasMeta=${hasMeta}, hasDone=${hasDone}, hasMockTag=${hasMockTag}, sample=${text.slice(0, 300)}`);
  }
  console.log(`[PASS] fetch-lyrics: status=${res.status}, hasMeta=${hasMeta}, hasDone=${hasDone}, hasMockTag=${hasMockTag}`);
}

async function testExplainLyric() {
  const res = await fetch(`${fnUrl}/explain-lyric`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      trackTitle: `Tokyo Mock ${runId}`,
      artistName: "PolyTune Staging",
      originalLine: `東京の夜に光る電車 ${runId}`,
      targetLanguage: "en",
      learnerLevel: "intermediate",
    }),
  });
  const data = await res.json();
  if (res.status !== 200 || data.model !== "mock-gemini-2.5-flash" || !data.explanation?.tokens?.length) {
    throw new Error(`explain-lyric failed: status=${res.status} body=${JSON.stringify(data).slice(0, 300)}`);
  }
  console.log(`[PASS] explain-lyric: status=${res.status}, cached=${data.cached}, model=${data.model}, tokens=${data.explanation.tokens.length}`);
}

async function testSongLesson() {
  const res = await fetch(`${fnUrl}/song-lesson`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      trackTitle: `Tokyo Mock ${runId}`,
      artistName: "PolyTune Staging",
      targetLanguage: "en",
      learnerLevel: "intermediate",
      lyricsLines: [
        "東京の夜に光る電車",
        "窓の外を流れる光",
        "静かなホームに風が吹く",
        "君の名前をそっと呼ぶ",
        "終電のベルが鳴り響く",
        "明日の朝へ続いていく",
      ],
    }),
  });
  const data = await res.json();
  if (res.status !== 200 || data.model !== "mock-gemini-2.5-flash" || (data.lesson?.quiz?.length ?? 0) < 4) {
    throw new Error(`song-lesson failed: status=${res.status} body=${JSON.stringify(data).slice(0, 300)}`);
  }
  console.log(`[PASS] song-lesson: status=${res.status}, cached=${data.cached}, model=${data.model}, quiz=${data.lesson.quiz.length}`);
}

async function testScorePronunciation() {
  const res = await fetch(`${fnUrl}/score-pronunciation`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      expectedText: "東京の夜に光る電車",
      targetLanguage: "en",
      mimeType: "audio/mp4",
      audioBase64: tinyAudioBase64,
      durationMs: 2500,
    }),
  });
  const data = await res.json();
  if (res.status !== 200 || data.result?.overallScore !== 86 || data.result?.heardSpeech !== true) {
    throw new Error(`score-pronunciation failed: status=${res.status} body=${JSON.stringify(data).slice(0, 300)}`);
  }
  console.log(`[PASS] score-pronunciation: status=${res.status}, overallScore=${data.result.overallScore}, words=${data.result.words.length}`);
}

async function testUploadLyrics() {
  const res = await fetch(`${fnUrl}/upload-lyrics`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      trackTitle: `Upload Mock ${runId}`,
      artistName: "PolyTune Staging",
      original: [
        "東京の夜に光る電車",
        "窓の外を流れる光",
        "静かなホームに風が吹く",
        "君の名前をそっと呼ぶ",
      ].join("\n"),
    }),
  });
  const data = await res.json();
  if (res.status !== 200 || data.success !== true || (data.lineCount ?? 0) < 1) {
    throw new Error(`upload-lyrics failed: status=${res.status} body=${JSON.stringify(data).slice(0, 300)}`);
  }
  console.log(`[PASS] upload-lyrics: status=${res.status}, success=${data.success}, lineCount=${data.lineCount}`);
}

async function testChaosDown() {
  const freeUser = tokens.free[0];
  const res = await fetch(`${fnUrl}/explain-lyric`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${freeUser.jwt}`,
      apikey: anonKey,
      "Content-Type": "application/json",
      "x-loadtest-secret": loadTestSecret,
      "x-loadtest-chaos": "gemini_all_down",
    },
    body: JSON.stringify({
      trackTitle: `Chaos Mock ${runId}`,
      artistName: "PolyTune Staging",
      originalLine: `Chaos line ${runId}`,
      targetLanguage: "en",
    }),
  });
  const data = await res.json();
  if (res.status < 500 || res.status >= 600) {
    throw new Error(`chaos gemini_all_down expected 5xx, got status=${res.status} body=${JSON.stringify(data)}`);
  }
  console.log(`[PASS] chaos gemini_all_down: status=${res.status}, error="${data.error}"`);
}

async function main() {
  await testFetchLyrics();
  await testExplainLyric();
  await testSongLesson();
  await testScorePronunciation();
  await testUploadLyrics();
  await testChaosDown();
  console.log(`ALL S-02 CHECKS PASSED (runId=${runId})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
