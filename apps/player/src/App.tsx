import { useEffect, useState } from "react";
import { ListMusic, Radio, Search, Settings } from "lucide-react";
import { isTauriRuntime } from "@/lib/bridge";
import { applyThemeToDocument } from "@/lib/theme-profiles";
import { useAudioEngine } from "@/hooks/useAudioEngine";
import { useLibraryStore } from "@/stores/library-store";
import { useSettingsStore } from "@/stores/settings-store";
import { SoftGlassBackdrop, SoftGlassSurface } from "@/components/SoftGlassSurface";
import { SearchView } from "@/components/SearchView";
import { PlaylistsView } from "@/components/PlaylistsView";
import { SyncRoomView } from "@/components/SyncRoomView";
import { SettingsView } from "@/components/SettingsView";
import { BottomPlayer } from "@/components/BottomPlayer";
import { LyricsOverlay } from "@/components/LyricsOverlay";
import { DesktopLyricsWindow } from "@/components/DesktopLyricsWindow";

type NavKey = "search" | "playlists" | "sync" | "settings";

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
  const [nav, setNav] = useState<NavKey>(isDesktop ? "search" : "sync");

  const theme = useSettingsStore((s) => s.theme);
  const uiTheme = useSettingsStore((s) => s.uiTheme);
  const hydrateSettings = useSettingsStore((s) => s.hydrate);
  const refreshLibrary = useLibraryStore((s) => s.refreshAll);

  const controller = useAudioEngine();

  useEffect(() => {
    void hydrateSettings();
    if (isDesktop) void refreshLibrary();
  }, [hydrateSettings, isDesktop, refreshLibrary]);

  // Listen to OS color-scheme changes when preference === "system"
  useEffect(() => {
    if (theme !== "system" || typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const handler = () => applyThemeToDocument("system", uiTheme);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [theme, uiTheme]);

  const navItems: Array<{ id: NavKey; label: string; icon: typeof Search }> = isDesktop
    ? [
        { id: "search", label: "搜歌", icon: Search },
        { id: "playlists", label: "歌单", icon: ListMusic },
        { id: "sync", label: "一起听", icon: Radio },
        { id: "settings", label: "设置", icon: Settings }
      ]
    : [
        { id: "sync", label: "一起听", icon: Radio },
        { id: "search", label: "点歌", icon: Search },
        { id: "settings", label: "外观", icon: Settings }
      ];

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden"
      style={{ paddingTop: "var(--safe-area-top)" }}
    >
      <SoftGlassBackdrop />

      <div className="flex flex-1 min-h-0 flex-col md:flex-row">
        {/* Desktop Sidebar */}
        <SoftGlassSurface
          glassRadius={0}
          className="hidden md:flex w-44 shrink-0 flex-col gap-1 p-3"
          fallbackClassName="bg-background-secondary"
          style={{ borderRight: "0.5px solid var(--surface-border)" }}
        >
          <div className="flex items-center justify-between px-2 py-2 mb-1">
            <span className="text-sm font-semibold tracking-tight">Soqaro Lite</span>
            {controller.isSyncMode ? (
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: "var(--green-9)" }}
                title="一起听已连接"
              />
            ) : null}
          </div>

          <nav className="flex flex-col gap-1" aria-label="主导航">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = nav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setNav(item.id)}
                  className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium cursor-pointer transition-colors duration-[250ms] ease-out"
                  style={{
                    backgroundColor: active ? "var(--accent-subtle)" : "transparent",
                    color: active ? "var(--accent-muted)" : "var(--foreground-muted)"
                  }}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </SoftGlassSurface>

        {/* Mobile Top Nav */}
        <header
          className="flex md:hidden items-center justify-between gap-2 px-3 py-2 bg-background-secondary"
          style={{ borderBottom: "0.5px solid var(--surface-border)" }}
        >
          <span className="text-sm font-semibold">Soqaro Lite</span>
          <nav className="flex items-center gap-1" aria-label="主导航">
            {navItems.map((item) => {
              const active = nav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setNav(item.id)}
                  className="rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer"
                  style={{
                    backgroundColor: active ? "var(--accent-subtle)" : "transparent",
                    color: active ? "var(--accent-muted)" : "var(--foreground-muted)"
                  }}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </header>

        {/* Main View */}
        <main className="flex-1 min-h-0 min-w-0 p-4 md:p-5 overflow-hidden">
          {nav === "search" ? <SearchView controller={controller} /> : null}
          {nav === "playlists" && isDesktop ? <PlaylistsView controller={controller} /> : null}
          {nav === "sync" ? <SyncRoomView controller={controller} /> : null}
          {nav === "settings" ? <SettingsView /> : null}
        </main>
      </div>

      <BottomPlayer controller={controller} />
      <LyricsOverlay controller={controller} />
    </div>
  );
}
