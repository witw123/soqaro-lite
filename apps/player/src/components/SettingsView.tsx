import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode
} from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  Check,
  ExternalLink,
  HardDrive,
  Info,
  KeyRound,
  Layout,
  LogOut,
  PlayCircle,
  QrCode,
  RefreshCw,
  Search,
  Sliders,
  Trash2,
  X
} from "lucide-react";
import { Switch } from "glisse";
import { isTauriRuntime, playerBridge } from "@/lib/bridge";
import { formatBytes } from "@/lib/format";
import {
  THEME_PREFERENCES,
  THEME_PROFILES,
  UI_THEME_OPTIONS,
  getThemeLabel,
  isLightTheme,
  useResolvedTheme,
  useSystemPrefersLight
} from "@/lib/theme-profiles";
import { useLibraryStore } from "@/stores/library-store";
import { usePlayerStore } from "@/stores/player-store";
import { useSettingsStore } from "@/stores/settings-store";
import type { AudioQuality, QrStartResult, StorageBreakdown } from "@/lib/types";

type SettingsCategoryId =
  | "general"
  | "playback"
  | "appearance"
  | "accounts"
  | "storage"
  | "about";

interface SettingsCategoryConfig {
  id: SettingsCategoryId;
  label: string;
  description: string;
  icon: typeof Sliders;
  desktopOnly?: boolean;
}

const ALL_CATEGORIES: SettingsCategoryConfig[] = [
  { id: "general", label: "通用", description: "侧边栏、动效与默认设置偏好", icon: Sliders },
  { id: "playback", label: "播放策略", description: "音质、封面样式、取色与歌词显示", icon: PlayCircle },
  { id: "appearance", label: "界面外观", description: "界面材质风格与全局配色方案", icon: Layout },
  { id: "accounts", label: "第三方账号", description: "网易云音乐与 QQ 音乐扫码登录", icon: KeyRound, desktopOnly: true },
  { id: "storage", label: "存储管理", description: "本地数据目录、数据库与音频缓存明细", icon: HardDrive, desktopOnly: true },
  { id: "about", label: "关于", description: "客户端版本与项目信息", icon: Info }
];

const QUALITY_OPTIONS: ReadonlyArray<{ id: AudioQuality; label: string }> = [
  { id: "hires", label: "Hi-Res" },
  { id: "lossless", label: "无损" },
  { id: "exhigh", label: "极高" },
  { id: "high", label: "较高" },
  { id: "standard", label: "标准" }
];

interface SettingItemDef {
  id: string;
  categoryId: SettingsCategoryId;
  sectionTitle: string;
  label: string;
  keywords: string[];
  render: () => ReactNode;
}

