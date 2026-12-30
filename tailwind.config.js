/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: "class",
  content: [
    "./app/**/*.{js,jsx,ts,tsx}",
    "./components/**/*.{js,jsx,ts,tsx}",
    "./hooks/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        mine: {
          bg: "rgb(var(--mine-bg) / <alpha-value>)",
          surface: "rgb(var(--mine-surface) / <alpha-value>)",
          card: "rgb(var(--mine-card) / <alpha-value>)",
          input: "rgb(var(--mine-input) / <alpha-value>)",
          primary: "#22C55E",
          "primary-dark": "#16A34A",
          white: "rgb(var(--mine-text) / <alpha-value>)",
          muted: "rgb(var(--mine-muted) / <alpha-value>)",
          dim: "rgb(var(--mine-dim) / <alpha-value>)",
          border: "rgb(var(--mine-border) / <alpha-value>)",
          "border-active": "#22C55E",
        },
      },
      fontFamily: {
        sans: ["Outfit_400Regular"],
        "outfit-semibold": ["Outfit_600SemiBold"],
        "outfit-medium": ["Outfit_500Medium"],
        "outfit-bold": ["Outfit_700Bold"],
      },
      borderRadius: {
        card: "20px",
        pill: "9999px",
      },
      boxShadow: {
        glow: "0 0 24px rgba(34, 197, 94, 0.35)",
      },
    },
  },
  plugins: [],
};
