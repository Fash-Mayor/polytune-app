export type ThemeMode =
  | "default"
  | "ocean"
  | "violet"
  | "sunset"
  | "custom"
  | "disco";

export type ThemeSurface = "dark" | "tinted" | "light";

export type ThemeSurfaceOption = {
  id: ThemeSurface;
  name: string;
  shortName: string;
  description: string;
};

export const THEME_SURFACES: readonly ThemeSurfaceOption[] = [
  {
    id: "dark",
    name: "Obsidian Dark",
    shortName: "Dark",
    description: "Pure obsidian canvas with vibrant accents.",
  },
  {
    id: "tinted",
    name: "Theme Tint",
    shortName: "Tinted",
    description: "Deep color-infused surfaces matched to your accent.",
  },
  {
    id: "light",
    name: "Warm Light",
    shortName: "Light",
    description: "Soft warm paper surfaces with high-contrast ink.",
  },
] as const;

export type ThemePreset = {
  id: Exclude<ThemeMode, "custom" | "disco">;
  name: string;
  accent: string;
  description: string;
};

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "default",
    name: "Classic Green",
    accent: "#22C55E",
    description: "The original PolyTune look.",
  },
  {
    id: "ocean",
    name: "Ocean Blue",
    accent: "#38BDF8",
    description: "Fresh and modern blue accents.",
  },
  {
    id: "violet",
    name: "Violet Glow",
    accent: "#A78BFA",
    description: "A deeper purple punch.",
  },
  {
    id: "sunset",
    name: "Sunset Coral",
    accent: "#FB7185",
    description: "Warm and vibrant coral tones.",
  },
];

export type AccentSwatch = {
  name: string;
  hex: string;
};

export const CURATED_ACCENT_SWATCHES: AccentSwatch[] = [
  // Row 1: Vibrant Classics
  { name: "Spotify Green", hex: "#22C55E" },
  { name: "Electric Cyan", hex: "#06B6D4" },
  { name: "Cobalt Blue", hex: "#3B82F6" },
  { name: "Royal Purple", hex: "#A855F7" },
  { name: "Hot Magenta", hex: "#EC4899" },
  { name: "Coral Red", hex: "#F43F5E" },
  // Row 2: Warm & Solar
  { name: "Sunset Orange", hex: "#F97316" },
  { name: "Amber Gold", hex: "#F59E0B" },
  { name: "Lemon Pop", hex: "#EAB308" },
  { name: "Lime Neon", hex: "#84CC16" },
  { name: "Peach Glow", hex: "#FB923C" },
  { name: "Crimson", hex: "#EF4444" },
  // Row 3: Cool & Mint
  { name: "Emerald Mint", hex: "#10B981" },
  { name: "Aqua Teal", hex: "#14B8A6" },
  { name: "Sky Blue", hex: "#38BDF8" },
  { name: "Indigo Glow", hex: "#818CF8" },
  { name: "Violet Dream", hex: "#A78BFA" },
  { name: "Orchid", hex: "#E879F9" },
  // Row 4: Soft Pastels
  { name: "Mint Frost", hex: "#6EE7B7" },
  { name: "Ice Blue", hex: "#7DD3FC" },
  { name: "Lavender", hex: "#C4B5FD" },
  { name: "Rose Quartz", hex: "#FDA4AF" },
  { name: "Warm Sand", hex: "#FCD34D" },
  { name: "Bubblegum", hex: "#F472B6" },
];

export const DISCO_THEME_COLORS = [
  "#22C55E",
  "#F43F5E",
  "#3B82F6",
  "#F59E0B",
  "#A855F7",
  "#14B8A6",
];

export const THEME_STORAGE_KEY = "@polytheme:theme";