export function SettingsView() {
  const theme = useSettingsStore((s) => s.theme);
  const uiTheme = useSettingsStore((s) => s.uiTheme);
  const playerStyle = useSettingsStore((s) => s.playerStyle);
  const disableArtworkColor = useSettingsStore((s) => s.disableArtworkColor);
  const sidebarCollapsed = useSettingsStore((s) => s.sidebarCollapsed);
  const reduceMotion = useSettingsStore((s) => s.reduceMotion);
  const quality = useSettingsStore((s) => s.quality);
  const showTranslation = useSettingsStore((s) => s.showTranslation);
  const showRomanized = useSettingsStore((s) => s.showRomanized);

  const setTheme = useSettingsStore((s) => s.setTheme);
  const setUiTheme = useSettingsStore((s) => s.setUiTheme);
  const setPlayerStyle = useSettingsStore((s) => s.setPlayerStyle);
  const setDisableArtworkColor = useSettingsStore((s) => s.setDisableArtworkColor);
  const setSidebarCollapsed = useSettingsStore((s) => s.setSidebarCollapsed);
  const setReduceMotion = useSettingsStore((s) => s.setReduceMotion);
  const setQuality = useSettingsStore((s) => s.setQuality);
  const setShowTranslation = useSettingsStore((s) => s.setShowTranslation);
  const setShowRomanized = useSettingsStore((s) => s.setShowRomanized);
  const resetDefaults = useSettingsStore((s) => s.resetDefaults);

  const accounts = useLibraryStore((s) => s.accounts);
  const refreshAccounts = useLibraryStore((s) => s.refreshAccounts);

  const desktopLyricsOpen = usePlayerStore((s) => s.desktopLyricsOpen);
  const setDesktopLyricsOpen = usePlayerStore((s) => s.setDesktopLyricsOpen);

  const isDesktop = isTauriRuntime();
  const categories = useMemo(
    () => ALL_CATEGORIES.filter((c) => !c.desktopOnly || isDesktop),
    [isDesktop]
  );

  const [activeCategory, setActiveCategory] = useState<SettingsCategoryId>("appearance");
  const [searchQuery, setSearchQuery] = useState("");
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [version, setVersion] = useState("3.0.0");
  const [storage, setStorage] = useState<StorageBreakdown | null>(null);
  const [loadingStorage, setLoadingStorage] = useState(false);

  const systemPrefersLight = useSystemPrefersLight();
  const resolvedTheme = useResolvedTheme(theme);
  const resolvedSystemMode = systemPrefersLight ? "浅色" : "深色";
  const currentMode = isLightTheme(resolvedTheme) ? "light" : "dark";

  const refreshStorage = useCallback(async () => {
    if (!isDesktop) return;
    setLoadingStorage(true);
    try {
      const data = await playerBridge.getStorageBreakdown();
      setStorage(data);
    } finally {
      setLoadingStorage(false);
    }
  }, [isDesktop]);

  useEffect(() => {
    if (!isDesktop) return;
    void playerBridge.getAppVersion().then(setVersion).catch(() => {});
    void refreshStorage();
  }, [isDesktop, refreshStorage]);

  const handleClearCache = useCallback(async () => {
    await playerBridge.clearAudioCache();
    await refreshStorage();
  }, [refreshStorage]);

  const handleDeleteCacheFile = useCallback(
    async (fileName: string) => {
      await playerBridge.removeCachedFile(fileName);
      await refreshStorage();
    },
    [refreshStorage]
  );

  const isPortableMode = Boolean(storage?.dataDir && /[/\\]data$/i.test(storage.dataDir));

  const items = useMemo<SettingItemDef[]>(() => {
    const activeColorProfile = THEME_PROFILES[resolvedTheme];
    const preview = activeColorProfile.preview;
    const isLightPreview = activeColorProfile.mode === "light";

    const list: SettingItemDef[] = [
      // ---------------- 通用 ----------------
      {
        id: "sidebarCollapsed",
        categoryId: "general",
        sectionTitle: "界面与行为",
        label: "侧边栏默认收纳",
        keywords: ["侧边栏", "导航栏", "收起", "展开", "sidebar"],
        render: () => (
          <SettingRow key="sidebarCollapsed" label="侧边栏默认收纳" description="桌面端优先为内容区留出空间">
            <div data-theme={currentMode}>
              <Switch
                aria-label="侧边栏默认收纳"
                checked={sidebarCollapsed}
                onCheckedChange={setSidebarCollapsed}
              />
            </div>
          </SettingRow>
        )
      },
      {
        id: "reduceMotion",
        categoryId: "general",
        sectionTitle: "界面与行为",
        label: "减少界面动画",
        keywords: ["动画", "动效", "性能", "省电", "motion"],
        render: () => (
          <SettingRow key="reduceMotion" label="减少界面动画" description="降低页面切换与播放器过渡动效">
            <div data-theme={currentMode}>
              <Switch
                aria-label="减少界面动画"
                checked={reduceMotion}
                onCheckedChange={setReduceMotion}
              />
            </div>
          </SettingRow>
        )
      },
      {
        id: "resetDefaults",
        categoryId: "general",
        sectionTitle: "界面与行为",
        label: "恢复默认设置",
        keywords: ["恢复默认", "重置", "初始化", "reset"],
        render: () => (
          <SettingRow key="resetDefaults" label="恢复默认设置" description="仅重置外观与播放偏好，不影响本地歌单与收藏">
            <button
              type="button"
              onClick={() => setConfirmResetOpen(true)}
              className="rounded-lg border border-surface-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-hover cursor-pointer"
            >
              恢复默认
            </button>
          </SettingRow>
        )
      },

      // ---------------- 播放策略 ----------------
      {
        id: "quality",
        categoryId: "playback",
        sectionTitle: "音频与播放器",
        label: "优先音质",
        keywords: ["音质", "无损", "极高", "hires", "flac", "quality"],
        render: () => (
          <SettingRow key="quality" label="优先音质" description="网易云音乐与 QQ 音乐优先解析的音质等级">
            <div className="inline-flex flex-wrap rounded-lg border-[0.5px] border-surface-border bg-background p-0.5">
              {QUALITY_OPTIONS.map((q) => {
                const active = quality === q.id;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setQuality(q.id)}
                    className="rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors duration-250 ease-out"
                    style={{
                      backgroundColor: active ? "var(--accent-subtle)" : "transparent",
                      color: active ? "var(--accent-muted)" : "var(--foreground-muted)"
                    }}
                  >
                    {q.label}
                  </button>
                );
              })}
            </div>
          </SettingRow>
        )
      },
      {
        id: "playerStyle",
        categoryId: "playback",
        sectionTitle: "音频与播放器",
        label: "播放器封面样式",
        keywords: ["封面", "黑胶", "唱片", "播放器", "vinyl"],
        render: () => (
          <SettingRow key="playerStyle" label="播放器封面样式" description="切换底部播放栏与沉浸式播放器的封面形态">
            <div className="inline-flex rounded-lg border-[0.5px] border-surface-border bg-background p-0.5">
              {(
                [
                  { id: "square-cover", label: "方形封面" },
                  { id: "vinyl", label: "黑胶唱片" }
                ] as const
              ).map((opt) => {
                const active = playerStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPlayerStyle(opt.id)}
                    className="rounded-md px-3 py-1 text-xs font-medium cursor-pointer transition-colors duration-250 ease-out"
                    style={{
                      backgroundColor: active ? "var(--accent-subtle)" : "transparent",
                      color: active ? "var(--accent-muted)" : "var(--foreground-muted)"
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </SettingRow>
        )
      },
      {
        id: "artworkColor",
        categoryId: "playback",
        sectionTitle: "音频与播放器",
        label: "专辑封面动态取色",
        keywords: ["取色", "封面颜色", "动态色彩", "背景色"],
        render: () => (
          <SettingRow key="artworkColor" label="专辑封面动态取色" description="根据当前曲目封面自动调整底部播放栏与沉浸页主色调">
            <div data-theme={currentMode}>
              <Switch
                aria-label="专辑封面动态取色"
                checked={!disableArtworkColor}
                onCheckedChange={(checked) => setDisableArtworkColor(!checked)}
              />
            </div>
          </SettingRow>
        )
      },
      {
        id: "lyricsTranslation",
        categoryId: "playback",
        sectionTitle: "歌词显示",
        label: "显示歌词翻译",
        keywords: ["歌词", "翻译", "外文"],
        render: () => (
          <SettingRow key="lyricsTranslation" label="显示歌词翻译" description="外语歌曲存在翻译时同步显示译文">
            <div data-theme={currentMode}>
              <Switch
                aria-label="显示歌词翻译"
                checked={showTranslation}
                onCheckedChange={setShowTranslation}
              />
            </div>
          </SettingRow>
        )
      },
      {
        id: "lyricsRomanized",
        categoryId: "playback",
        sectionTitle: "歌词显示",
        label: "显示罗马音",
        keywords: ["歌词", "罗马音", "音译"],
        render: () => (
          <SettingRow key="lyricsRomanized" label="显示罗马音" description="日韩等语种存在音译时同步显示">
            <div data-theme={currentMode}>
              <Switch
                aria-label="显示罗马音"
                checked={showRomanized}
                onCheckedChange={setShowRomanized}
              />
            </div>
          </SettingRow>
        )
      },
      ...(isDesktop
        ? [
            {
              id: "desktopLyrics",
              categoryId: "playback" as const,
              sectionTitle: "歌词显示",
              label: "桌面悬浮歌词",
              keywords: ["桌面歌词", "悬浮歌词", "置顶"],
              render: () => (
                <SettingRow key="desktopLyrics" label="桌面悬浮歌词" description="在桌面顶层显示独立透明逐字歌词窗口">
                  <div data-theme={currentMode}>
                    <Switch
                      aria-label="桌面悬浮歌词"
                      checked={desktopLyricsOpen}
                      onCheckedChange={async () => {
                        const visible = await playerBridge.toggleDesktopLyrics();
                        setDesktopLyricsOpen(visible);
                      }}
                    />
                  </div>
                </SettingRow>
              )
            }
          ]
        : []),

      // ---------------- 界面外观 (1:1 visual mini-preview cards) ----------------
      {
        id: "uiTheme",
        categoryId: "appearance",
        sectionTitle: "主题与色彩风格",
        label: "界面主题",
        keywords: ["界面主题", "材质", "默认", "柔光玻璃", "玻璃", "glass", "soft-glass"],
        render: () => (
          <SettingRow key="uiTheme" label="界面主题" description="切换界面材质风格，与下方配色方案独立生效" stacked>
            <div aria-label="界面主题" className="grid grid-cols-2 gap-2.5 w-full" role="group">
              {UI_THEME_OPTIONS.map((opt) => {
                const isSelected = uiTheme === opt.id;
                const isSoftGlass = opt.id === "soft-glass";
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setUiTheme(opt.id)}
                    className={`group flex flex-col rounded-lg p-2 text-left transition-colors duration-250 ease-out border-[0.5px] cursor-pointer ${
                      isSelected
                        ? "border-accent bg-surface-elevated text-foreground ring-1 ring-accent"
                        : "border-surface-border bg-surface text-foreground-muted hover:bg-surface-hover hover:text-foreground"
                    }`}
                  >
                    <div
                      aria-hidden="true"
                      className="relative h-16 w-full overflow-hidden rounded-[5px] p-1.5 flex flex-col justify-between"
                      style={{
                        backgroundColor: preview.bg,
                        ...(isSoftGlass
                          ? {
                              backgroundImage: `radial-gradient(85% 75% at 18% 15%, color-mix(in srgb, ${preview.accent} ${isLightPreview ? "24%" : "32%"}, transparent), transparent 70%), radial-gradient(75% 70% at 88% 85%, color-mix(in srgb, ${preview.border} ${isLightPreview ? "55%" : "42%"}, transparent), transparent 72%)`
                            }
                          : {}),
                        border: `0.5px solid ${preview.border}`
                      }}
                    >
                      <div
                        className="flex items-center justify-between px-1.5 py-1"
                        style={{
                          borderRadius: isSoftGlass ? "5px" : preview.badgeRadius,
                          backgroundColor: isSoftGlass
                            ? `color-mix(in srgb, ${preview.card} ${isLightPreview ? "72%" : "64%"}, transparent)`
                            : preview.card,
                          border: `0.5px solid ${
                            isSoftGlass
                              ? `color-mix(in srgb, #ffffff ${isLightPreview ? "72%" : "22%"}, ${preview.border})`
                              : preview.border
                          }`
                        }}
                      >
                        <div className="flex items-center gap-1">
                          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: preview.accent }} />
                          <span className="h-1 w-6 rounded-full" style={{ backgroundColor: preview.fg, opacity: 0.65 }} />
                        </div>
                        <span className="h-1.5 w-3 rounded-full" style={{ backgroundColor: preview.accent, opacity: 0.85 }} />
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {[0, 1].map((idx) => (
                          <div
                            key={idx}
                            className="p-1.5 space-y-1"
                            style={{
                              borderRadius: isSoftGlass ? "5px" : preview.frameRadius,
                              backgroundColor: isSoftGlass
                                ? `color-mix(in srgb, ${preview.stage} ${isLightPreview ? "68%" : "58%"}, transparent)`
                                : preview.card,
                              border: `0.5px solid ${
                                isSoftGlass
                                  ? `color-mix(in srgb, #ffffff ${isLightPreview ? "70%" : "20%"}, ${preview.border})`
                                  : preview.border
                              }`
                            }}
                          >
                            <div className="h-1 w-4/5 rounded-full" style={{ backgroundColor: preview.fg, opacity: 0.72 }} />
                            <div
                              className="h-1 w-1/2 rounded-full"
                              style={{ backgroundColor: idx === 0 ? preview.accent : preview.muted, opacity: 0.75 }}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="mt-2 flex w-full items-center justify-between gap-1.5 px-0.5">
                      <span className={`truncate text-xs ${isSelected ? "font-semibold text-foreground" : "font-medium"}`}>
                        {opt.label}
                      </span>
                      {isSelected ? <Check size={13} className="shrink-0 text-accent" /> : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </SettingRow>
        )
      },
      {
        id: "theme",
        categoryId: "appearance",
        sectionTitle: "主题与色彩风格",
        label: "主题风格",
        keywords: ["配色", "深空灰", "日间白", "灰绿", "黑曜红", "午夜", "晴空", "暖白", "跟随系统", "theme"],
        render: () => (
          <SettingRow key="theme" label="主题风格" description="选择全局 Radix UI Colors 配色方案" stacked>
            <div aria-label="主题预设" className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 w-full" role="group">
              {THEME_PREFERENCES.map((themeKey) => {
                const isSelected = theme === themeKey;
                const isSystem = themeKey === "system";
                const profile = THEME_PROFILES[isSystem ? "dark" : themeKey];
                const lightProfile = THEME_PROFILES.light;
                const p = profile.preview;
                const label = isSystem
                  ? `跟随系统（当前${resolvedSystemMode}）`
                  : getThemeLabel(themeKey);

                return (
                  <button
                    key={themeKey}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setTheme(themeKey)}
                    className={`group flex flex-col rounded-lg p-2 text-left transition-colors duration-250 ease-out border-[0.5px] cursor-pointer ${
                      isSelected
                        ? "border-accent bg-surface-elevated text-foreground ring-1 ring-accent"
                        : "border-surface-border bg-surface text-foreground-muted hover:bg-surface-hover hover:text-foreground"
                    }`}
                  >
                    <div
                      aria-hidden="true"
                      className="relative h-14 w-full overflow-hidden rounded-[5px] p-1.5 flex flex-col justify-between"
                      style={{
                        backgroundColor: p.bg,
                        ...(isSystem
                          ? { backgroundImage: "linear-gradient(135deg, #fcfcfd 49.5%, #111113 50.5%)" }
                          : {}),
                        border: `0.5px solid ${p.border}`
                      }}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className="h-2 w-8 rounded-sm"
                          style={{
                            backgroundColor: isSystem ? "#ffffff" : p.card,
                            border: `0.5px solid ${isSystem ? lightProfile.preview.border : p.border}`
                          }}
                        />
                        <span
                          className="h-2 w-4 rounded-sm"
                          style={{ backgroundColor: p.accent }}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        <div
                          className="p-1 space-y-1"
                          style={{
                            borderRadius: p.frameRadius,
                            backgroundColor: isSystem ? lightProfile.preview.card : p.card,
                            border: `0.5px solid ${isSystem ? lightProfile.preview.border : p.border}`
                          }}
                        >
                          <div
                            className="h-1 w-4/5 rounded-full"
                            style={{ backgroundColor: isSystem ? lightProfile.preview.fg : p.fg, opacity: 0.7 }}
                          />
                        </div>
                        <div
                          className="p-1 space-y-1"
                          style={{
                            borderRadius: p.frameRadius,
                            backgroundColor: p.card,
                            border: `0.5px solid ${p.border}`
                          }}
                        >
                          <div className="h-1 w-3/4 rounded-full" style={{ backgroundColor: p.fg, opacity: 0.7 }} />
                        </div>
                      </div>
                    </div>
                    <div className="mt-2 flex w-full items-center justify-between gap-1.5 px-0.5">
                      <span className={`truncate text-xs ${isSelected ? "font-semibold text-foreground" : "font-medium"}`}>
                        {label}
                      </span>
                      {isSelected ? <Check size={13} className="shrink-0 text-accent" /> : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </SettingRow>
        )
      }
    ];

    if (isDesktop) {
      list.push(
        {
          id: "providerAccounts",
          categoryId: "accounts",
          sectionTitle: "第三方音乐平台",
          label: "网易云音乐与 QQ 音乐扫码登录",
          keywords: ["网易云", "qq", "扫码", "登录", "账号", "歌单"],
          render: () => (
            <div key="providerAccounts" className="grid gap-3 py-3 md:grid-cols-2">
              <ProviderAccountCard
                provider="netease"
                title="网易云音乐"
                status={accounts.netease}
                onChanged={refreshAccounts}
              />
              <ProviderAccountCard
                provider="qqmusic"
                title="QQ 音乐"
                status={accounts.qqmusic}
                onChanged={refreshAccounts}
              />
            </div>
          )
        },
        {
          id: "storageBreakdown",
          categoryId: "storage",
          sectionTitle: "本地存储空间",
          label: "数据目录与音频缓存统计",
          keywords: ["存储", "空间", "缓存", "清理", "sqlite", "目录", "便携"],
          render: () => (
            <div key="storageBreakdown" className="flex flex-col gap-3 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">空间占用分布</span>
                  {storage ? (
                    <span className="rounded border border-surface-border px-1.5 py-0.5 text-xs text-foreground-muted">
                      {isPortableMode ? "便携目录" : "系统目录"}
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={loadingStorage}
                    onClick={() => void refreshStorage()}
                    className="inline-flex items-center gap-1 rounded-lg border border-surface-border px-2.5 py-1 text-xs text-foreground-muted hover:bg-surface-hover hover:text-foreground cursor-pointer"
                  >
                    <RefreshCw size={12} className={loadingStorage ? "animate-spin" : ""} />
                    <span>刷新</span>
                  </button>
                  {storage && storage.audioCacheCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => void handleClearCache()}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs cursor-pointer"
                      style={{ border: "0.5px solid var(--red-6)", color: "var(--red-11)" }}
                    >
                      <Trash2 size={12} />
                      <span>清空音频缓存</span>
                    </button>
                  ) : null}
                </div>
              </div>

              {storage ? (
                <>
                  {/* Proportional Usage Bar (aligned with 3d11d8df) */}
                  <div className="space-y-1.5">
                    <div className="flex h-2 w-full overflow-hidden rounded-full bg-surface-active">
                      <div
                        className="h-full transition-all duration-250"
                        style={{
                          width: `${storage.totalBytes > 0 ? Math.max(4, (storage.dbBytes / storage.totalBytes) * 100) : 0}%`,
                          backgroundColor: "var(--accent)"
                        }}
                        title={`数据库 ${formatBytes(storage.dbBytes)}`}
                      />
                      <div
                        className="h-full transition-all duration-250"
                        style={{
                          width: `${storage.totalBytes > 0 ? (storage.audioCacheBytes / storage.totalBytes) * 100 : 0}%`,
                          backgroundColor: "var(--green-9)"
                        }}
                        title={`音频缓存 ${formatBytes(storage.audioCacheBytes)}`}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-foreground-muted">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "var(--accent)" }} />
                        <span>曲库与配置 {formatBytes(storage.dbBytes)}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "var(--green-9)" }} />
                        <span>音频缓存 {formatBytes(storage.audioCacheBytes)}</span>
                      </span>
                    </div>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-3">
                    <StorageMetric label="总计占用" value={formatBytes(storage.totalBytes)} />
                    <StorageMetric label="本地曲库与配置" value={formatBytes(storage.dbBytes)} />
                    <StorageMetric
                      label={`音频缓存 (${storage.audioCacheCount} 项)`}
                      value={formatBytes(storage.audioCacheBytes)}
                    />
                  </div>

                  <div className="rounded-lg border border-surface-border bg-background px-3 py-2 text-xs font-mono text-foreground-muted truncate" title={storage.dataDir}>
                    {storage.dataDir}
                  </div>

                  {storage.audioFiles.length > 0 ? (
                    <div className="app-scroll max-h-52 overflow-y-auto divide-y divide-surface-border/50 rounded-lg border border-surface-border bg-background">
                      {storage.audioFiles.map((file) => (
                        <div
                          key={file.fileName}
                          className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs"
                        >
                          <span className="truncate font-mono">{file.fileName}</span>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="tabular-nums text-foreground-muted">
                              {formatBytes(file.sizeBytes)}
                            </span>
                            <button
                              type="button"
                              aria-label="删除缓存文件"
                              onClick={() => void handleDeleteCacheFile(file.fileName)}
                              className="text-foreground-muted hover:text-foreground cursor-pointer"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          )
        }
      );
    }

    list.push({
      id: "aboutApp",
      categoryId: "about",
      sectionTitle: "关于 Soqaro Lite",
      label: "版本信息",
      keywords: ["版本", "关于", "github", "开源", "about"],
      render: () => (
        <div key="aboutApp" className="flex flex-col gap-3 py-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold">Soqaro Lite</p>
              <p className="mt-0.5 text-xs text-foreground-muted">纯 Rust + Tauri 2 独立桌面音乐播放器</p>
            </div>
            <span className="rounded-md border border-surface-border bg-background px-2.5 py-1 text-xs font-mono">
              v{version}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => void playerBridge.openExternalUrl("https://github.com/witw123/soqaro-lite")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-surface-border bg-background px-3 py-1.5 text-xs text-foreground hover:bg-surface-hover cursor-pointer"
            >
              <ExternalLink size={13} />
              <span>GitHub 项目主页</span>
            </button>
          </div>
        </div>
      )
    });

    return list;
  }, [
    accounts.netease,
    accounts.qqmusic,
    currentMode,
    desktopLyricsOpen,
    disableArtworkColor,
    handleClearCache,
    handleDeleteCacheFile,
    isDesktop,
    isPortableMode,
    loadingStorage,
    playerStyle,
    quality,
    reduceMotion,
    refreshAccounts,
    refreshStorage,
    resolvedSystemMode,
    resolvedTheme,
    setDesktopLyricsOpen,
    setDisableArtworkColor,
    setPlayerStyle,
    setQuality,
    setReduceMotion,
    setShowRomanized,
    setShowTranslation,
    setSidebarCollapsed,
    setTheme,
    setUiTheme,
    showRomanized,
    showTranslation,
    sidebarCollapsed,
    storage,
    theme,
    uiTheme,
    version
  ]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;

  const matchingItems = useMemo(() => {
    if (!isSearching) return items.filter((item) => item.categoryId === activeCategory);
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(normalizedQuery) ||
        item.sectionTitle.toLowerCase().includes(normalizedQuery) ||
        item.keywords.some((kw) => kw.toLowerCase().includes(normalizedQuery))
    );
  }, [activeCategory, isSearching, items, normalizedQuery]);

  const groupedSections = useMemo(() => {
    const groups: Array<{ categoryId: SettingsCategoryId; sectionTitle: string; items: SettingItemDef[] }> = [];
    for (const item of matchingItems) {
      const existing = groups.find(
        (g) => g.categoryId === item.categoryId && g.sectionTitle === item.sectionTitle
      );
      if (existing) existing.items.push(item);
      else groups.push({ categoryId: item.categoryId, sectionTitle: item.sectionTitle, items: [item] });
    }
    return groups;
  }, [matchingItems]);

  const activeCategoryMeta = categories.find((c) => c.id === activeCategory);

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Top Header + Settings Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold tracking-tight">设置</h1>
        <div className="flex items-center gap-2 rounded-xl border border-surface-border bg-background-secondary px-3 h-9 w-full sm:w-64 focus-within:border-accent transition-colors">
          <Search size={14} className="shrink-0 text-foreground-muted" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索设置项"
            className="w-full bg-transparent text-xs text-foreground outline-none placeholder:text-foreground-muted"
          />
          {searchQuery ? (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => setSearchQuery("")}
              className="text-foreground-muted hover:text-foreground cursor-pointer"
            >
              <X size={13} />
            </button>
          ) : null}
        </div>
      </div>

      {/* Mobile Category Pill Tabs */}
      {!isSearching ? (
        <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar md:hidden">
          {categories.map((cat) => {
            const Icon = cat.icon;
            const selected = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  selected
                    ? "bg-accent-subtle text-accent-muted font-semibold"
                    : "text-foreground-muted hover:bg-surface-hover"
                }`}
              >
                <Icon size={14} />
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* 2-Column Body (1:1 with original SettingsPage) */}
      <div className="flex min-h-0 flex-1 gap-6">
        <aside className="hidden w-48 shrink-0 flex-col gap-1 md:flex" aria-label="设置分类">
          {categories.map((cat) => {
            const Icon = cat.icon;
            const selected = !isSearching && activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setActiveCategory(cat.id);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors duration-250 ease-out cursor-pointer ${
                  selected
                    ? "bg-accent-subtle text-accent-muted font-semibold"
                    : "text-foreground-muted hover:bg-surface-hover hover:text-foreground"
                }`}
              >
                <Icon size={15} className="shrink-0" />
                <span>{cat.label}</span>
              </button>
            );
          })}
        </aside>

        <section className="app-scroll min-w-0 flex-1 space-y-5 overflow-y-auto pr-1 pb-6">
          {isSearching ? (
            <div className="flex items-center justify-between rounded-lg border border-surface-border bg-surface/40 px-3.5 py-2 text-xs text-foreground-muted">
              <span>
                搜索 “<strong className="text-foreground">{searchQuery}</strong>” 共匹配{" "}
                {matchingItems.length} 项
              </span>
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="text-accent hover:underline cursor-pointer"
              >
                清除
              </button>
            </div>
          ) : activeCategoryMeta ? (
            <div className="hidden border-b border-surface-border/60 pb-2 md:block">
              <h2 className="text-sm font-semibold text-foreground">{activeCategoryMeta.label}</h2>
              <p className="mt-0.5 text-xs text-foreground-muted">{activeCategoryMeta.description}</p>
            </div>
          ) : null}

          {isSearching && matchingItems.length === 0 ? (
            <div className="rounded-xl border border-surface-border bg-surface/30 py-14 text-center text-xs text-foreground-muted">
              未找到匹配的设置项
            </div>
          ) : (
            groupedSections.map((group) => (
              <SettingsSection
                key={`${group.categoryId}-${group.sectionTitle}`}
                title={group.sectionTitle}
                badge={
                  isSearching
                    ? categories.find((c) => c.id === group.categoryId)?.label
                    : undefined
                }
              >
                {group.items.map((item) => item.render())}
              </SettingsSection>
            ))
          )}
        </section>
      </div>

      {/* Confirm Reset Dialog */}
      {confirmResetOpen ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
          onClick={() => setConfirmResetOpen(false)}
        >
          <div
            className="w-full max-w-xs rounded-xl border border-surface-border bg-background-secondary p-4 flex flex-col gap-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold">恢复默认设置</h3>
            <p className="text-xs text-foreground-muted">
              将重置界面主题、配色与播放偏好，本地歌单与收藏不会被删除。
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="h-8 rounded-lg border border-surface-border px-3 text-xs text-foreground-muted hover:text-foreground cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  resetDefaults();
                  setConfirmResetOpen(false);
                }}
                className="h-8 rounded-lg px-3.5 text-xs font-medium text-white cursor-pointer"
                style={{ backgroundColor: "var(--red-9)" }}
              >
                恢复默认
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SettingsSection({
  title,
  badge,
  children
}: {
  title: string;
  badge?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-surface-border bg-surface/40 p-4 sm:p-5">
      <div className="mb-2 flex items-center gap-2">
        {badge ? (
          <span className="rounded bg-accent-subtle px-1.5 py-0.5 text-xs font-medium text-accent-muted">
            {badge}
          </span>
        ) : null}
        <h3 className="text-xs font-medium text-foreground-muted">{title}</h3>
      </div>
      <div className="divide-y divide-surface-border/50">{children}</div>
    </section>
  );
}

function SettingRow({
  label,
  description,
  children,
  stacked = false
}: {
  label: string;
  description: string;
  children: ReactNode;
  stacked?: boolean;
}) {
  if (stacked) {
    return (
      <div className="py-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground">{label}</p>
          <p className="mt-0.5 text-xs text-foreground-muted">{description}</p>
        </div>
        <div className="mt-2.5 w-full">{children}</div>
      </div>
    );
  }
  return (
    <div className="flex min-h-12 items-center justify-between gap-3 py-2.5">
      <div className="min-w-0 pr-2">
        <p className="text-sm font-medium text-foreground">{label}</p>
        <p className="mt-0.5 text-xs text-foreground-muted">{description}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function StorageMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-surface-border bg-background p-3 flex flex-col gap-1">
      <span className="text-xs text-foreground-muted">{label}</span>
      <span className="text-sm font-semibold tabular-nums">{value}</span>
    </div>
  );
}

function ProviderAccountCard({
  provider,
  title,
  status,
  onChanged
}: {
  provider: "netease" | "qqmusic";
  title: string;
  status: { connected: boolean; nickname: string | null; avatarUrl: string | null };
  onChanged: () => Promise<void>;
}) {
  const [qr, setQr] = useState<QrStartResult | null>(null);
  const [qrMessage, setQrMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const timerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => () => stopPolling(), []);

  const startQr = async () => {
    stopPolling();
    setBusy(true);
    setQrMessage(null);
    try {
      const started = await playerBridge.startProviderQr(provider);
      setQr(started);
      setQrMessage("请使用手机端扫码确认登录");
      timerRef.current = window.setInterval(async () => {
        try {
          const poll = await playerBridge.pollProviderQr(provider, started.attemptId);
          if (poll.status === "scanned") {
            setQrMessage("已扫码，请在手机上确认");
          } else if (poll.status === "connected") {
            stopPolling();
            setQr(null);
            setQrMessage(null);
            await onChanged();
          } else if (poll.status === "expired" || poll.status === "failed") {
            stopPolling();
            setQr(null);
            setQrMessage(poll.message || "二维码已失效，请重新获取");
          }
        } catch {
          // keep polling briefly
        }
      }, 2000);
    } catch (err) {
      setQrMessage(err instanceof Error ? err.message : "获取二维码失败");
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    stopPolling();
    setQr(null);
    await playerBridge.logoutProvider(provider);
    await onChanged();
  };

  return (
    <div
      className="rounded-xl border border-surface-border bg-background p-3.5 flex flex-col gap-3"
      style={{ "--card-border": "var(--surface-border)" } as CSSProperties}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {status.avatarUrl ? (
            <img
              src={status.avatarUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-full object-cover shrink-0 border border-surface-border"
            />
          ) : null}
          <div className="min-w-0">
            <div className="text-sm font-medium">{title}</div>
            <div className="text-xs text-foreground-muted truncate">
              {status.connected ? status.nickname || "已登录" : "未登录"}
            </div>
          </div>
        </div>

        {status.connected ? (
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-1 rounded-lg border border-surface-border px-2.5 py-1 text-xs cursor-pointer"
            style={{ color: "var(--red-11)" }}
          >
            <LogOut size={12} />
            <span>退出</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void startQr()}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-white cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: "var(--accent)" }}
          >
            <QrCode size={12} />
            <span>{qr ? "刷新二维码" : "扫码登录"}</span>
          </button>
        )}
      </div>

      {qr ? (
        <div className="flex flex-col items-center gap-2 pt-1">
          <div className="rounded-lg border-[0.5px] border-surface-border bg-white p-2">
            {qr.qrImageDataUrl ? (
              <img src={qr.qrImageDataUrl} alt="登录二维码" className="h-32 w-32" />
            ) : qr.qrUrl ? (
              <QRCodeSVG value={qr.qrUrl} size={128} level="M" />
            ) : null}
          </div>
        </div>
      ) : null}

      {qrMessage ? <div className="text-xs text-foreground-muted text-center">{qrMessage}</div> : null}
    </div>
  );
}
