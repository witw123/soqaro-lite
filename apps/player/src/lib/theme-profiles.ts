import type { ResolvedTheme, ThemePreference, UiTheme } from "./types";

export interface ThemePreviewPalette {
  bg: string;
  card: string;
  border: string;
  fg: string;
  accent: string;
}

export interface ThemeProfile {
  id: ResolvedTheme;
  label: string;
  mode: "dark" | "light";
  preview: ThemePreviewPalette;
}

export const UI_THEME_OPTIONS: ReadonlyArray<{ id: UiTheme; label: string }> = [
  { id: "default", label: "默认" },
  { id: "soft-glass", label: "柔光玻璃" }
];

export const THEME_PROFILES: Record<ResolvedTheme, ThemeProfile> = {
  dark: {
    id: "dark",
    label: "深空灰",
    mode: "dark",
    preview: { bg: "#111113", card: "#18191b", border: "#363a3f", fg: "#ecedee", accent: "#0090ff" }
  },
  light: {
    id: "light",
    label: "日间白",
    mode: "light",
    preview: { bg: "#fcfcfd", card: "#f9f9fb", border: "#d9d9e0", fg: "#1c2024", accent: "#0090ff" }
  },
  "sage-dark": {
    id: "sage-dark",
    label: "灰绿深色",
    mode: "dark",
    preview: { bg: "#0f1412", card: "#161c19", border: "#37453e", fg: "#eaf0ec", accent: "#29a383" }
  },
  "sage-light": {
    id: "sage-light",
    label: "灰绿浅色",
    mode: "light",
    preview: { bg: "#eff5f2", card: "#f8fbf9", border: "#c4d3cb", fg: "#17221d", accent: "#29a383" }
  },
  obsidian: {
    id: "obsidian",
    label: "黑曜红",
    mode: "dark",
    preview: { bg: "#070708", card: "#0f0f12", border: "#32323d", fg: "#fafafa", accent: "#e54666" }
  },
  "midnight-dark": {
    id: "midnight-dark",
    label: "午夜深蓝",
    mode: "dark",
    preview: { bg: "#08101d", card: "#0e182a", border: "#2d4772", fg: "#ecf3fe", accent: "#00a2c7" }
  },
  "midnight-light": {
    id: "midnight-light",
    label: "晴空浅蓝",
    mode: "light",
    preview: { bg: "#eaf2fc", card: "#f6f9fe", border: "#b6cde9", fg: "#0e1d34", accent: "#3e63dd" }
  },
  paper: {
    id: "paper",
    label: "暖白素笺",
    mode: "light",
    preview: { bg: "#f5efe3", card: "#fbf8f1", border: "#cfc2ac", fg: "#221b14", accent: "#d95308" }
  }
};

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference !== "system") {
    return preference;
  }
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches) {
    return "light";
  }
  return "dark";
}

export function isLightTheme(theme: ResolvedTheme): boolean {
  return THEME_PROFILES[theme]?.mode === "light";
}

export function applyThemeToDocument(preference: ThemePreference, uiTheme: UiTheme): void {
  if (typeof document === "undefined") return;
  const resolved = resolveTheme(preference);
  const light = isLightTheme(resolved);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.themeMode = light ? "light" : "dark";
  document.documentElement.dataset.uiTheme = uiTheme;

  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    if (preference === "system") {
      meta.setAttribute("content", "light dark");
      try {
        localStorage.removeItem("soqaro-color-scheme");
      } catch {
        // ignore
      }
    } else {
      const scheme = light ? "light" : "dark";
      meta.setAttribute("content", scheme);
      try {
        localStorage.setItem("soqaro-color-scheme", scheme);
      } catch {
        // ignore
      }
    }
  }
}
