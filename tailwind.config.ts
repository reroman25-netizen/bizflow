import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-onest)", "system-ui", "-apple-system", "sans-serif"],
      },
      colors: {
        tiyin: {
          ink: "var(--tiyin-ink)",
          blue: "var(--tiyin-blue)",
          "blue-hover": "#0C79EB",
          "blue-soft": "var(--tiyin-blue-soft)",
          "blue-text": "#0B6FD6",
          muted: "var(--tiyin-muted)",
          bg: "var(--tiyin-bg)",
          surface: "var(--tiyin-surface)",
          subtle: "#F1F3F6",
          border: "var(--tiyin-border)",
          success: "#12B76A",
          "success-soft": "#ECFDF3",
          warning: "#F79009",
          "warning-soft": "#FFFAEB",
          danger: "#F04438",
          "danger-soft": "#FEF3F2",
        },
      },
      borderRadius: {
        "tiyin-sm": "12px",
        "tiyin-md": "16px",
        "tiyin-lg": "20px",
        "tiyin-xl": "24px",
        "tiyin-2xl": "28px",
      },
      boxShadow: {
        "tiyin-card": "0 2px 10px rgba(8, 9, 13, 0.04), 0 1px 2px rgba(8, 9, 13, 0.03)",
        "tiyin-card-hover": "0 8px 24px rgba(8, 9, 13, 0.07), 0 2px 6px rgba(8, 9, 13, 0.04)",
        "tiyin-float": "0 12px 32px rgba(8, 9, 13, 0.16)",
        "tiyin-sheet": "0 -12px 40px rgba(8, 9, 13, 0.14)",
        "tiyin-blue": "0 1px 2px rgba(8, 9, 13, 0.05)",
      },
      transitionTimingFunction: {
        spring: "cubic-bezier(0.22, 1, 0.36, 1)",
      },
      keyframes: {
        "tiyin-sheet-up": {
          "0%": { transform: "translateY(100%)", opacity: "0.7" },
          "100%": { transform: "translateY(0)", opacity: "1" },
        },
        "tiyin-fade-in": {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        "tiyin-toast-in": {
          "0%": { transform: "translate(-50%, 16px) scale(0.96)", opacity: "0" },
          "100%": { transform: "translate(-50%, 0) scale(1)", opacity: "1" },
        },
      },
      animation: {
        "tiyin-sheet-up": "tiyin-sheet-up 0.32s cubic-bezier(0.22, 1, 0.36, 1) forwards",
        "tiyin-fade-in": "tiyin-fade-in 0.2s ease-out forwards",
        "tiyin-toast-in": "tiyin-toast-in 0.28s cubic-bezier(0.22, 1, 0.36, 1) forwards",
      },
    },
  },
  plugins: [],
};

export default config;
