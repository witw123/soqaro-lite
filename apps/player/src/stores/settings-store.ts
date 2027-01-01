import { create } from "zustand";
import { playerBridge } from "@/lib/bridge";
import { applyThemeToDocument } from "@/lib/theme-profiles";
import type { AudioQuality, PlayerStyle, ThemePreference, UiTheme } from "@/lib/types";

interface SettingsState {
  theme: ThemePreference;
  uiTheme: UiTheme;
  playerStyle: PlayerStyle;
  disableArtworkColor: boolean;
  quality: AudioQuality;
  showTranslation: boolean;
  showRomanized: boolean;
  nickname: string;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setTheme: (theme: ThemePreference) => void;
  setUiTheme: (uiTheme: UiTheme) => void;
  setPlayerStyle: (style: PlayerStyle) => void;
  setDisableArtworkColor: (disabled: boolean) => void;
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
  playerStyle: readLocal<PlayerStyle>("soqaro-player-style", "square-cover"),
  disableArtworkColor: readLocal<string>("soqaro-disable-artwork-color", "false") === "true",
  quality: readLocal<AudioQuality>("soqaro-quality", "exhigh"),
  showTranslation: readLocal<string>("soqaro-show-translation", "true") !== "false",
  showRomanized: readLocal<string>("soqaro-show-romanized", "false") === "true",
  nickname: readLocal<string>("soqaro-nickname", "听众"),
  hydrated: false,

  async hydrate() {
    if (get().hydrated) return;
    applyThemeToDocument(get().theme, get().uiTheme);

    if (playerBridge.isDesktop()) {
      const [
        theme,
        uiTheme,
        playerStyle,
        disableArtworkColor,
        quality,
        showTranslation,
        showRomanized,
        nickname
      ] = await Promise.all([
        playerBridge.getSetting<ThemePreference>("theme"),
        playerBridge.getSetting<UiTheme>("uiTheme"),
        playerBridge.getSetting<PlayerStyle>("playerStyle"),
        playerBridge.getSetting<boolean>("disableArtworkColor"),
        playerBridge.getSetting<AudioQuality>("quality"),
        playerBridge.getSetting<boolean>("showTranslation"),
        playerBridge.getSetting<boolean>("showRomanized"),
        playerBridge.getSetting<string>("nickname")
      ]).catch(() => [null, null, null, null, null, null, null, null] as const);

      const nextTheme = theme ?? get().theme;
      const nextUiTheme = uiTheme ?? get().uiTheme;
      applyThemeToDocument(nextTheme, nextUiTheme);
      set({
        theme: nextTheme,
        uiTheme: nextUiTheme,
        playerStyle: playerStyle ?? get().playerStyle,
        disableArtworkColor:
          typeof disableArtworkColor === "boolean"
            ? disableArtworkColor
            : get().disableArtworkColor,
        quality: quality ?? get().quality,
        showTranslation:
          typeof showTranslation === "boolean" ? showTranslation : get().showTranslation,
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

  setPlayerStyle(playerStyle) {
    set({ playerStyle });
    try {
      localStorage.setItem("soqaro-player-style", playerStyle);
    } catch {
      // ignore
    }
    void playerBridge.setSetting("playerStyle", playerStyle).catch(() => {});
  },

  setDisableArtworkColor(disableArtworkColor) {
    set({ disableArtworkColor });
    try {
      localStorage.setItem("soqaro-disable-artwork-color", String(disableArtworkColor));
    } catch {
      // ignore
    }
    void playerBridge.setSetting("disableArtworkColor", disableArtworkColor).catch(() => {});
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
