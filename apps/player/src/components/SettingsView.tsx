import { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, HardDrive, LogOut, QrCode, RefreshCw, Trash2 } from "lucide-react";
import { Switch } from "glisse";
import { isTauriRuntime, playerBridge } from "@/lib/bridge";
import { formatBytes } from "@/lib/format";
import {
  THEME_PROFILES,
  UI_THEME_OPTIONS,
  isLightTheme,
  resolveTheme
} from "@/lib/theme-profiles";
import { useLibraryStore } from "@/stores/library-store";
import { usePlayerStore } from "@/stores/player-store";
import { useSettingsStore } from "@/stores/settings-store";
import type {
  AudioQuality,
  QrStartResult,
  ResolvedTheme,
  StorageBreakdown,
  ThemePreference
} from "@/lib/types";

const QUALITY_OPTIONS: ReadonlyArray<{ id: AudioQuality; label: string }> = [
  { id: "standard", label: "标准" },
  { id: "high", label: "较高" },
  { id: "exhigh", label: "极高" },
  { id: "lossless", label: "无损" },
  { id: "hires", label: "Hi-Res" }
];

const THEME_KEYS: ResolvedTheme[] = [
  "dark",
  "light",
  "sage-dark",
  "sage-light",
  "obsidian",
  "midnight-dark",
  "midnight-light",
  "paper"
];

