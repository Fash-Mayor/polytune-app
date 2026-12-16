export const SAMPLE_LYRIC_LINES = [
  "東京の夜に光る電車",
  "窓の外を流れる光",
  "静かなホームに風が吹く",
  "君の名前をそっと呼ぶ",
  "終電のベルが鳴り響く",
  "明日の朝へ続いていく",
];

// Build a valid, clean ASCII base64 string whose decoded/encoded size fits test bounds.
// 4-char base64 blocks ("AAAA", "QUJD", etc.) are always strictly valid base64.
export function buildAudioBase64(targetCharLength) {
  const chunk = "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVphYmNkZWZnaGlqa2xtbm9wcXJzdHV2d3h5ejAxMjM0NTY3ODk"; // 84 chars
  const alignedTarget = Math.max(4, Math.floor(targetCharLength / 4) * 4);
  const repeats = Math.ceil(alignedTarget / chunk.length);
  return chunk.repeat(repeats).slice(0, alignedTarget);
}

// ~48 KB base64 payload (realistic 6-8s M4A clip for S-05 smoke)
export const SMALL_AUDIO_BASE64 = buildAudioBase64(48_000);

// ~240 KB base64 (~180 KB raw audio — within MAX_BASE64_CHARS=260,000 & MAX_REQUEST_BODY_BYTES=300,000)
export const MAX_VALID_AUDIO_BASE64 = buildAudioBase64(240_000);

// ~1.5 MB base64 (well above MAX_REQUEST_BODY_BYTES=300,000 — must fast-reject with 413)
export const OVERSIZED_AUDIO_BASE64 = buildAudioBase64(1_500_000);
