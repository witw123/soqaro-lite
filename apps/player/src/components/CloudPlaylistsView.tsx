import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Cloud, LogOut, QrCode, RefreshCw, Search, X } from "lucide-react";
import { playerBridge } from "@/lib/bridge";
import { candidateToTrackItem, trackToSyncTrack } from "@/lib/format";
import { useLibraryStore } from "@/stores/library-store";
import { usePlayerStore } from "@/stores/player-store";
import type { ProviderPlaylistDetail, QrStartResult, TrackItem } from "@/lib/types";
import type { UnifiedAudioController } from "@/hooks/useAudioEngine";
import { PlaylistDetailPanel, SquarePlaylistCard } from "./library/PlaylistComponents";

type CloudProvider = "netease" | "qqmusic";

const CLOUD_PROVIDERS: ReadonlyArray<{ id: CloudProvider; label: string }> = [
  { id: "netease", label: "网易云音乐" },
  { id: "qqmusic", label: "QQ 音乐" }
];

export function CloudPlaylistsView({ controller }: { controller: UnifiedAudioController }) {
  const accounts = useLibraryStore((s) => s.accounts);
  const providerPlaylists = useLibraryStore((s) => s.providerPlaylists);
  const localPlaylists = useLibraryStore((s) => s.playlists);
  const favorites = useLibraryStore((s) => s.favorites);
  const refreshAccounts = useLibraryStore((s) => s.refreshAccounts);
  const refreshProviderPlaylists = useLibraryStore((s) => s.refreshProviderPlaylists);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const addTracksToPlaylist = useLibraryStore((s) => s.addTracksToPlaylist);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  const playTrack = usePlayerStore((s) => s.playTrack);
  const enqueueTrack = usePlayerStore((s) => s.enqueueTrack);

  const [provider, setProvider] = useState<CloudProvider>(() =>
    accounts.qqmusic.connected && !accounts.netease.connected ? "qqmusic" : "netease"
  );
  const [filterQuery, setFilterQuery] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [detail, setDetail] = useState<ProviderPlaylistDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [savingLocal, setSavingLocal] = useState(false);
  const [savedLocal, setSavedLocal] = useState(false);

  const [qr, setQr] = useState<QrStartResult | null>(null);
  const [qrMessage, setQrMessage] = useState<string | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const pollTimerRef = useRef<number | null>(null);

  const tabRefs = useRef<Partial<Record<CloudProvider, HTMLButtonElement | null>>>({});
  const neteaseTabId = useId();
  const qqTabId = useId();

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => stopPolling(), [stopPolling]);

  const activeAccount = accounts[provider];
  const activePlaylists = providerPlaylists[provider];
  const providerLabel = provider === "netease" ? "网易云音乐" : "QQ 音乐";

  const handleSelectProvider = (next: CloudProvider) => {
    if (next === provider) return;
    stopPolling();
    setQr(null);
    setQrMessage(null);
    setError(null);
    setDetail(null);
    setSavedLocal(false);
    setFilterQuery("");
    setProvider(next);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: CloudProvider) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next: CloudProvider = current === "netease" ? "qqmusic" : "netease";
    handleSelectProvider(next);
    tabRefs.current[next]?.focus();
  };

  const handleSyncPlaylists = useCallback(
    async (target: CloudProvider = provider) => {
      setSyncing(true);
      setError(null);
      try {
        await refreshProviderPlaylists(target, { throwOnError: true });
      } catch (err) {
        setError(err instanceof Error ? err.message : "同步歌单失败");
      } finally {
        setSyncing(false);
      }
    },
    [provider, refreshProviderPlaylists]
  );

  const handleStartQr = async () => {
    stopPolling();
    setQrLoading(true);
    setQrMessage(null);
    setError(null);
    const targetProvider = provider;
    try {
      const started = await playerBridge.startProviderQr(targetProvider);
      setQr(started);
      setQrMessage(`使用${providerLabel}手机端扫码登录`);
      pollTimerRef.current = window.setInterval(async () => {
        try {
          const poll = await playerBridge.pollProviderQr(targetProvider, started.attemptId);
          if (poll.status === "scanned") {
            setQrMessage("已扫码，请在手机上确认登录");
          } else if (poll.status === "connected") {
            stopPolling();
            setQr(null);
            setQrMessage(null);
            await refreshAccounts();
            await handleSyncPlaylists(targetProvider);
          } else if (poll.status === "expired" || poll.status === "failed") {
            stopPolling();
            setQr(null);
            setQrMessage(poll.message || "二维码已失效，请重新获取");
          }
        } catch {
          // Keep polling briefly across transient network glitches.
        }
      }, 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "获取登录二维码失败");
    } finally {
      setQrLoading(false);
    }
  };

  const handleLogout = async () => {
    stopPolling();
    setQr(null);
    setQrMessage(null);
    setDetail(null);
    setError(null);
    await playerBridge.logoutProvider(provider);
    await refreshAccounts();
  };

  const openPlaylistDetail = async (playlistId: string) => {
    setLoadingDetail(true);
    setError(null);
    setSavedLocal(false);
    try {
      const fetched = await playerBridge.getProviderPlaylistDetail(provider, playlistId);
      setDetail(fetched);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载歌单曲目失败");
    } finally {
      setLoadingDetail(false);
    }
  };

  const detailTracks = useMemo<TrackItem[]>(
    () => (detail ? detail.tracks.map(candidateToTrackItem) : []),
    [detail]
  );

  const filteredPlaylists = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return activePlaylists;
    return activePlaylists.filter(
      (pl) =>
        pl.title.toLowerCase().includes(q) ||
        (pl.creator && pl.creator.toLowerCase().includes(q))
    );
  }, [activePlaylists, filterQuery]);

  const playItems = (tracks: TrackItem[], startTrack?: TrackItem) => {
    if (tracks.length === 0) return;
    const target = startTrack ?? tracks[0];
    if (controller.isSyncMode) {
      const syncTracks = tracks.map(trackToSyncTrack);
      controller.sync.upsertTracks(syncTracks);
      controller.sync.sendPlaybackCommand({ action: "play", trackId: target.id });
      return;
    }
    playTrack(target, tracks);
  };

  const enqueueItems = (tracks: TrackItem[]) => {
    if (tracks.length === 0) return;
    if (controller.isSyncMode) {
      const syncTracks = tracks.map(trackToSyncTrack);
      controller.sync.upsertTracks(syncTracks);
      controller.sync.addToQueue(syncTracks.map((t) => t.id));
      return;
    }
    for (const t of tracks) enqueueTrack(t);
  };

  const handleSyncToLocal = async () => {
    if (!detail || detailTracks.length === 0) return;
    setSavingLocal(true);
    setError(null);
    try {
      const existing = localPlaylists.find((p) => p.title === detail.title);
      if (existing) {
        const existingIds = new Set(existing.tracks.map((t) => t.id));
        const delta = detailTracks.filter((t) => !existingIds.has(t.id));
        if (delta.length > 0) {
          await addTracksToPlaylist(existing.id, delta);
        }
      } else {
        const created = await createPlaylist(detail.title);
        await addTracksToPlaylist(created.id, detailTracks);
      }
      setSavedLocal(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "同步到本地歌单失败");
    } finally {
      setSavingLocal(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-semibold tracking-tight text-foreground">云歌单</h1>

          <div
            role="tablist"
            aria-label="音乐平台"
            className="inline-flex items-center gap-0.5 rounded-lg border border-surface-border bg-background-secondary p-0.5"
          >
            {CLOUD_PROVIDERS.map((item) => {
              const selected = provider === item.id;
              const connected = accounts[item.id].connected;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    tabRefs.current[item.id] = el;
                  }}
                  id={item.id === "netease" ? neteaseTabId : qqTabId}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => handleSelectProvider(item.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, item.id)}
                  className={`sync-room-tab relative inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-xs font-medium transition-colors duration-250 ease-out cursor-pointer ${
                    selected
                      ? "bg-surface-active text-foreground"
                      : "text-foreground-muted hover:bg-surface-hover hover:text-foreground"
                  }`}
                >
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor: connected ? "var(--green-9)" : "var(--slate-8)"
                    }}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {activeAccount.connected ? (
          <div className="flex flex-wrap items-center gap-2">
            {!detail && activePlaylists.length > 6 ? (
              <div className="flex h-8 w-44 items-center gap-1.5 rounded-lg border border-surface-border bg-background-secondary px-2.5 focus-within:border-accent">
                <Search size={13} aria-hidden="true" className="shrink-0 text-foreground-muted" />
                <input
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder="筛选歌单"
                  aria-label="筛选云歌单"
                  className="w-full bg-transparent text-xs text-foreground outline-none placeholder:text-foreground-muted"
                />
                {filterQuery ? (
                  <button
                    type="button"
                    aria-label="清空筛选"
                    onClick={() => setFilterQuery("")}
                    className="text-foreground-muted hover:text-foreground cursor-pointer"
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="hidden items-center gap-1.5 px-1 text-xs text-foreground-muted sm:inline-flex">
              {activeAccount.avatarUrl ? (
                <img
                  src={activeAccount.avatarUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-5 w-5 rounded-full border border-surface-border object-cover"
                />
              ) : null}
              <span className="max-w-28 truncate">{activeAccount.nickname || "已登录"}</span>
            </div>

            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSyncPlaylists()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-surface-border bg-background-secondary px-3 text-xs font-medium text-foreground transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                size={13}
                aria-hidden="true"
                className={syncing ? "animate-spin" : ""}
              />
              <span>{syncing ? "同步中…" : "同步歌单"}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label={`退出${providerLabel}账号`}
              title="退出登录"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-surface-border text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer"
              style={{ color: "var(--red-11)" }}
            >
              <LogOut size={13} aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </header>

      {error ? (
        <p
          role="alert"
          className="rounded-lg px-3.5 py-2 text-xs"
          style={{
            border: "0.5px solid var(--red-6)",
            backgroundColor: "var(--red-3)",
            color: "var(--red-11)"
          }}
        >
          {error}
        </p>
      ) : null}

      <div
        role="tabpanel"
        aria-labelledby={provider === "netease" ? neteaseTabId : qqTabId}
        className="app-scroll min-h-0 flex-1 overflow-y-auto pb-4"
      >
        {!activeAccount.connected ? (
          <div className="flex min-h-[22rem] flex-col items-center justify-center rounded-xl border border-surface-border bg-background-secondary/40 px-6 py-12 text-center">
            {qr ? (
              <div className="flex flex-col items-center gap-3.5">
                <div
                  className="rounded-xl p-3"
                  style={{
                    backgroundColor: "#ffffff",
                    border: "0.5px solid var(--surface-border)"
                  }}
                >
                  {qr.qrImageDataUrl ? (
                    <img src={qr.qrImageDataUrl} alt={`${providerLabel}登录二维码`} className="h-40 w-40" />
                  ) : qr.qrUrl ? (
                    <QRCodeSVG value={qr.qrUrl} size={160} level="M" />
                  ) : null}
                </div>
                {qrMessage ? (
                  <p className="text-xs text-foreground-muted">{qrMessage}</p>
                ) : null}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={qrLoading}
                    onClick={() => void handleStartQr()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-surface-border bg-background-secondary px-3 text-xs font-medium text-foreground transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw size={13} aria-hidden="true" className={qrLoading ? "animate-spin" : ""} />
                    <span>刷新二维码</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopPolling();
                      setQr(null);
                      setQrMessage(null);
                    }}
                    className="h-8 rounded-lg border border-surface-border px-3 text-xs text-foreground-muted transition-colors duration-250 ease-out hover:text-foreground cursor-pointer"
                  >
                    取消
                  </button>
                </div>
              </div>
            ) : (
              <>
                <Cloud size={26} aria-hidden="true" className="mb-3 text-foreground-muted/50" />
                <p className="text-sm font-medium text-foreground">登录{providerLabel}</p>
                {qrMessage ? (
                  <p className="mt-1.5 text-xs text-foreground-muted">{qrMessage}</p>
                ) : null}
                <button
                  type="button"
                  disabled={qrLoading}
                  onClick={() => void handleStartQr()}
                  className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg px-4 text-xs font-medium text-white cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: "var(--accent)" }}
                >
                  <QrCode size={14} aria-hidden="true" />
                  <span>{qrLoading ? "正在生成…" : "扫码同步歌单"}</span>
                </button>
              </>
            )}
          </div>
        ) : loadingDetail ? (
          <div className="py-16 text-center text-xs text-foreground-muted">正在加载歌单曲目…</div>
        ) : detail ? (
          <PlaylistDetailPanel
            title={detail.title}
            subtitle={`${providerLabel} / ${detailTracks.length} 首歌曲`}
            backLabel="返回云歌单"
            artworkUrls={[detail.coverUrl, ...detailTracks.map((t) => t.artworkUrl)]}
            tracks={detailTracks}
            activeTrackId={controller.activeTrack?.id}
            isSyncMode={controller.isSyncMode}
            isFavorite={(id) => favorites.some((f) => f.id === id)}
            onBack={() => {
              setDetail(null);
              setSavedLocal(false);
            }}
            onPlayAll={() => playItems(detailTracks)}
            onEnqueueAll={() => enqueueItems(detailTracks)}
            onSaveLocal={() => void handleSyncToLocal()}
            savingLocal={savingLocal}
            savedLocal={savedLocal}
            onRefreshTracks={() => void openPlaylistDetail(detail.providerPlaylistId)}
            refreshingTracks={loadingDetail}
            onPlayRow={(row) => {
              const found = detailTracks.find((t) => t.id === row.id);
              if (found) playItems(detailTracks, found);
            }}
            onEnqueueRow={(row) => {
              const found = detailTracks.find((t) => t.id === row.id);
              if (found) enqueueItems([found]);
            }}
            onToggleFavorite={(row) => {
              const found = detailTracks.find((t) => t.id === row.id);
              if (found) void toggleFavorite(found);
            }}
          />
        ) : filteredPlaylists.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-surface-border bg-background-secondary/40 px-6 py-16 text-center">
            <Cloud size={24} aria-hidden="true" className="mb-3 text-foreground-muted/50" />
            <p className="text-sm font-medium text-foreground">
              {filterQuery.trim()
                ? "未找到匹配的云歌单"
                : syncing
                  ? "正在同步歌单…"
                  : `暂无${providerLabel}歌单`}
            </p>
            {!filterQuery.trim() && !syncing ? (
              <button
                type="button"
                onClick={() => void handleSyncPlaylists()}
                className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg border border-surface-border bg-background-secondary px-3.5 text-xs font-medium text-foreground transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer"
              >
                <RefreshCw size={13} aria-hidden="true" />
                <span>重新同步</span>
              </button>
            ) : null}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {filteredPlaylists.map((pl) => (
              <SquarePlaylistCard
                key={pl.providerPlaylistId}
                title={pl.title}
                subtitle={`${pl.creator ? `${pl.creator} / ` : ""}${pl.trackCount} 首歌曲`}
                artworkUrls={[pl.coverUrl]}
                onOpen={() => void openPlaylistDetail(pl.providerPlaylistId)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
