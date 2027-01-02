import {
  Cloud,
  ListMusic,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  Search,
  Settings,
  Sun
} from "lucide-react";
import { Glass } from "glisse";
import { useSoftGlassState } from "@/components/SoftGlassSurface";
import {
  isLightTheme,
  togglePairedLightDarkTheme,
  useResolvedTheme
} from "@/lib/theme-profiles";
import { useSettingsStore } from "@/stores/settings-store";

export type NavKey = "playlists" | "cloud" | "search" | "sync" | "settings";

export function BrandGlyph({ size = 18 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      className="shrink-0"
      fill="none"
      height={size}
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      viewBox="0 0 24 24"
      width={size}
    >
      <circle cx="7" cy="17.5" r="2.75" fill="currentColor" fillOpacity="0.28" />
      <circle cx="17" cy="15.5" r="2.75" fill="currentColor" fillOpacity="0.28" />
      <path d="M9.75 17.5V6.2L19.75 4.4V15.5" />
      <circle cx="7" cy="17.5" r="2.75" />
      <circle cx="17" cy="15.5" r="2.75" />
    </svg>
  );
}

export function AppSidebar({
  activeNav,
  onSelectNav,
  isDesktop,
  isSyncConnected
}: {
  activeNav: NavKey;
  onSelectNav: (nav: NavKey) => void;
  isDesktop: boolean;
  isSyncConnected: boolean;
}) {
  const theme = useSettingsStore((s) => s.theme);
  const setTheme = useSettingsStore((s) => s.setTheme);
  const collapsed = useSettingsStore((s) => s.sidebarCollapsed);
  const setCollapsed = useSettingsStore((s) => s.setSidebarCollapsed);
  const reduceMotion = useSettingsStore((s) => s.reduceMotion);
  const { enabled: isSoftGlass, mode: softGlassMode } = useSoftGlassState();

  const resolvedTheme = useResolvedTheme(theme);
  const isDark = !isLightTheme(resolvedTheme);
  const themeActionLabel = isDark ? "浅色模式" : "深色模式";

  const handleThemeToggle = () => {
    const nextTheme = togglePairedLightDarkTheme(theme);
    const vtDoc = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> };
    };
    if (!reduceMotion && typeof vtDoc.startViewTransition === "function") {
      vtDoc.startViewTransition(() => setTheme(nextTheme));
      return;
    }
    setTheme(nextTheme);
  };

  // First item is strictly 我的歌单 on desktop (aligned with user instruction)
  const mainItems: Array<{ id: NavKey; label: string; icon: typeof ListMusic; dot?: boolean }> =
    isDesktop
      ? [
          { id: "playlists", label: "我的歌单", icon: ListMusic },
          { id: "cloud", label: "云歌单", icon: Cloud },
          { id: "search", label: "搜索音乐", icon: Search },
          { id: "sync", label: "一起听", icon: Radio, dot: isSyncConnected }
        ]
      : [
          { id: "sync", label: "一起听", icon: Radio, dot: isSyncConnected },
          { id: "search", label: "搜索点歌", icon: Search }
        ];

  const footerControlClass = collapsed
    ? "h-10 w-10 shrink-0 rounded-lg px-0 justify-center"
    : "w-full rounded-xl px-3 py-2.5 text-sm justify-start";

  const inner = (
    <>
      <div className="flex items-center border-b-[0.5px] border-surface-border px-2 py-3">
        <button
          type="button"
          onClick={() => onSelectNav(isDesktop ? "playlists" : "sync")}
          aria-label="返回首页"
          className={`flex min-w-0 w-full items-center gap-3 cursor-pointer ${
            collapsed ? "justify-center" : "px-1"
          }`}
        >
          <span className="app-sidebar__brand-mark flex h-9 w-9 shrink-0 items-center justify-center bg-accent text-white shadow-sm">
            <BrandGlyph size={18} />
          </span>
          {!collapsed ? (
            <span className="min-w-0 text-left leading-none">
              <span className="block truncate text-sm font-bold text-foreground tracking-tight">
                Soqaro
              </span>
              <span className="mt-1 block truncate text-xs text-foreground-muted">
                独立音乐播放器
              </span>
            </span>
          ) : null}
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col items-stretch gap-2 p-2">
        <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto" aria-label="主导航">
          {!collapsed ? (
            <div className="px-3 pt-1 pb-1 text-xs font-medium text-foreground-muted select-none">
              音乐空间
            </div>
          ) : null}
          {mainItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                title={collapsed ? item.label : undefined}
                onClick={() => onSelectNav(item.id)}
                className={`app-sidebar__nav-item relative flex min-h-10 items-center rounded-xl font-medium transition-colors duration-250 ease-out cursor-pointer ${
                  collapsed ? "justify-center px-2" : "justify-start gap-3 px-3 py-2 text-sm"
                } ${active ? "app-sidebar__nav-item--active font-semibold" : ""}`}
              >
                <Icon size={18} strokeWidth={1.75} className="shrink-0" />
                {!collapsed ? <span className="truncate">{item.label}</span> : null}
                {item.dot ? (
                  <span
                    className={`h-2 w-2 rounded-full shrink-0 ${
                      collapsed ? "absolute right-2 top-2" : "ml-auto"
                    }`}
                    style={{ backgroundColor: "var(--green-9)" }}
                    title="一起听已连接"
                  />
                ) : null}
              </button>
            );
          })}
        </nav>

        <div
          className={`flex flex-col border-t-[0.5px] border-surface-border pt-2.5 pb-1 ${
            collapsed ? "items-center gap-1.5" : "items-stretch gap-1"
          }`}
        >
          <button
            type="button"
            aria-current={activeNav === "settings" ? "page" : undefined}
            title="设置与偏好"
            onClick={() => onSelectNav("settings")}
            className={`app-sidebar__footer-control flex min-w-0 items-center gap-2.5 font-medium transition-colors duration-250 ease-out cursor-pointer ${footerControlClass} ${
              activeNav === "settings" ? "app-sidebar__nav-item--active font-semibold" : ""
            }`}
          >
            <Settings size={18} strokeWidth={1.75} className="shrink-0" />
            {!collapsed ? <span className="truncate">设置与偏好</span> : null}
          </button>

          <button
            type="button"
            aria-label={`切换到${themeActionLabel}`}
            title={themeActionLabel}
            onClick={handleThemeToggle}
            className={`app-sidebar__footer-control flex min-w-0 items-center gap-2.5 font-medium transition-colors duration-250 ease-out cursor-pointer ${footerControlClass}`}
          >
            {isDark ? (
              <Sun size={18} strokeWidth={1.75} className="shrink-0" />
            ) : (
              <Moon size={18} strokeWidth={1.75} className="shrink-0" />
            )}
            {!collapsed ? <span className="truncate">{themeActionLabel}</span> : null}
          </button>

          <button
            type="button"
            aria-label={collapsed ? "展开侧边栏" : "收纳侧边栏"}
            aria-expanded={!collapsed}
            title={collapsed ? "展开侧边栏" : "收纳侧边栏"}
            onClick={() => setCollapsed(!collapsed)}
            className={`app-sidebar__footer-control flex min-w-0 items-center gap-2.5 font-medium transition-colors duration-250 ease-out cursor-pointer ${footerControlClass}`}
          >
            {collapsed ? (
              <PanelLeftOpen size={18} strokeWidth={1.75} className="shrink-0" />
            ) : (
              <PanelLeftClose size={18} strokeWidth={1.75} className="shrink-0" />
            )}
            {!collapsed ? <span className="truncate">收起侧栏</span> : null}
          </button>
        </div>
      </div>
    </>
  );

  if (isSoftGlass) {
    return (
      <aside
        className="app-sidebar fixed left-2.5 top-3 bottom-[5.25rem] z-40 hidden md:flex md:flex-col text-foreground"
        aria-label="主导航"
      >
        <Glass
          variant="regular"
          data-theme={softGlassMode}
          data-glisse-surface="true"
          className="flex h-full min-h-0 w-full flex-col"
          style={{ borderRadius: 20 }}
        >
          {inner}
        </Glass>
      </aside>
    );
  }

  return (
    <aside
      className="app-sidebar fixed left-0 top-0 bottom-16 z-40 hidden md:flex md:flex-col overflow-hidden border-r-[0.5px] border-surface-border bg-background-secondary text-foreground"
      aria-label="主导航"
    >
      {inner}
    </aside>
  );
}

