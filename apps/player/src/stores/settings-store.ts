import { create } from "zustand";
import { playerBridge } from "@/lib/bridge";
import { applyThemeToDocument } from "@/lib/theme-profiles";
import type { AudioQuality, ThemePreference, UiTheme } from "@/lib/types";

interface SettingsState {
  theme: ThemePreference;
  uiTheme: UiTheme;
  quality: AudioQuality;
  showTranslation: boolean;
  showRomanized: boolean;
  nickname: string;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setTheme: (theme: ThemePreference) => void;
  setUiTheme: (uiTheme: UiTheme) => void;
  setQuality: (quality: AudioQuality) => void;
  setShowTranslation: (value: boolean) => void;
  setShowRomanized: (value: boolean) => void;
  setNickname: (nickname: string) => void;
}

function readLocal<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (raw as unknown as T) : fallback;
  } catch {
    return fallback;
  }
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  theme: readLocal<ThemePreference>("soqaro-theme", "system"),
  uiTheme: readLocal<UiTheme>("soqaro-ui-theme", "default"),
  quality: readLocal<AudioQuality>("soqaro-quality", "exhigh"),
  showTranslation: readLocal<string>("soqaro-show-translation", "true") !== "false",
  showRomanized: readLocal<string>("soqaro-show-romanized", "false") === "true",
  nickname: readLocal<string>("soqaro-nickname", "听众"),
  hydrated: false,

  async hydrate() {
    if (get().hydrated) return;
    applyThemeToDocument(get().theme, get().uiTheme);

    if (playerBridge.isDesktop()) {
      const [theme, uiTheme, quality, showTranslation, showRomanized, nickname] =
        await Promise.all([
          playerBridge.getSetting<ThemePreference>("theme"),
          playerBridge.getSetting<UiTheme>("uiTheme"),
          playerBridge.getSetting<AudioQuality>("quality"),
          playerBridge.getSetting<boolean>("showTranslation"),
          playerBridge.getSetting<boolean>("showRomanized"),
          playerBridge.getSetting<string>("nickname")
        ]).catch(() => [null, null, null, null, null, null] as const);

      const nextTheme = theme ?? get().theme;
      const nextUiTheme = uiTheme ?? get().uiTheme;
      applyThemeToDocument(nextTheme, nextUiTheme);
      set({
        theme: nextTheme,
        uiTheme: nextUiTheme,
        quality: quality ?? get().quality,
        showTranslation: typeof showTranslation === "boolean" ? showTranslation : get().showTranslation,
        showRomanized: typeof showRomanized === "boolean" ? showRomanized : get().showRomanized,
        nickname: nickname || get().nickname,
        hydrated: true
      });
      return;
    }

    set({ hydrated: true });
  },

  setTheme(theme) {
    set({ theme });
    applyThemeToDocument(theme, get().uiTheme);
    try {
      localStorage.setItem("soqaro-theme", theme);
    } catch {
      // ignore
    }
    void playerBridge.setSetting("theme", theme).catch(() => {});
  },

  setUiTheme(uiTheme) {
    set({ uiTheme });
    applyThemeToDocument(get().theme, uiTheme);
    try {
      localStorage.setItem("soqaro-ui-theme", uiTheme);
    } catch {
      // ignore
    }
    void playerBridge.setSetting("uiTheme", uiTheme).catch(() => {});
  },

  setQuality(quality) {
    set({ quality });
    try {
      localStorage.setItem("soqaro-quality", quality);
    } catch {
      // ignore
    }
    void playerBridge.setSetting("quality", quality).catch(() => {});
  },

  setShowTranslation(showTranslation) {
    set({ showTranslation });
    try {
      localStorage.setItem("soqaro-show-translation", String(showTranslation));
    } catch {
      // ignore
    }
    void playerBridge.setSetting("showTranslation", showTranslation).catch(() => {});
  },

  setShowRomanized(showRomanized) {
    set({ showRomanized });
    try {
      localStorage.setItem("soqaro-show-romanized", String(showRomanized));
    } catch {
      // ignore
    }
    void playerBridge.setSetting("showRomanized", showRomanized).catch(() => {});
  },

  setNickname(nickname) {
    const clean = nickname.trim().slice(0, 24) || "听众";
    set({ nickname: clean });
    try {
      localStorage.setItem("soqaro-nickname", clean);
    } catch {
      // ignore
    }
    void playerBridge.setSetting("nickname", clean).catch(() => {});
  }
}));
