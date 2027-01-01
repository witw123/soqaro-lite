import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["selector", '[data-theme-mode="dark"], [data-theme="dark"]'],
  content: [
    "./index.html",
    "./src/**/*.{ts,tsx}",
    "../../packages/sync-room/src/**/*.{ts,tsx}"
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "PingFang SC",
          "Microsoft YaHei UI",
          "sans-serif"
        ]
      },
      borderWidth: {
        DEFAULT: "0.5px",
        "0": "0px",
        "0.5": "0.5px",
        hairline: "0.5px",
        "1": "1px",
        "2": "2px"
      },
      transitionDuration: {
        DEFAULT: "250ms",
        "150": "150ms",
        "200": "200ms",
        "250": "250ms",
        "350": "350ms"
      },
      colors: {
        background: "var(--background)",
        "background-secondary": "var(--background-secondary)",
        foreground: "var(--foreground)",
        "foreground-muted": "var(--foreground-muted)",
        surface: {
          DEFAULT: "var(--surface)",
          elevated: "var(--surface-elevated)",
          hover: "var(--surface-hover)",
          active: "var(--surface-active)",
          border: "var(--surface-border)"
        },
        accent: {
          DEFAULT: "var(--accent)",
          hover: "var(--accent-hover)",
          subtle: "var(--accent-subtle)",
          muted: "var(--accent-muted)"
        }
      },
      animation: {
        "spin-slow": "spin 8s linear infinite",
        "fade-in": "fadeIn 250ms cubic-bezier(0, 0, 0.2, 1) forwards",
        "slide-up": "slideUp 250ms cubic-bezier(0, 0, 0.2, 1) forwards",
        "music-bar": "musicBar 1s ease-in-out infinite"
      },
      keyframes: {
        musicBar: {
          "0%, 100%": { transform: "scaleY(0.25)" },
          "50%": { transform: "scaleY(1)" }
        },
        fadeIn: {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" }
        },
        slideUp: {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" }
        }
      }
    }
  },
  plugins: []
};

export default config;
