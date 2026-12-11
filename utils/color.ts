export const ACCENT_MIN_LIGHTNESS = 0.38;
export const ACCENT_MAX_LIGHTNESS = 0.78;
export const ACCENT_MIN_SATURATION = 0.35;

/** Blends a `#rrggbb` hex color toward black by `amount` (0-1). Used to keep
 * album-art-derived backgrounds dark enough for white lyric text to stay
 * readable, regardless of how bright the source color is. */
export function darkenHexColor(hex: string, amount: number): string {
  const normalized = hex.replace("#", "");
  if (normalized.length !== 6) return hex;

  const r = parseInt(normalized.slice(0, 2), 16);
  const g = parseInt(normalized.slice(2, 4), 16);
  const b = parseInt(normalized.slice(4, 6), 16);
  if ([r, g, b].some((channel) => Number.isNaN(channel))) return hex;

  const blend = (channel: number) => Math.round(channel * (1 - amount));
  const toHex = (n: number) => n.toString(16).padStart(2, "0");

  return `#${toHex(blend(r))}${toHex(blend(g))}${toHex(blend(b))}`;
}

export function normalizeHexColor(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^#/, "").toUpperCase();
  if (/^[0-9A-F]{6}$/.test(cleaned)) {
    return `#${cleaned}`;
  }
  if (/^[0-9A-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split("")
      .map((c) => c + c)
      .join("");
    return `#${expanded}`;
  }
  return null;
}

export function isValidHexColor(raw: string): boolean {
  return normalizeHexColor(raw) !== null;
}

export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const normalized = normalizeHexColor(hex) ?? "#22C55E";
  const r = parseInt(normalized.slice(1, 3), 16) / 255;
  const g = parseInt(normalized.slice(3, 5), 16) / 255;
  const b = parseInt(normalized.slice(5, 7), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;

  if (max === min) {
    return { h: 0, s: 0, l };
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  switch (max) {
    case r:
      h = (g - b) / d + (g < b ? 6 : 0);
      break;
    case g:
      h = (b - r) / d + 2;
      break;
    case b:
      h = (r - g) / d + 4;
      break;
  }
  h /= 6;

  return { h: Math.round(h * 360) % 360, s, l };
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360 / 360;
  const sat = Math.max(0, Math.min(1, s));
  const lig = Math.max(0, Math.min(1, l));

  if (sat === 0) {
    const v = Math.round(lig * 255)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
    return `#${v}${v}${v}`;
  }

  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
  const p = 2 * lig - q;
  const r = Math.round(hue2rgb(p, q, hue + 1 / 3) * 255);
  const g = Math.round(hue2rgb(p, q, hue) * 255);
  const b = Math.round(hue2rgb(p, q, hue - 1 / 3) * 255);

  const toHex = (n: number) =>
    Math.max(0, Math.min(255, n)).toString(16).padStart(2, "0").toUpperCase();

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Keeps custom accent colors crisp and readable on PolyTune's `#121212` dark
 * background so buttons (which use `#121212` text on accentColor) stay legible.
 */
export function clampAccentForDarkMode(rawHex: string): {
  hex: string;
  wasClamped: boolean;
} {
  const normalized = normalizeHexColor(rawHex);
  if (!normalized) {
    return { hex: "#22C55E", wasClamped: true };
  }

  const { h, s, l } = hexToHsl(normalized);
  const clampedL = Math.max(
    ACCENT_MIN_LIGHTNESS,
    Math.min(ACCENT_MAX_LIGHTNESS, l),
  );
  const clampedS = Math.max(ACCENT_MIN_SATURATION, s);
  const adjustedHex = hslToHex(h, clampedS, clampedL);
  const wasClamped =
    Math.abs(clampedL - l) > 0.015 || Math.abs(clampedS - s) > 0.015;

  return {
    hex: wasClamped ? adjustedHex : normalized,
    wasClamped,
  };
}
