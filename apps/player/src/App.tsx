import { useEffect, useState } from "react";
import { isTauriRuntime } from "@/lib/bridge";
import { applyThemeToDocument } from "@/lib/theme-profiles";
import type { ThemePreference, UiTheme } from "@/lib/types";
import { useAudioEngine } from "@/hooks/useAudioEngine";
import { useLibraryStore } from "@/stores/library-store";
import { useSettingsStore } from "@/stores/settings-store";
import { SoftGlassBackdrop } from "@/components/SoftGlassSurface";
import { AppSidebar, MobileAppNavigation, type NavKey } from "@/components/shell/AppSidebar";
import { SearchView } from "@/components/SearchView";
import { PlaylistsView } from "@/components/PlaylistsView";
import { CloudPlaylistsView } from "@/components/CloudPlaylistsView";
import { SyncRoomView } from "@/components/SyncRoomView";
import { SettingsView } from "@/components/SettingsView";
import { BottomPlayer } from "@/components/BottomPlayer";
import { DesktopLyricsWindow } from "@/components/DesktopLyricsWindow";

function isDesktopLyricsRoute(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("window") === "desktop-lyrics";
}

export function App() {
  if (isDesktopLyricsRoute()) {
    return <DesktopLyricsWindow />;
  }
  return <MainPlayerApp />;
}

function MainPlayerApp() {
  const isDesktop = isTauriRuntime();
  // Desktop opens directly into 我的歌单 (first item in sidebar); LAN guest opens directly into 一起听
  const [nav, setNav] = useState<NavKey>(isDesktop ? "playlists" : "sync");
  const [pendingSearchQuery, setPendingSearchQuery] = useState<string>("");

  const theme = useSettingsStore((s) => s.theme);
  const uiTheme = useSettingsStore((s) => s.uiTheme);
  const setTheme = useSettingsStore((s) => s.setTheme);
  const setUiTheme = useSettingsStore((s) => s.setUiTheme);
  const hydrateSettings = useSettingsStore((s) => s.hydrate);
  const refreshLibrary = useLibraryStore((s) => s.refreshAll);

  const controller = useAudioEngine();

  useEffect(() => {
    void hydrateSettings();
    if (isDesktop) void refreshLibrary();
  }, [hydrateSettings, isDesktop, refreshLibrary]);

  useEffect(() => {
    if (theme !== "system" || typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const handler = () => applyThemeToDocument("system", uiTheme);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [theme, uiTheme]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onStorage = (event: StorageEvent) => {
      if (event.key === "soqaro-theme" && event.newValue) {
        setTheme(event.newValue as ThemePreference);
      } else if (event.key === "soqaro-ui-theme" && event.newValue) {
        setUiTheme(event.newValue as UiTheme);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [setTheme, setUiTheme]);

  const handleQuickSearchFromPlaylists = (keyword: string) => {
    setPendingSearchQuery(keyword);
    setNav("search");
  };

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden"
      style={{ paddingTop: "var(--safe-area-top)" }}
    >
      <SoftGlassBackdrop />

      <AppSidebar
        activeNav={nav}
        onSelectNav={setNav}
        isDesktop={isDesktop}
        isSyncConnected={controller.isSyncMode}
      />

      <main className="app-workspace-main flex-1 min-h-0 min-w-0 overflow-hidden pb-[calc(7.5rem+var(--safe-area-bottom))] md:pb-16">
        <div className="mx-auto flex h-full w-full max-w-[1440px] flex-col px-4 pt-4 sm:px-6 md:pt-6">
          {nav === "playlists" && isDesktop ? (
            <PlaylistsView
              controller={controller}
              onQuickSearch={handleQuickSearchFromPlaylists}
            />
          ) : null}
          {nav === "cloud" && isDesktop ? (
            <CloudPlaylistsView controller={controller} />
          ) : null}
          {nav === "search" ? (
            <SearchView
              controller={controller}
              initialQuery={pendingSearchQuery}
              onConsumedInitialQuery={() => setPendingSearchQuery("")}
            />
          ) : null}
          {nav === "sync" ? (
            <SyncRoomView
              controller={controller}
              onGoSearch={() => setNav("search")}
            />
          ) : null}
          {nav === "settings" ? <SettingsView /> : null}
        </div>
      </main>

      <MobileAppNavigation
        activeNav={nav}
        onSelectNav={setNav}
        isDesktop={isDesktop}
        isSyncConnected={controller.isSyncMode}
      />

      <BottomPlayer controller={controller} />
    </div>
  );
}