export function SettingsView() {
  const theme = useSettingsStore((s) => s.theme);
  const uiTheme = useSettingsStore((s) => s.uiTheme);
  const playerStyle = useSettingsStore((s) => s.playerStyle);
  const disableArtworkColor = useSettingsStore((s) => s.disableArtworkColor);
  const quality = useSettingsStore((s) => s.quality);
  const showTranslation = useSettingsStore((s) => s.showTranslation);
  const showRomanized = useSettingsStore((s) => s.showRomanized);
  const setTheme = useSettingsStore((s) => s.setTheme);
  const setUiTheme = useSettingsStore((s) => s.setUiTheme);
  const setPlayerStyle = useSettingsStore((s) => s.setPlayerStyle);
  const setDisableArtworkColor = useSettingsStore((s) => s.setDisableArtworkColor);
  const setQuality = useSettingsStore((s) => s.setQuality);
  const setShowTranslation = useSettingsStore((s) => s.setShowTranslation);
  const setShowRomanized = useSettingsStore((s) => s.setShowRomanized);

  const accounts = useLibraryStore((s) => s.accounts);
  const refreshAccounts = useLibraryStore((s) => s.refreshAccounts);

  const desktopLyricsOpen = usePlayerStore((s) => s.desktopLyricsOpen);
  const setDesktopLyricsOpen = usePlayerStore((s) => s.setDesktopLyricsOpen);

  const [version, setVersion] = useState("3.0.0");
  const [storage, setStorage] = useState<StorageBreakdown | null>(null);
  const [loadingStorage, setLoadingStorage] = useState(false);

  const isDesktop = isTauriRuntime();
  const resolvedSystemMode = isLightTheme(resolveTheme("system")) ? "浅色" : "深色";
  const currentMode = isLightTheme(resolveTheme(theme)) ? "light" : "dark";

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

  const handleClearCache = async () => {
    await playerBridge.clearAudioCache();
    await refreshStorage();
  };

  const handleDeleteCacheFile = async (fileName: string) => {
    await playerBridge.removeCachedFile(fileName);
    await refreshStorage();
  };

  const isPortableMode = Boolean(
    storage?.dataDir && /[/\\]data$/i.test(storage.dataDir)
  );

  return (
    <div className="app-scroll flex h-full flex-col gap-4 overflow-y-auto pr-1">
      {/* Appearance */}
      <section
        className="rounded-xl p-4 flex flex-col gap-4"
        style={{
          border: "0.5px solid var(--surface-border)",
          backgroundColor: "var(--background-secondary)"
        }}
      >
        <h2 className="text-base font-semibold">外观</h2>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm">界面风格</span>
          <div
            className="inline-flex rounded-lg p-0.5"
            style={{
              border: "0.5px solid var(--surface-border)",
              backgroundColor: "var(--background)"
            }}
          >
            {UI_THEME_OPTIONS.map((opt) => {
              const active = uiTheme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setUiTheme(opt.id)}
                  className="rounded-md px-3 py-1 text-xs font-medium cursor-pointer transition-colors duration-[250ms] ease-out"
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
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm">播放器封面样式</span>
          <div
            className="inline-flex rounded-lg p-0.5"
            style={{
              border: "0.5px solid var(--surface-border)",
              backgroundColor: "var(--background)"
            }}
          >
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
                  className="rounded-md px-3 py-1 text-xs font-medium cursor-pointer transition-colors duration-[250ms] ease-out"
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
        </div>

        <div className="flex items-center justify-between gap-3" data-theme={currentMode}>
          <span className="text-sm">专辑封面动态取色</span>
          <Switch
            aria-label="专辑封面动态取色"
            checked={!disableArtworkColor}
            onCheckedChange={(checked) => setDisableArtworkColor(!checked)}
          />
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm">配色主题</span>
          <div className="grid gap-2 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
            <ThemeOptionButton
              id="system"
              label={`跟随系统（当前${resolvedSystemMode}）`}
              selected={theme === "system"}
              preview={THEME_PROFILES[resolveTheme("system")].preview}
              onSelect={setTheme}
            />
            {THEME_KEYS.map((key) => {
              const profile = THEME_PROFILES[key];
              return (
                <ThemeOptionButton
                  key={key}
                  id={key}
                  label={profile.label}
                  selected={theme === key}
                  preview={profile.preview}
                  onSelect={setTheme}
                />
              );
            })}
          </div>
        </div>
      </section>

      {/* Playback & Lyrics */}
      <section
        className="rounded-xl p-4 flex flex-col gap-4"
        style={{
          border: "0.5px solid var(--surface-border)",
          backgroundColor: "var(--background-secondary)"
        }}
      >
        <h2 className="text-base font-semibold">播放与歌词</h2>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm">优先音质</span>
          <div
            className="inline-flex flex-wrap rounded-lg p-0.5"
            style={{
              border: "0.5px solid var(--surface-border)",
              backgroundColor: "var(--background)"
            }}
          >
            {QUALITY_OPTIONS.map((q) => {
              const active = quality === q.id;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setQuality(q.id)}
                  className="rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors duration-[250ms] ease-out"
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
        </div>

        <div className="flex items-center justify-between gap-3" data-theme={currentMode}>
          <span className="text-sm">显示翻译歌词</span>
          <Switch
            aria-label="显示翻译歌词"
            checked={showTranslation}
            onCheckedChange={setShowTranslation}
          />
        </div>

        <div className="flex items-center justify-between gap-3" data-theme={currentMode}>
          <span className="text-sm">显示罗马音</span>
          <Switch
            aria-label="显示罗马音"
            checked={showRomanized}
            onCheckedChange={setShowRomanized}
          />
        </div>

        {isDesktop ? (
          <div className="flex items-center justify-between gap-3" data-theme={currentMode}>
            <span className="text-sm">桌面悬浮歌词</span>
            <Switch
              aria-label="桌面悬浮歌词"
              checked={desktopLyricsOpen}
              onCheckedChange={async () => {
                const visible = await playerBridge.toggleDesktopLyrics();
                setDesktopLyricsOpen(visible);
              }}
            />
          </div>
        ) : null}
      </section>

      {/* Third-Party Provider Accounts (Desktop Only) */}
      {isDesktop ? (
        <section
          className="rounded-xl p-4 flex flex-col gap-3"
          style={{
            border: "0.5px solid var(--surface-border)",
            backgroundColor: "var(--background-secondary)"
          }}
        >
          <h2 className="text-base font-semibold">第三方音乐账号</h2>
          <div className="grid gap-3 md:grid-cols-2">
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
        </section>
      ) : null}

      {/* Storage Space Breakdown (Desktop Only, aligned with 3d11d8df) */}
      {isDesktop ? (
        <section
          className="rounded-xl p-4 flex flex-col gap-3"
          style={{
            border: "0.5px solid var(--surface-border)",
            backgroundColor: "var(--background-secondary)"
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <HardDrive size={15} className="text-foreground-muted" />
              <h2 className="text-base font-semibold">存储空间</h2>
              {storage ? (
                <span
                  className="rounded px-1.5 py-0.5 text-xs"
                  style={{
                    border: "0.5px solid var(--surface-border)",
                    color: "var(--foreground-muted)"
                  }}
                >
                  {isPortableMode ? "便携目录" : "系统目录"}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void refreshStorage()}
                disabled={loadingStorage}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs cursor-pointer"
                style={{
                  border: "0.5px solid var(--surface-border)",
                  color: "var(--foreground-muted)"
                }}
              >
                <RefreshCw size={12} className={loadingStorage ? "animate-spin" : ""} />
                <span>刷新</span>
              </button>
              {storage && storage.audioCacheCount > 0 ? (
                <button
                  type="button"
                  onClick={() => void handleClearCache()}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs cursor-pointer"
                  style={{
                    border: "0.5px solid var(--red-6)",
                    color: "var(--red-11)"
                  }}
                >
                  <Trash2 size={12} />
                  <span>清空音频缓存</span>
                </button>
              ) : null}
            </div>
          </div>

          {storage ? (
            <>
              <div className="grid gap-2 sm:grid-cols-3">
                <StorageMetric label="总计占用" value={formatBytes(storage.totalBytes)} />
                <StorageMetric label="本地曲库与配置" value={formatBytes(storage.dbBytes)} />
                <StorageMetric
                  label={`音频缓存 (${storage.audioCacheCount} 项)`}
                  value={formatBytes(storage.audioCacheBytes)}
                />
              </div>

              <div className="text-xs text-foreground-muted font-mono truncate" title={storage.dataDir}>
                {storage.dataDir}
              </div>

              {storage.audioFiles.length > 0 ? (
                <div
                  className="divide-y rounded-lg max-h-48 overflow-y-auto app-scroll"
                  style={{
                    border: "0.5px solid var(--surface-border)",
                    backgroundColor: "var(--background)"
                  }}
                >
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
        </section>
      ) : null}

      {/* About */}
      <div className="flex items-center justify-between px-1 pb-2 text-xs text-foreground-muted">
        <span>Soqaro Lite</span>
        <span className="font-mono">v{version}</span>
      </div>
    </div>
  );
}

function ThemeOptionButton({
  id,
  label,
  selected,
  preview,
  onSelect
}: {
  id: ThemePreference;
  label: string;
  selected: boolean;
  preview: { bg: string; card: string; border: string; fg: string; accent: string };
  onSelect: (id: ThemePreference) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(id)}
      className="flex items-center justify-between gap-2 rounded-lg p-2 text-left text-xs cursor-pointer transition-colors duration-[250ms] ease-out"
      style={{
        border: `0.5px solid ${selected ? "var(--accent)" : "var(--surface-border)"}`,
        backgroundColor: selected ? "var(--accent-subtle)" : "var(--background)"
      }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span
          className="h-4 w-4 shrink-0 rounded-full"
          style={{
            background: `linear-gradient(135deg, ${preview.bg} 50%, ${preview.accent} 50%)`,
            border: `0.5px solid ${preview.border}`
          }}
        />
        <span className="truncate font-medium">{label}</span>
      </div>
      {selected ? <Check size={13} style={{ color: "var(--accent)" }} /> : null}
    </button>
  );
}

function StorageMetric({ label, value }: { label: string; value: string }) {
  return (
    <div
      className="rounded-lg p-3 flex flex-col gap-1"
      style={{
        border: "0.5px solid var(--surface-border)",
        backgroundColor: "var(--background)"
      }}
    >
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
      className="rounded-lg p-3 flex flex-col gap-3"
      style={{
        border: "0.5px solid var(--surface-border)",
        backgroundColor: "var(--background)"
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {status.avatarUrl ? (
            <img
              src={status.avatarUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="h-7 w-7 rounded-full object-cover shrink-0"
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
            className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs cursor-pointer"
            style={{
              border: "0.5px solid var(--surface-border)",
              color: "var(--red-11)"
            }}
          >
            <LogOut size={12} />
            <span>退出</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void startQr()}
            className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-white cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: "var(--accent)" }}
          >
            <QrCode size={12} />
            <span>{qr ? "刷新二维码" : "扫码登录"}</span>
          </button>
        )}
      </div>

      {qr ? (
        <div className="flex flex-col items-center gap-2 pt-1">
          <div className="rounded-lg bg-white p-2">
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
