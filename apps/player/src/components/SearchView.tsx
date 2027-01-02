import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { playerBridge, isTauriRuntime } from "@/lib/bridge";
import { candidateToTrackItem, trackToSyncTrack } from "@/lib/format";
import { useLibraryStore } from "@/stores/library-store";
import { usePlayerStore } from "@/stores/player-store";
import type { BilibiliVideoParts, MusicProvider, TrackCandidate, TrackItem } from "@/lib/types";
import type { UnifiedAudioController } from "@/hooks/useAudioEngine";
import { TrackTable, type TrackTableRow } from "./library/TrackTable";
import { getArtworkSourceUrl } from "./player/artwork-colors";

const PROVIDERS: ReadonlyArray<{ id: MusicProvider; label: string; dotColor: string }> = [
  { id: "netease", label: "网易云音乐", dotColor: "var(--red-9)" },
  { id: "qqmusic", label: "QQ 音乐", dotColor: "var(--green-9)" },
  { id: "bilibili", label: "哔哩哔哩", dotColor: "var(--pink-9)" }
];

export function SearchView({
  controller,
  initialQuery = "",
  onConsumedInitialQuery
}: {
  controller: UnifiedAudioController;
  initialQuery?: string;
  onConsumedInitialQuery?: () => void;
}) {
  const [provider, setProvider] = useState<MusicProvider>("bilibili");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<TrackCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [partsView, setPartsView] = useState<BilibiliVideoParts | null>(null);
  const [loadingParts, setLoadingParts] = useState(false);
  const [playlistPickerTrack, setPlaylistPickerTrack] = useState<TrackItem | null>(null);

  const playlists = useLibraryStore((s) => s.playlists);
  const favorites = useLibraryStore((s) => s.favorites);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const addTracksToPlaylist = useLibraryStore((s) => s.addTracksToPlaylist);

  const playTrack = usePlayerStore((s) => s.playTrack);
  const enqueueTrack = usePlayerStore((s) => s.enqueueTrack);

  const isDesktop = isTauriRuntime();
  const lanBaseUrl =
    !isDesktop || (controller.isSyncMode && !controller.sync.isHosting)
      ? controller.sync.state.serverHttpUrl
      : null;

  const runSearch = useCallback(
    async (targetProvider: MusicProvider, queryText: string, targetPage = 1) => {
      const trimmed = queryText.trim();
      if (!trimmed) return;
      setLoading(true);
      setError(null);
      setPartsView(null);
      setPage(targetPage);
      try {
        const items = await playerBridge.searchTracks(targetProvider, trimmed, {
          page: targetPage,
          pageSize: 25,
          lanBaseUrl
        });
        setResults(items);
      } catch (err) {
        setError(err instanceof Error ? err.message : "搜索失败");
      } finally {
        setLoading(false);
      }
    },
    [lanBaseUrl]
  );

  useEffect(() => {
    const trimmed = initialQuery.trim();
    if (!trimmed) return;
    setKeyword(trimmed);
    void runSearch(provider, trimmed, 1);
    onConsumedInitialQuery?.();
  }, [initialQuery, onConsumedInitialQuery, provider, runSearch]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runSearch(provider, keyword, 1);
  };

  const openBilibiliParts = async (bvid: string) => {
    setLoadingParts(true);
    setError(null);
    try {
      const detail = await playerBridge.getBilibiliParts(bvid, lanBaseUrl);
      setPartsView(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "读取分 P 失败");
    } finally {
      setLoadingParts(false);
    }
  };

  const activeCandidates = partsView ? partsView.parts : results;

  const candidateById = useMemo(() => {
    const map = new Map<string, TrackCandidate>();
    for (const c of activeCandidates) map.set(c.id, c);
    return map;
  }, [activeCandidates]);

  const rows = useMemo<TrackTableRow[]>(
    () =>
      activeCandidates.map((c) => ({
        id: c.id,
        provider: c.provider,
        providerTrackId: c.providerTrackId,
        title: c.title,
        artist: c.artist,
        album: c.album,
        durationMs: c.durationMs,
        artworkUrl: c.artworkUrl,
        bvid: c.bvid,
        pageCount: partsView ? 1 : c.pageCount
      })),
    [activeCandidates, partsView]
  );

  const handlePlayRow = (row: TrackTableRow) => {
    const cand = candidateById.get(row.id);
    if (!cand) return;
    const item = candidateToTrackItem(cand);
    if (controller.isSyncMode) {
      const syncTrack = trackToSyncTrack(item);
      controller.sync.upsertTracks([syncTrack]);
      controller.sync.sendPlaybackCommand({ action: "play", trackId: syncTrack.id });
      return;
    }
    playTrack(item);
  };

  const handleEnqueueRow = (row: TrackTableRow) => {
    const cand = candidateById.get(row.id);
    if (!cand) return;
    const item = candidateToTrackItem(cand);
    if (controller.isSyncMode) {
      const syncTrack = trackToSyncTrack(item);
      controller.sync.upsertTracks([syncTrack]);
      controller.sync.addToQueue([syncTrack.id]);
      return;
    }
    enqueueTrack(item);
  };

  const handleImportAllParts = (parts: TrackCandidate[]) => {
    const items = parts.map(candidateToTrackItem);
    if (items.length === 0) return;
    if (controller.isSyncMode) {
      const syncTracks = items.map(trackToSyncTrack);
      controller.sync.upsertTracks(syncTracks);
      controller.sync.addToQueue(syncTracks.map((t) => t.id));
      return;
    }
    playTrack(items[0], items);
  };

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Top Search Bar + Provider Selector (aligned with original ProviderSearchPage) */}
      <div className="flex flex-col gap-3">
        <form onSubmit={handleSubmit} className="flex w-full items-center gap-2">
          <div className="flex flex-1 items-center gap-2.5 rounded-xl border border-surface-border bg-background-secondary px-3.5 h-10 focus-within:border-accent transition-colors">
            <Search size={16} className="shrink-0 text-foreground-muted" />
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={
                provider === "bilibili"
                  ? "搜索歌曲、歌手或粘贴 BV 号"
                  : "搜索歌曲、歌手或专辑"
              }
              className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-foreground-muted"
            />
            {keyword ? (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={() => {
                  setKeyword("");
                  setResults([]);
                  setPartsView(null);
                  setPage(1);
                }}
                className="text-foreground-muted hover:text-foreground cursor-pointer"
              >
                <X size={15} />
              </button>
            ) : null}
          </div>
          <button
            type="submit"
            disabled={loading || !keyword.trim()}
            className="h-10 rounded-xl px-5 text-xs font-medium text-white cursor-pointer transition-colors duration-250 ease-out disabled:opacity-50"
            style={{ backgroundColor: "var(--accent)" }}
          >
            {loading ? "搜索中…" : "搜索"}
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="inline-flex items-center gap-0.5 rounded-lg border-[0.5px] border-surface-border bg-background-secondary p-0.5"
            role="tablist"
            aria-label="音乐平台"
          >
            {PROVIDERS.map((p) => {
              const active = provider === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setProvider(p.id);
                    setPartsView(null);
                    setPage(1);
                    if (keyword.trim()) void runSearch(p.id, keyword, 1);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-250 ease-out cursor-pointer ${
                    active
                      ? "bg-surface-active text-foreground font-semibold"
                      : "text-foreground-muted hover:bg-surface-hover hover:text-foreground"
                  }`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: p.dotColor }}
                  />
                  <span>{p.label}</span>
                </button>
              );
            })}
          </div>

          {!partsView && results.length > 0 ? (
            <div className="flex items-center gap-1.5 text-xs text-foreground-muted">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => void runSearch(provider, keyword, page - 1)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-surface-border hover:bg-surface-hover disabled:opacity-35 cursor-pointer"
                aria-label="上一页"
              >
                <ChevronLeft size={14} />
              </button>
              <span className="px-1.5 tabular-nums">第 {page} 页</span>
              <button
                type="button"
                disabled={results.length < 20 || loading}
                onClick={() => void runSearch(provider, keyword, page + 1)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-surface-border hover:bg-surface-hover disabled:opacity-35 cursor-pointer"
                aria-label="下一页"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {error ? (
        <div
          className="rounded-xl px-3.5 py-2.5 text-xs"
          style={{
            border: "0.5px solid var(--red-6)",
            backgroundColor: "var(--red-3)",
            color: "var(--red-11)"
          }}
        >
          {error}
        </div>
      ) : null}

      {/* Bilibili Multi-P Detail Hero */}
      {partsView ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border bg-surface/40 p-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setPartsView(null)}
              className="inline-flex items-center gap-1 rounded-lg border border-surface-border px-2.5 py-1.5 text-xs text-foreground-muted hover:bg-surface-hover hover:text-foreground cursor-pointer"
            >
              <ArrowLeft size={13} />
              <span>返回</span>
            </button>
            {partsView.artworkUrl ? (
              <img
                src={getArtworkSourceUrl(partsView.artworkUrl)}
                alt=""
                referrerPolicy="no-referrer"
                className="h-11 w-11 shrink-0 rounded-lg border border-surface-border object-cover"
              />
            ) : null}
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{partsView.title}</div>
              <div className="mt-0.5 text-xs text-foreground-muted">
                {partsView.artist} / 共 {partsView.pageCount} P
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleImportAllParts(partsView.parts)}
            className="rounded-lg px-3.5 py-1.5 text-xs font-medium text-white cursor-pointer"
            style={{ backgroundColor: "var(--accent)" }}
          >
            {controller.isSyncMode ? "全部加入房间" : "播放全部"}
          </button>
        </div>
      ) : null}

      <div className="app-scroll flex-1 overflow-y-auto pb-4">
        {loading || loadingParts ? (
          <div className="py-16 text-center text-xs text-foreground-muted">正在加载…</div>
        ) : (
          <TrackTable
            rows={rows}
            activeTrackId={controller.activeTrack?.id}
            emptyText={keyword.trim() ? "未找到相关曲目" : "输入关键词开始搜索"}
            showDesktopActions={isDesktop}
            isSyncMode={controller.isSyncMode}
            isFavorite={(id) => favorites.some((f) => f.id === id)}
            onPlay={handlePlayRow}
            onEnqueue={handleEnqueueRow}
            onToggleFavorite={(row) => {
              const cand = candidateById.get(row.id);
              if (cand) void toggleFavorite(candidateToTrackItem(cand));
            }}
            onAddToPlaylist={
              playlists.length > 0
                ? (row) => {
                    const cand = candidateById.get(row.id);
                    if (cand) setPlaylistPickerTrack(candidateToTrackItem(cand));
                  }
                : undefined
            }
            onOpenBilibiliParts={(row) => {
              if (row.bvid) void openBilibiliParts(row.bvid);
            }}
          />
        )}
      </div>

      {/* Add to Local Playlist Dialog */}
      {playlistPickerTrack ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
          onClick={() => setPlaylistPickerTrack(null)}
        >
          <div
            className="w-full max-w-xs rounded-xl border border-surface-border bg-background-secondary p-4 flex flex-col gap-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">添加到本地歌单</span>
              <button
                type="button"
                aria-label="关闭"
                onClick={() => setPlaylistPickerTrack(null)}
                className="text-foreground-muted hover:text-foreground cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
            <div className="app-scroll flex flex-col gap-1 max-h-60 overflow-y-auto">
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={async () => {
                    await addTracksToPlaylist(pl.id, [playlistPickerTrack]);
                    setPlaylistPickerTrack(null);
                  }}
                  className="flex items-center justify-between rounded-lg px-3 py-2 text-left text-xs hover:bg-surface-hover cursor-pointer"
                >
                  <span className="truncate font-medium">{pl.title}</span>
                  <span className="text-foreground-muted">{pl.tracks.length} 首</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
