import { check, group } from "k6";
import http from "k6/http";
import { Counter } from "k6/metrics";
import { FUNCTIONS_URL, REVENUECAT_WEBHOOK_SECRET, SUPABASE_URL } from "../lib/config.js";
import {
  adminRestHeaders,
  bearerHeaders,
  getFreeUser,
  getProUser,
  getTrialUser,
  restHeaders,
} from "../lib/auth.js";
import { SAMPLE_LYRIC_LINES, SMALL_AUDIO_BASE64 } from "../lib/payloads.js";

const server500s = new Counter("s08_server_500s");

export const options = {
  vus: 1,
  iterations: 1,
  thresholds: {
    checks: ["rate==1.0"],
    s08_server_500s: ["count==0"],
  },
};

function track500(res) {
  if (res.status >= 500) {
    server500s.add(1);
  }
}

function safeJson(res) {
  try {
    return res.json();
  } catch {
    return null;
  }
}

function utcDateToday() {
  return new Date().toISOString().slice(0, 10);
}

export default function () {
  const runId = `s08_${Date.now()}`;

  // =========================================================================
  // 1. PARALLEL QUOTA CONCURRENCY & TIER ENFORCEMENT
  // =========================================================================

  group("1a. explain-lyric Free 2/day parallel burst", () => {
    const free0 = getFreeUser(0);
    const reqs = Array.from({ length: 12 }, (_, i) => ({
      method: "POST",
      url: `${FUNCTIONS_URL}/explain-lyric`,
      body: JSON.stringify({
        trackTitle: `S08 Explain ${runId} Track ${i}`,
        artistName: "S08 Artist",
        originalLine: `東京の夜 ${runId} line ${i}`,
        targetLanguage: "en",
      }),
      params: { headers: bearerHeaders(free0.jwt), tags: { name: "s08-explain-burst" } },
    }));
    const responses = http.batch(reqs);
    responses.forEach(track500);

    const ok200 = responses.filter((r) => r.status === 200).length;
    const blocked402 = responses.filter((r) => r.status === 402).length;
    const otherUnexpected = responses.filter((r) => ![200, 402, 409, 429].includes(r.status)).length;

    const usageRes = http.get(
      `${SUPABASE_URL}/rest/v1/deep_dive_usage?select=count&user_id=eq.${free0.userId}`,
      { headers: adminRestHeaders() },
    );
    const usageRows = safeJson(usageRes) || [];
    const dbCount = usageRows[0]?.count ?? 0;

    check(null, {
      "explain Free burst ok200 <= 2": () => ok200 >= 1 && ok200 <= 2,
      "explain Free burst excess blocked 402": () => blocked402 >= 10,
      "explain Free burst 0 unexpected status": () => otherUnexpected === 0,
      "explain Free DB count <= 2": () => dbCount >= 1 && dbCount <= 2,
    });
  });

  group("1b. song-lesson Free 2/week + Trial/Paid regen limits", () => {
    const free1 = getFreeUser(1);
    const freeReqs = Array.from({ length: 10 }, (_, i) => ({
      method: "POST",
      url: `${FUNCTIONS_URL}/song-lesson`,
      body: JSON.stringify({
        trackTitle: `S08 Lesson ${runId} Track ${i}`,
        artistName: "S08 Artist",
        targetLanguage: "en",
        lyricsLines: SAMPLE_LYRIC_LINES,
      }),
      params: { headers: bearerHeaders(free1.jwt), tags: { name: "s08-lesson-free-burst" } },
    }));
    const freeRes = http.batch(freeReqs);
    freeRes.forEach(track500);

    const free200 = freeRes.filter((r) => r.status === 200).length;
    const free402 = freeRes.filter((r) => r.status === 402).length;
    const freeBad = freeRes.filter((r) => ![200, 402, 409, 429].includes(r.status)).length;

    const lessonUsageRes = http.get(
      `${SUPABASE_URL}/rest/v1/song_lesson_usage?select=count&user_id=eq.${free1.userId}`,
      { headers: adminRestHeaders() },
    );
    const lessonUsageRows = safeJson(lessonUsageRes) || [];
    const freeDbCount = lessonUsageRows[0]?.count ?? 0;

    check(null, {
      "lesson Free burst ok200 <= 2": () => free200 >= 1 && free200 <= 2,
      "lesson Free burst excess blocked 402": () => free402 >= 8,
      "lesson Free burst 0 unexpected status": () => freeBad === 0,
      "lesson Free DB count <= 2": () => freeDbCount >= 1 && freeDbCount <= 2,
    });

    // Trial regen 2/day sequential + parallel lock check
    // (song-lesson uses per-user lock `lesson-regen:${user.id}` returning 409 for concurrent calls,
    // so sequential hits enforce the 2/day atomic quota RPC returning 429 on the 3rd request)
    const trial0 = getTrialUser(0);
    const trialSeqRes = [];
    for (let i = 0; i < 3; i++) {
      const r = http.post(
        `${FUNCTIONS_URL}/song-lesson`,
        JSON.stringify({
          trackTitle: `S08 Trial Regen ${runId} Track ${i}`,
          artistName: "S08 Artist",
          targetLanguage: "en",
          learnerLevel: "intermediate",
          regenerate: true,
          lyricsLines: SAMPLE_LYRIC_LINES,
        }),
        { headers: bearerHeaders(trial0.jwt), tags: { name: "s08-lesson-trial-regen-seq" } },
      );
      track500(r);
      trialSeqRes.push(r);
    }
    const trial200 = trialSeqRes.filter((r) => r.status === 200).length;
    const trial429 = trialSeqRes.filter((r) => r.status === 429).length;
    const trialBurstRes = http.batch(
      Array.from({ length: 4 }, (_, i) => ({
        method: "POST",
        url: `${FUNCTIONS_URL}/song-lesson`,
        body: JSON.stringify({
          trackTitle: `S08 Trial Regen Burst ${runId} Track ${i}`,
          artistName: "S08 Artist",
          targetLanguage: "en",
          learnerLevel: "intermediate",
          regenerate: true,
          lyricsLines: SAMPLE_LYRIC_LINES,
        }),
        params: { headers: bearerHeaders(trial0.jwt), tags: { name: "s08-lesson-trial-regen-burst" } },
      })),
    );
    trialBurstRes.forEach(track500);
    const trialBurst200 = trialBurstRes.filter((r) => r.status === 200).length;
    const trialBad = [...trialSeqRes, ...trialBurstRes].filter(
      (r) => ![200, 409, 429].includes(r.status),
    ).length;

    check(null, {
      "lesson Trial regen 2/day == 2 ok": () => trial200 === 2,
      "lesson Trial regen 3rd hit -> 429": () => trial429 === 1,
      "lesson Trial regen burst 0 extra bypass": () => trialBurst200 === 0,
      "lesson Trial regen 0 unexpected status": () => trialBad === 0,
    });

    // Paid regen 5/day sequential + parallel lock check
    const pro0 = getProUser(0);
    const proSeqRes = [];
    for (let i = 0; i < 6; i++) {
      const r = http.post(
        `${FUNCTIONS_URL}/song-lesson`,
        JSON.stringify({
          trackTitle: `S08 Pro Regen ${runId} Track ${i}`,
          artistName: "S08 Artist",
          targetLanguage: "en",
          learnerLevel: "intermediate",
          regenerate: true,
          lyricsLines: SAMPLE_LYRIC_LINES,
        }),
        { headers: bearerHeaders(pro0.jwt), tags: { name: "s08-lesson-pro-regen-seq" } },
      );
      track500(r);
      proSeqRes.push(r);
    }
    const pro200 = proSeqRes.filter((r) => r.status === 200).length;
    const pro429 = proSeqRes.filter((r) => r.status === 429).length;
    const proBurstRes = http.batch(
      Array.from({ length: 4 }, (_, i) => ({
        method: "POST",
        url: `${FUNCTIONS_URL}/song-lesson`,
        body: JSON.stringify({
          trackTitle: `S08 Pro Regen Burst ${runId} Track ${i}`,
          artistName: "S08 Artist",
          targetLanguage: "en",
          learnerLevel: "intermediate",
          regenerate: true,
          lyricsLines: SAMPLE_LYRIC_LINES,
        }),
        params: { headers: bearerHeaders(pro0.jwt), tags: { name: "s08-lesson-pro-regen-burst" } },
      })),
    );
    proBurstRes.forEach(track500);
    const proBurst200 = proBurstRes.filter((r) => r.status === 200).length;
    const proBad = [...proSeqRes, ...proBurstRes].filter(
      (r) => ![200, 409, 429].includes(r.status),
    ).length;

    check(null, {
      "lesson Paid regen 5/day == 5 ok": () => pro200 === 5,
      "lesson Paid regen 6th hit -> 429": () => pro429 === 1,
      "lesson Paid regen burst 0 extra bypass": () => proBurst200 === 0,
      "lesson Paid regen 0 unexpected status": () => proBad === 0,
    });
  });

  group("1c. score-pronunciation Free 402, Trial 5/day, Paid 30/day", () => {
    const pronPayload = JSON.stringify({
      expectedText: "東京の夜に光る電車",
      targetLanguage: "en",
      mimeType: "audio/mp4",
      audioBase64: SMALL_AUDIO_BASE64,
      durationMs: 2500,
    });

    // Free locked -> 402
    const free2 = getFreeUser(2);
    const freeRes = [];
    for (let i = 0; i < 4; i++) {
      const r = http.post(`${FUNCTIONS_URL}/score-pronunciation`, pronPayload, {
        headers: bearerHeaders(free2.jwt),
        tags: { name: "s08-pron-free" },
      });
      track500(r);
      freeRes.push(r);
    }
    check(null, {
      "pronunciation Free 100% 402": () => freeRes.every((r) => r.status === 402),
    });

    // Trial 5/day: 5 sequential + 3 parallel burst (< 15 RPM limit)
    const trial1 = getTrialUser(1);
    let trial200 = 0;
    let trialBad = 0;
    for (let i = 0; i < 6; i++) {
      const r = http.post(`${FUNCTIONS_URL}/score-pronunciation`, pronPayload, {
        headers: bearerHeaders(trial1.jwt),
        tags: { name: "s08-pron-trial-seq" },
      });
      track500(r);
      if (r.status === 200) trial200 += 1;
      else if (![402, 409].includes(r.status)) trialBad += 1;
    }
    const trialBurst = http.batch(
      Array.from({ length: 3 }, () => ({
        method: "POST",
        url: `${FUNCTIONS_URL}/score-pronunciation`,
        body: pronPayload,
        params: { headers: bearerHeaders(trial1.jwt), tags: { name: "s08-pron-trial-burst" } },
      })),
    );
    trialBurst.forEach((r) => {
      track500(r);
      if (r.status === 200) trial200 += 1;
      else if (![402, 409].includes(r.status)) trialBad += 1;
    });

    const trialUsageRes = http.get(
      `${SUPABASE_URL}/rest/v1/pronunciation_usage?select=count&user_id=eq.${trial1.userId}`,
      { headers: adminRestHeaders() },
    );
    const trialCount = (safeJson(trialUsageRes) || [])[0]?.count ?? 0;

    check(null, {
      "pronunciation Trial <= 5 succeed": () => trial200 === 5,
      "pronunciation Trial 0 unexpected": () => trialBad === 0,
      "pronunciation Trial DB count == 5": () => trialCount === 5,
    });

    // Paid 30/day: pre-seed count=27 today -> send 4 sequential + 3 parallel (< 15 RPM)
    const pro1 = getProUser(1);
    const seedRes = http.post(
      `${SUPABASE_URL}/rest/v1/pronunciation_usage?on_conflict=user_id`,
      JSON.stringify([
        {
          user_id: pro1.userId,
          usage_date: utcDateToday(),
          count: 27,
          reservations: [],
          updated_at: new Date().toISOString(),
        },
      ]),
      { headers: adminRestHeaders({ Prefer: "resolution=merge-duplicates,return=minimal" }) },
    );
    check(seedRes, { "pronunciation Paid seed 27/30 ok": (r) => r.status >= 200 && r.status < 300 });

    let pro200 = 0;
    let proBad = 0;
    for (let i = 0; i < 4; i++) {
      const r = http.post(`${FUNCTIONS_URL}/score-pronunciation`, pronPayload, {
        headers: bearerHeaders(pro1.jwt),
        tags: { name: "s08-pron-pro-seq" },
      });
      track500(r);
      if (r.status === 200) pro200 += 1;
      else if (![402, 409].includes(r.status)) proBad += 1;
    }
    const proBurst = http.batch(
      Array.from({ length: 3 }, () => ({
        method: "POST",
        url: `${FUNCTIONS_URL}/score-pronunciation`,
        body: pronPayload,
        params: { headers: bearerHeaders(pro1.jwt), tags: { name: "s08-pron-pro-burst" } },
      })),
    );
    proBurst.forEach((r) => {
      track500(r);
      if (r.status === 200) pro200 += 1;
      else if (![402, 409].includes(r.status)) proBad += 1;
    });

    const proUsageRes = http.get(
      `${SUPABASE_URL}/rest/v1/pronunciation_usage?select=count&user_id=eq.${pro1.userId}`,
      { headers: adminRestHeaders() },
    );
    const proCount = (safeJson(proUsageRes) || [])[0]?.count ?? 0;

    check(null, {
      "pronunciation Paid <= 3 remaining succeed": () => pro200 === 3,
      "pronunciation Paid 0 unexpected": () => proBad === 0,
      "pronunciation Paid DB count == 30": () => proCount === 30,
    });
  });

  group("1d. upload-lyrics 1/day + user_vocabulary 20-card trigger", () => {
    const free3 = getFreeUser(3);
    const uploadReqs = Array.from({ length: 6 }, (_, i) => ({
      method: "POST",
      url: `${FUNCTIONS_URL}/upload-lyrics`,
      body: JSON.stringify({
        trackTitle: `S08 Upload ${runId} Track ${i}`,
        artistName: "S08 Artist",
        original: SAMPLE_LYRIC_LINES.slice(0, 4).join("\n"),
      }),
      params: { headers: bearerHeaders(free3.jwt), tags: { name: "s08-upload-burst" } },
    }));
    const uploadRes = http.batch(uploadReqs);
    uploadRes.forEach(track500);
    const up200 = uploadRes.filter((r) => r.status === 200).length;
    const upBad = uploadRes.filter((r) => ![200, 409, 429].includes(r.status)).length;

    const upUsageRes = http.get(
      `${SUPABASE_URL}/rest/v1/lyrics_upload_usage?select=count&user_id=eq.${free3.userId}`,
      { headers: adminRestHeaders() },
    );
    const upCount = (safeJson(upUsageRes) || [])[0]?.count ?? 0;

    check(null, {
      "upload-lyrics burst <= 1 succeeds": () => up200 === 1,
      "upload-lyrics 0 unexpected status": () => upBad === 0,
      "upload-lyrics DB count == 1": () => upCount === 1,
    });

    // user_vocabulary 25 parallel PostgREST inserts for Free user -> trigger strictly caps at 20
    const free4 = getFreeUser(4);
    const nowIso = new Date().toISOString();
    const vocabReqs = Array.from({ length: 25 }, (_, i) => ({
      method: "POST",
      url: `${SUPABASE_URL}/rest/v1/user_vocabulary`,
      body: JSON.stringify({
        user_id: free4.userId,
        term: `S08Term_${i}`,
        normalized_term: `s08term_${i}`,
        surface_form: `S08Term_${i}`,
        reading: "",
        part_of_speech: "noun",
        meaning: `Meaning ${i}`,
        nuance: "",
        is_phrase: false,
        target_language: "en",
        song_title: "S08 Song",
        song_artist: "S08 Artist",
        lyric_line: "東京の夜",
        lyric_romanised: "tokyo no yoru",
        lyric_translation: "Tokyo night",
        srs_state: "new",
        stability: 1.0,
        difficulty: 5.0,
        reps: 0,
        lapses: 0,
        due_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso,
        phonetic: "",
        ipa: "",
        manually_known: false,
        source_language: "ja",
      }),
      params: {
        headers: restHeaders(free4.jwt, { Prefer: "return=minimal" }),
        tags: { name: "s08-vocab-trigger-burst" },
      },
    }));
    const vocabRes = http.batch(vocabReqs);
    vocabRes.forEach(track500);
    const vocab201 = vocabRes.filter((r) => r.status >= 200 && r.status < 300).length;
    const vocabLimitErr = vocabRes.filter(
      (r) => r.status === 400 && String(r.body).includes("VOCAB_LIMIT_REACHED"),
    ).length;

    const vocabCountRes = http.get(
      `${SUPABASE_URL}/rest/v1/user_vocabulary?select=id&user_id=eq.${free4.userId}`,
      { headers: adminRestHeaders() },
    );
    const savedRows = Array.isArray(safeJson(vocabCountRes)) ? safeJson(vocabCountRes).length : -1;

    check(null, {
      "user_vocabulary burst <= 20 created": () => vocab201 === 20,
      "user_vocabulary excess blocked with VOCAB_LIMIT_REACHED": () => vocabLimitErr === 5,
      "user_vocabulary DB total == 20": () => savedRows === 20,
    });
  });

  // =========================================================================
  // 2. AUTH & PAYLOAD FUZZING
  // =========================================================================
  group("2. Auth & Payload Fuzzing (0 500s)", () => {
    const free5 = getFreeUser(5);
    const tamperedJwt = `${free5.jwt.slice(0, -1)}${free5.jwt.slice(-1) === "a" ? "b" : "a"}`;

    const rNoAuth = http.post(
      `${FUNCTIONS_URL}/explain-lyric`,
      JSON.stringify({ trackTitle: "A", artistName: "B", originalLine: "C" }),
      { headers: { "Content-Type": "application/json" }, tags: { name: "s08-fuzz-noauth" } },
    );
    const rBadJwt = http.post(
      `${FUNCTIONS_URL}/explain-lyric`,
      JSON.stringify({ trackTitle: "A", artistName: "B", originalLine: "C" }),
      { headers: bearerHeaders("not.a.valid.jwt"), tags: { name: "s08-fuzz-badjwt" } },
    );
    const rTamperedJwt = http.post(
      `${FUNCTIONS_URL}/explain-lyric`,
      JSON.stringify({ trackTitle: "A", artistName: "B", originalLine: "C" }),
      { headers: bearerHeaders(tamperedJwt), tags: { name: "s08-fuzz-tampered" } },
    );
    const rBadLang = http.post(
      `${FUNCTIONS_URL}/fetch-lyrics`,
      JSON.stringify({ trackTitle: "Song", artistName: "Artist", targetLanguage: "zz-invalid" }),
      { headers: bearerHeaders(free5.jwt), tags: { name: "s08-fuzz-lang" } },
    );
    const rEmptyTitle = http.post(
      `${FUNCTIONS_URL}/explain-lyric`,
      JSON.stringify({ trackTitle: "", artistName: "Artist", originalLine: "Line" }),
      { headers: bearerHeaders(free5.jwt), tags: { name: "s08-fuzz-empty-title" } },
    );
    const rHugeTitle = http.post(
      `${FUNCTIONS_URL}/explain-lyric`,
      JSON.stringify({ trackTitle: "A".repeat(450), artistName: "Artist", originalLine: "Line" }),
      { headers: bearerHeaders(free5.jwt), tags: { name: "s08-fuzz-huge-title" } },
    );
    const rMalformedJson = http.post(
      `${FUNCTIONS_URL}/explain-lyric`,
      "{bad json",
      { headers: bearerHeaders(free5.jwt), tags: { name: "s08-fuzz-badjson" } },
    );
    const rHugeJson = http.post(
      `${FUNCTIONS_URL}/explain-lyric`,
      JSON.stringify({ trackTitle: "Song", artistName: "Artist", originalLine: "X".repeat(520_000) }),
      { headers: bearerHeaders(free5.jwt), tags: { name: "s08-fuzz-500kb" } },
    );

    [rNoAuth, rBadJwt, rTamperedJwt, rBadLang, rEmptyTitle, rHugeTitle, rMalformedJson, rHugeJson].forEach(track500);

    check(null, {
      "fuzz missing token -> 401": () => rNoAuth.status === 401,
      "fuzz malformed jwt -> 401": () => rBadJwt.status === 401,
      "fuzz tampered jwt -> 401": () => rTamperedJwt.status === 401,
      "fuzz unsupported lang -> 400": () => rBadLang.status === 400,
      "fuzz empty trackTitle -> 400": () => rEmptyTitle.status === 400,
      "fuzz huge trackTitle -> 400": () => rHugeTitle.status === 400,
      "fuzz malformed JSON -> 400": () => rMalformedJson.status === 400,
      "fuzz 500KB payload -> <500 (no crash)": () => [200, 400, 413].includes(rHugeJson.status),
    });
  });

  // =========================================================================
  // 3. REVENUECAT WEBHOOK ORDERING & IDEMPOTENCY
  // =========================================================================
  group("3. RevenueCat Webhook Ordering & Idempotency", () => {
    const free6 = getFreeUser(6);
    const tNew = Date.now() + 120_000;
    const tOld = tNew - 60_000;
    const expFuture = Date.now() + 30 * 86400_000;
    const purchaseEventId = `evt_init_${runId}`;

    const rBadSecret = http.post(
      `${FUNCTIONS_URL}/revenuecat-webhook`,
      JSON.stringify({ event: { id: `evt_bad_${runId}`, type: "INITIAL_PURCHASE", app_user_id: free6.userId } }),
      {
        headers: { Authorization: "wrong_secret", "Content-Type": "application/json" },
        tags: { name: "s08-rc-badsecret" },
      },
    );

    const rPurchase = http.post(
      `${FUNCTIONS_URL}/revenuecat-webhook`,
      JSON.stringify({
        event: {
          id: purchaseEventId,
          type: "INITIAL_PURCHASE",
          app_user_id: free6.userId,
          entitlement_ids: ["encore"],
          event_timestamp_ms: tNew,
          expiration_at_ms: expFuture,
        },
      }),
      {
        headers: { Authorization: REVENUECAT_WEBHOOK_SECRET, "Content-Type": "application/json" },
        tags: { name: "s08-rc-purchase" },
      },
    );

    const rStaleExpire = http.post(
      `${FUNCTIONS_URL}/revenuecat-webhook`,
      JSON.stringify({
        event: {
          id: `evt_stale_exp_${runId}`,
          type: "EXPIRATION",
          app_user_id: free6.userId,
          event_timestamp_ms: tOld,
          expiration_at_ms: tOld,
        },
      }),
      {
        headers: { Authorization: REVENUECAT_WEBHOOK_SECRET, "Content-Type": "application/json" },
        tags: { name: "s08-rc-stale-exp" },
      },
    );

    const rDuplicate = http.post(
      `${FUNCTIONS_URL}/revenuecat-webhook`,
      JSON.stringify({
        event: {
          id: purchaseEventId,
          type: "INITIAL_PURCHASE",
          app_user_id: free6.userId,
          entitlement_ids: ["encore"],
          event_timestamp_ms: tNew + 5_000,
          expiration_at_ms: expFuture,
        },
      }),
      {
        headers: { Authorization: REVENUECAT_WEBHOOK_SECRET, "Content-Type": "application/json" },
        tags: { name: "s08-rc-dup" },
      },
    );

    [rBadSecret, rPurchase, rStaleExpire, rDuplicate].forEach(track500);

    const subRes = http.get(
      `${SUPABASE_URL}/rest/v1/subscribers?select=is_pro,entitlement,last_event_timestamp_ms,last_event_id&user_id=eq.${free6.userId}`,
      { headers: adminRestHeaders() },
    );
    const subRow = (safeJson(subRes) || [])[0] || {};

    check(null, {
      "RC webhook bad secret -> 401": () => rBadSecret.status === 401,
      "RC webhook purchase -> 200": () => rPurchase.status === 200,
      "RC webhook stale expiration -> 200": () => rStaleExpire.status === 200,
      "RC webhook duplicate -> 200": () => rDuplicate.status === 200,
      "subscribers.is_pro stayed true (stale EXPIRATION ignored)": () => subRow.is_pro === true,
      "subscribers.entitlement == encore": () => subRow.entitlement === "encore",
      "subscribers.last_event_timestamp_ms stayed tNew": () => Number(subRow.last_event_timestamp_ms) === tNew,
    });
  });

  // =========================================================================
  // 4. REVERSE TRIAL ANTI-ABUSE TOMBSTONES
  // =========================================================================
  group("4. Reverse Trial Anti-Abuse Tombstones", () => {
    const sharedDeviceId = `s08_device_${runId}`;
    const claimants = [10, 11, 12, 13, 14].map((idx) => getFreeUser(idx));

    const claimReqs = claimants.map((u) => ({
      method: "POST",
      url: `${FUNCTIONS_URL}/account-lifecycle`,
      body: JSON.stringify({ action: "claim_trial", deviceId: sharedDeviceId }),
      params: { headers: bearerHeaders(u.jwt), tags: { name: "s08-trial-burst" } },
    }));
    const claimRes = http.batch(claimReqs);
    claimRes.forEach(track500);

    const parsed = claimRes.map((r) => ({ status: r.status, body: safeJson(r) || {} }));
    const grantedCount = parsed.filter((p) => p.status === 200 && p.body.newlyGranted === true).length;
    const blockedCount = parsed.filter(
      (p) => p.status === 200 && p.body.newlyGranted === false && p.body.blocked === true,
    ).length;

    // Repeat call from the winning user + one loser must grant 0 additional trials
    const repeatBlocked = http.post(
      `${FUNCTIONS_URL}/account-lifecycle`,
      JSON.stringify({ action: "claim_trial", deviceId: sharedDeviceId }),
      { headers: bearerHeaders(claimants[1].jwt), tags: { name: "s08-trial-repeat" } },
    );
    track500(repeatBlocked);
    const repeatBody = safeJson(repeatBlocked) || {};

    check(null, {
      "claim_reverse_trial burst all 200": () => parsed.every((p) => p.status === 200),
      "claim_reverse_trial burst granted strictly == 1": () => grantedCount === 1,
      "claim_reverse_trial burst blocked == 4": () => blockedCount === 4,
      "claim_reverse_trial repeat blocked == true": () =>
        repeatBlocked.status === 200 && repeatBody.newlyGranted === false && repeatBody.blocked === true,
    });
  });
}
