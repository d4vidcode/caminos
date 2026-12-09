import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./hooks/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#04060a",
          900: "#070b11",
          850: "#0a1017",
          800: "#0e1721",
          700: "#16222f",
          line: "#223041",
        },
        neon: {
          DEFAULT: "#25ff8f",
          soft: "#8dffc4",
          blue: "#2f8cff",
        },
        alert: "#ff4d5e",
        muted: "#9fb0c0",
      },
      fontFamily: {
        sans: [
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Roboto",
          "Helvetica Neue",
          "Arial",
          "sans-serif",
        ],
      },
      boxShadow: {
        neon: "0 0 0 1px rgba(37,255,143,.55), 0 0 26px rgba(37,255,143,.28)",
        panel: "0 18px 45px -22px rgba(0,0,0,.9)",
      },
      keyframes: {
        "fade-up": {
          from: { opacity: "0", transform: "translateY(8px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        pulseSoft: {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: ".55" },
        },
      },
      animation: {
        "fade-up": "fade-up .28s ease-out both",
        "pulse-soft": "pulseSoft 1.6s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
