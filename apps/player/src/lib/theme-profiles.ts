import { useSyncExternalStore } from "react";
import type { ResolvedTheme, ThemePreference, UiTheme } from "./types";

export interface ThemePreviewPalette {
  bg: string;
  card: string;
  stage: string;
  border: string;
  fg: string;
  muted: string;
  accent: string;
  accentSubtle: string;
  frameRadius: string;
  badgeRadius: string;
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

export const THEME_PREFERENCES: readonly ThemePreference[] = [
  "system",
  "dark",
  "light",
  "sage-dark",
  "sage-light",
  "obsidian",
  "midnight-dark",
  "midnight-light",
  "paper"
];

export const THEME_PROFILES: Record<ResolvedTheme, ThemeProfile> = {
  dark: {
    id: "dark",
    label: "深空灰",
    mode: "dark",
    preview: {
      bg: "#111113",
      card: "#18191b",
      stage: "#212225",
      border: "#363a3f",
      fg: "#ecedee",
      muted: "#9ba1a6",
      accent: "#0090ff",
      accentSubtle: "#13273c",
      frameRadius: "5px",
      badgeRadius: "3px"
    }
  },
  light: {
    id: "light",
    label: "日间白",
    mode: "light",
    preview: {
      bg: "#fcfcfd",
      card: "#f9f9fb",
      stage: "#f0f0f3",
      border: "#d9d9e0",
      fg: "#1c2024",
      muted: "#60646c",
      accent: "#0090ff",
      accentSubtle: "#e6f4fe",
      frameRadius: "5px",
      badgeRadius: "3px"
    }
  },
  "sage-dark": {
    id: "sage-dark",
    label: "灰绿深色",
    mode: "dark",
    preview: {
      bg: "#0f1412",
      card: "#161c19",
      stage: "#1e2622",
      border: "#37453e",
      fg: "#eaf0ec",
      muted: "#a4b5ac",
      accent: "#29a383",
      accentSubtle: "#132d26",
      frameRadius: "6px",
      badgeRadius: "9999px"
    }
  },
  "sage-light": {
    id: "sage-light",
    label: "灰绿浅色",
    mode: "light",
    preview: {
      bg: "#eff5f2",
      card: "#f8fbf9",
      stage: "#e7efeb",
      border: "#c4d3cb",
      fg: "#17221d",
      muted: "#475950",
      accent: "#29a383",
      accentSubtle: "#dff3ec",
      frameRadius: "6px",
      badgeRadius: "9999px"
    }
  },
  obsidian: {
    id: "obsidian",
    label: "黑曜红",
    mode: "dark",
    preview: {
      bg: "#070708",
      card: "#0f0f12",
      stage: "#17171c",
      border: "#32323d",
      fg: "#fafafa",
      muted: "#a7a7b5",
      accent: "#e54666",
      accentSubtle: "#3a141e",
      frameRadius: "3px",
      badgeRadius: "2px"
    }
  },
  "midnight-dark": {
    id: "midnight-dark",
    label: "午夜深蓝",
    mode: "dark",
    preview: {
      bg: "#08101d",
      card: "#0e182a",
      stage: "#14233b",
      border: "#2d4772",
      fg: "#ecf3fe",
      muted: "#9eb7dc",
      accent: "#00a2c7",
      accentSubtle: "#0d2a3a",
      frameRadius: "5px",
      badgeRadius: "3px"
    }
  },
  "midnight-light": {
    id: "midnight-light",
    label: "晴空浅蓝",
    mode: "light",
    preview: {
      bg: "#eaf2fc",
      card: "#f6f9fe",
      stage: "#e1ecfa",
      border: "#b6cde9",
      fg: "#0e1d34",
      muted: "#39547b",
      accent: "#3e63dd",
      accentSubtle: "#e5ecfd",
      frameRadius: "5px",
      badgeRadius: "3px"
    }
  },
  paper: {
    id: "paper",
    label: "暖白素笺",
    mode: "light",
    preview: {
      bg: "#f5efe3",
      card: "#fbf8f1",
      stage: "#ede5d6",
      border: "#cfc2ac",
      fg: "#221b14",
      muted: "#544739",
      accent: "#d95308",
      accentSubtle: "#ffebd6",
      frameRadius: "6px",
      badgeRadius: "3px"
    }
  }
};

function subscribeSystemColorScheme(callback: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mq = window.matchMedia("(prefers-color-scheme: light)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getSystemPrefersLightSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-color-scheme: light)").matches;
}

export function useSystemPrefersLight(): boolean {
  return useSyncExternalStore(
    subscribeSystemColorScheme,
    getSystemPrefersLightSnapshot,
    () => false
  );
}

export function useResolvedTheme(preference: ThemePreference): ResolvedTheme {
  const systemPrefersLight = useSystemPrefersLight();
  if (preference === "system") {
    return systemPrefersLight ? "light" : "dark";
  }
  return preference;
}

export function resolveTheme(preference: ThemePreference, prefersLight?: boolean): ResolvedTheme {
  if (preference !== "system") {
    return preference;
  }
  const light = prefersLight ?? getSystemPrefersLightSnapshot();
  return light ? "light" : "dark";
}

export function isLightTheme(theme: ResolvedTheme): boolean {
  return THEME_PROFILES[theme]?.mode === "light";
}

export function getThemeLabel(preference: ThemePreference): string {
  if (preference === "system") return "跟随系统";
  return THEME_PROFILES[preference]?.label ?? THEME_PROFILES.dark.label;
}

export function togglePairedLightDarkTheme(current: ThemePreference): ThemePreference {
  const resolved = resolveTheme(current);
  const dark = !isLightTheme(resolved);
  if (dark) {
    if (current === "sage-dark") return "sage-light";
    if (current === "midnight-dark") return "midnight-light";
    if (current === "obsidian") return "paper";
    return "light";
  }
  if (current === "sage-light") return "sage-dark";
  if (current === "midnight-light") return "midnight-dark";
  if (current === "paper") return "obsidian";
  return "dark";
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
