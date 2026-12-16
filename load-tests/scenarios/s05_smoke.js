import checkGroup, { check, group, sleep } from "k6";
import http from "k6/http";
import { CACHED_SONGS, FUNCTIONS_URL, SUPABASE_URL } from "../lib/config.js";
import { bearerHeaders, getFreeUser, getProUser, restHeaders } from "../lib/auth.js";
import { SAMPLE_LYRIC_LINES, SMALL_AUDIO_BASE64 } from "../lib/payloads.js";
import { parseFetchLyricsSse } from "../lib/sse.js";

export const options = {
  vus: 10,
  duration: "35s",
  thresholds: {
    checks: ["rate==1.0"],
    http_req_failed: ["rate==0"],
  },
};

export default function () {
  const pro = getProUser(__VU - 1);
  const free = getFreeUser(__VU - 1);
  const song = CACHED_SONGS[(__VU + __ITER) % CACHED_SONGS.length];

  group("fetch-lyrics cached SSE", () => {
    const res = http.post(
      `${FUNCTIONS_URL}/fetch-lyrics`,
      JSON.stringify({
        trackTitle: song.trackTitle,
        artistName: song.artistName,
        targetLanguage: song.targetLanguage,
      }),
      { headers: bearerHeaders(free.jwt), tags: { name: "fetch-lyrics" } },
    );

    const sse = parseFetchLyricsSse(res.body);
    check(res, {
      "fetch-lyrics status 200": (r) => r.status === 200,
      "fetch-lyrics sse parseErrors==0": () => sse.parseErrors === 0,
      "fetch-lyrics sse hasMeta": () => sse.hasMeta === true,
      "fetch-lyrics sse hasDone": () => sse.hasDone === true,
      "fetch-lyrics sse lineCount>0": () => sse.lineCount > 0,
    });
  });

  group("explain-lyric cached/mock", () => {
    const res = http.post(
      `${FUNCTIONS_URL}/explain-lyric`,
      JSON.stringify({
        trackTitle: "S05 Smoke Shared Track",
        artistName: "PolyTune Smoke",
        originalLine: "東京の夜に光る電車",
        targetLanguage: "en",
        learnerLevel: "intermediate",
      }),
      { headers: bearerHeaders(pro.jwt), tags: { name: "explain-lyric" } },
    );
    let body = null;
    try {
      body = res.json();
    } catch {
      body = null;
    }
    check(res, {
      "explain-lyric status 200": (r) => r.status === 200,
      "explain-lyric valid tokens": () => Boolean(body && body.explanation && body.explanation.tokens && body.explanation.tokens.length >= 1),
    });
  });

  group("song-lesson cached/mock", () => {
    const res = http.post(
      `${FUNCTIONS_URL}/song-lesson`,
      JSON.stringify({
        trackTitle: "S05 Smoke Shared Track",
        artistName: "PolyTune Smoke",
        targetLanguage: "en",
        learnerLevel: "intermediate",
        lyricsLines: SAMPLE_LYRIC_LINES,
      }),
      { headers: bearerHeaders(pro.jwt), tags: { name: "song-lesson" } },
    );
    let body = null;
    try {
      body = res.json();
    } catch {
      body = null;
    }
    check(res, {
      "song-lesson status 200": (r) => r.status === 200,
      "song-lesson valid quiz>=4": () => Boolean(body && body.lesson && body.lesson.quiz && body.lesson.quiz.length >= 4),
    });
  });

  // Dedicated Pro users (VUs 1..5, spacing calls every 3rd iteration) test pronunciation cleanly under 15 RPM
  if (__VU <= 5 && __ITER % 3 === 0) {
    group("score-pronunciation mock", () => {
      const res = http.post(
        `${FUNCTIONS_URL}/score-pronunciation`,
        JSON.stringify({
          expectedText: "東京の夜に光る電車",
          targetLanguage: "en",
          mimeType: "audio/mp4",
          audioBase64: SMALL_AUDIO_BASE64,
          durationMs: 3200,
        }),
        { headers: bearerHeaders(pro.jwt), tags: { name: "score-pronunciation" } },
      );
      let body = null;
      try {
        body = res.json();
      } catch {
        body = null;
      }
      check(res, {
        "score-pronunciation status 200": (r) => r.status === 200,
        "score-pronunciation valid score": () => Boolean(body && body.result && typeof body.result.overallScore === "number"),
      });
    });
  }

  group("PostgREST vocab & stats RLS", () => {
    const readRes = http.get(
      `${SUPABASE_URL}/rest/v1/user_vocabulary?select=id,term,updated_at&user_id=eq.${free.userId}&order=created_at.desc,id.desc&limit=50`,
      { headers: restHeaders(free.jwt), tags: { name: "rest-vocab-read" } },
    );
    check(readRes, {
      "rest vocab read 200": (r) => r.status === 200,
    });

    const statsRes = http.post(
      `${SUPABASE_URL}/rest/v1/user_learning_stats?on_conflict=user_id`,
      JSON.stringify([
        {
          user_id: free.userId,
          current_streak: 1,
          longest_streak: 1,
          total_reviews: __ITER + 1,
          today_reviews: 1,
          learner_level: "beginner",
          updated_at: new Date().toISOString(),
        },
      ]),
      {
        headers: restHeaders(free.jwt, { Prefer: "resolution=merge-duplicates,return=minimal" }),
        tags: { name: "rest-stats-upsert" },
      },
    );
    check(statsRes, {
      "rest stats upsert 2xx": (r) => r.status >= 200 && r.status < 300,
    });
  });

  sleep(1.5);
}