export function MobileAppNavigation({
  activeNav,
  onSelectNav,
  isDesktop,
  isSyncConnected
}: {
  activeNav: NavKey;
  onSelectNav: (nav: NavKey) => void;
  isDesktop: boolean;
  isSyncConnected: boolean;
}) {
  const { enabled: isSoftGlass, mode: softGlassMode } = useSoftGlassState();

  const items: Array<{ id: NavKey; label: string; icon: typeof ListMusic; dot?: boolean }> =
    isDesktop
      ? [
          { id: "playlists", label: "歌单", icon: ListMusic },
          { id: "cloud", label: "云歌单", icon: Cloud },
          { id: "search", label: "搜索", icon: Search },
          { id: "sync", label: "一起听", icon: Radio, dot: isSyncConnected },
          { id: "settings", label: "设置", icon: Settings }
        ]
      : [
          { id: "sync", label: "一起听", icon: Radio, dot: isSyncConnected },
          { id: "search", label: "点歌", icon: Search },
          { id: "settings", label: "设置", icon: Settings }
        ];

  const grid = (
    <div
      className={`grid h-full ${items.length === 5 ? "grid-cols-5" : "grid-cols-3"} items-stretch px-1 pb-[var(--safe-area-bottom)] pt-0.5`}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active = activeNav === item.id;
        return (
          <button
            key={item.id}
            type="button"
            aria-current={active ? "page" : undefined}
            onClick={() => onSelectNav(item.id)}
            className={`mobile-app-navigation__item relative flex flex-col items-center justify-center gap-0.5 text-xs transition-colors duration-250 ease-out cursor-pointer ${
              active ? "mobile-app-navigation__item--active font-semibold" : ""
            }`}
          >
            <Icon size={19} strokeWidth={1.75} />
            <span>{item.label}</span>
            {item.dot ? (
              <span
                className="absolute right-1/3 top-1.5 h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: "var(--green-9)" }}
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );

  if (isSoftGlass) {
    return (
      <nav
        className="mobile-app-navigation fixed inset-x-2.5 bottom-[max(0.5rem,var(--safe-area-bottom))] z-[55] isolate h-[3.25rem] md:hidden"
        aria-label="主导航"
      >
        <Glass
          variant="regular"
          data-theme={softGlassMode}
          data-glisse-surface="true"
          className="h-full w-full"
          style={{ borderRadius: 22 }}
        >
          {grid}
        </Glass>
      </nav>
    );
  }

  return (
    <nav
      className="mobile-app-navigation fixed inset-x-0 bottom-0 z-[55] isolate h-[calc(3.25rem+var(--safe-area-bottom))] border-t-[0.5px] border-surface-border bg-background-secondary/95 backdrop-blur-xl md:hidden"
      aria-label="主导航"
    >
      {grid}
    </nav>
  );
}
