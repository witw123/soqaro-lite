import { useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Heart,
  Layers,
  ListPlus,
  Play,
  Plus,
  Search,
  X
} from "lucide-react";
import { playerBridge, isTauriRuntime } from "@/lib/bridge";
import { candidateToTrackItem, formatDurationMs, trackToSyncTrack } from "@/lib/format";
import { useLibraryStore } from "@/stores/library-store";
import { usePlayerStore } from "@/stores/player-store";
import type { BilibiliVideoParts, MusicProvider, TrackCandidate, TrackItem } from "@/lib/types";
import type { UnifiedAudioController } from "@/hooks/useAudioEngine";

const PROVIDERS: ReadonlyArray<{ id: MusicProvider; label: string }> = [
  { id: "bilibili", label: "哔哩哔哩" },
  { id: "netease", label: "网易云音乐" },
  { id: "qqmusic", label: "QQ 音乐" }
];

export function SearchView({ controller }: { controller: UnifiedAudioController }) {
  const [provider, setProvider] = useState<MusicProvider>("bilibili");
  const [keyword, setKeyword] = useState("");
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

  const runSearch = async (targetProvider: MusicProvider, queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    setPartsView(null);
    try {
      const items = await playerBridge.searchTracks(targetProvider, trimmed, {
        page: 1,
        pageSize: 25,
        lanBaseUrl
      });
      setResults(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "搜索失败");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runSearch(provider, keyword);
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

  const handlePlayCandidate = (candidate: TrackCandidate) => {
    const item = candidateToTrackItem(candidate);
    if (controller.isSyncMode) {
      const syncTrack = trackToSyncTrack(item);
      controller.sync.upsertTracks([syncTrack]);
      controller.sync.sendPlaybackCommand({ action: "play", trackId: syncTrack.id });
      return;
    }
    playTrack(item);
  };

  const handleQueueCandidate = (candidate: TrackCandidate) => {
    const item = candidateToTrackItem(candidate);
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

  const activeList = partsView ? partsView.parts : results;

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex rounded-lg p-0.5"
          style={{
            border: "0.5px solid var(--surface-border)",
            backgroundColor: "var(--background-secondary)"
          }}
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
                  if (keyword.trim()) void runSearch(p.id, keyword);
                }}
                className="rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors duration-[250ms] ease-out"
                style={{
                  backgroundColor: active ? "var(--accent-subtle)" : "transparent",
                  color: active ? "var(--accent-muted)" : "var(--foreground-muted)"
                }}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 min-w-[240px] max-w-xl items-center gap-2">
          <div
            className="flex flex-1 items-center gap-2 rounded-lg px-3 h-9"
            style={{
              border: "0.5px solid var(--surface-border)",
              backgroundColor: "var(--background-secondary)"
            }}
          >
            <Search size={15} className="shrink-0 text-foreground-muted" />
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
                }}
                className="text-foreground-muted hover:text-foreground cursor-pointer"
              >
                <X size={14} />
              </button>
            ) : null}
          </div>
          <button
            type="submit"
            disabled={loading || !keyword.trim()}
            className="h-9 rounded-lg px-4 text-xs font-medium text-white cursor-pointer transition-colors duration-[250ms] ease-out disabled:opacity-50"
            style={{ backgroundColor: "var(--accent)" }}
          >
            {loading ? "搜索中…" : "搜索"}
          </button>
        </form>
      </div>

      {error ? (
        <div
          className="rounded-lg px-3 py-2 text-xs"
          style={{
            border: "0.5px solid var(--red-6)",
            backgroundColor: "var(--red-3)",
            color: "var(--red-11)"
          }}
        >
          {error}
        </div>
      ) : null}

      {partsView ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2"
          style={{
            border: "0.5px solid var(--surface-border)",
            backgroundColor: "var(--background-secondary)"
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setPartsView(null)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-foreground-muted hover:text-foreground cursor-pointer"
              style={{ border: "0.5px solid var(--surface-border)" }}
            >
              <ArrowLeft size={13} />
              <span>返回</span>
            </button>
            <span className="truncate text-sm font-medium">{partsView.title}</span>
            <span className="shrink-0 text-xs text-foreground-muted">
              共 {partsView.pageCount} P
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleImportAllParts(partsView.parts)}
            className="rounded-md px-3 py-1 text-xs font-medium cursor-pointer"
            style={{
              backgroundColor: "var(--accent-subtle)",
              color: "var(--accent-muted)"
            }}
          >
            {controller.isSyncMode ? "全部加入房间" : "播放全部"}
          </button>
        </div>
      ) : null}

      <div className="app-scroll flex-1 overflow-y-auto">
        {loading || loadingParts ? (
          <div className="py-12 text-center text-xs text-foreground-muted">正在加载…</div>
        ) : activeList.length === 0 ? (
          <div className="py-16 text-center text-xs text-foreground-muted">
            {keyword.trim() ? "未找到相关曲目" : "输入关键词开始搜歌"}
          </div>
        ) : (
          <div
            className="divide-y rounded-xl overflow-hidden"
            style={{
              border: "0.5px solid var(--surface-border)",
              backgroundColor: "var(--background-secondary)"
            }}
          >
            {activeList.map((item) => {
              const trackItem = candidateToTrackItem(item);
              const liked = favorites.some((f) => f.id === trackItem.id);
              const hasMultiParts =
                !partsView &&
                item.provider === "bilibili" &&
                item.bvid &&
                (item.pageCount ?? 1) > 1;

              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-surface-hover transition-colors duration-[250ms] ease-out"
                >
                  <button
                    type="button"
                    onClick={() =>
                      hasMultiParts && item.bvid
                        ? void openBilibiliParts(item.bvid)
                        : handlePlayCandidate(item)
                    }
                    className="flex flex-1 min-w-0 items-center gap-3 text-left cursor-pointer"
                  >
                    {item.artworkUrl ? (
                      <img
                        src={item.artworkUrl}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="h-10 w-10 shrink-0 rounded-md object-cover"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-surface text-xs text-foreground-muted">
                        ♪
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-foreground">
                        {item.title}
                      </div>
                      <div className="flex items-center gap-2 text-xs text-foreground-muted truncate">
                        <span className="truncate">{item.artist}</span>
                        {item.durationMs > 0 ? (
                          <span className="shrink-0 tabular-nums">
                            {formatDurationMs(item.durationMs)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    {hasMultiParts && item.bvid ? (
                      <button
                        type="button"
                        onClick={() => void openBilibiliParts(item.bvid!)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs cursor-pointer"
                        style={{
                          border: "0.5px solid var(--surface-border)",
                          color: "var(--accent-muted)"
                        }}
                      >
                        <Layers size={13} />
                        <span>{item.pageCount}P</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      title="立即播放"
                      aria-label="立即播放"
                      onClick={() => handlePlayCandidate(item)}
                      className="flex h-7 w-7 items-center justify-center rounded-md text-foreground-muted hover:text-foreground hover:bg-surface-active cursor-pointer"
                    >
                      <Play size={14} />
                    </button>
                    <button
                      type="button"
                      title={controller.isSyncMode ? "加入房间队列" : "加入播放队列"}
                      aria-label={controller.isSyncMode ? "加入房间队列" : "加入播放队列"}
                      onClick={() => handleQueueCandidate(item)}
                      className="flex h-7 w-7 items-center justify-center rounded-md text-foreground-muted hover:text-foreground hover:bg-surface-active cursor-pointer"
                    >
                      <ListPlus size={14} />
                    </button>
                    {isDesktop ? (
                      <>
                        <button
                          type="button"
                          title={liked ? "取消喜欢" : "喜欢"}
                          aria-label={liked ? "取消喜欢" : "喜欢"}
                          onClick={() => void toggleFavorite(trackItem)}
                          className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-surface-active cursor-pointer"
                          style={{ color: liked ? "var(--red-9)" : "var(--foreground-muted)" }}
                        >
                          <Heart size={14} fill={liked ? "currentColor" : "none"} />
                        </button>
                        {playlists.length > 0 ? (
                          <button
                            type="button"
                            title="收藏到歌单"
                            aria-label="收藏到歌单"
                            onClick={() => setPlaylistPickerTrack(trackItem)}
                            className="flex h-7 w-7 items-center justify-center rounded-md text-foreground-muted hover:text-foreground hover:bg-surface-active cursor-pointer"
                          >
                            <Plus size={14} />
                          </button>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {playlistPickerTrack ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setPlaylistPickerTrack(null)}
        >
          <div
            className="w-full max-w-xs rounded-xl p-4 flex flex-col gap-3"
            style={{
              border: "0.5px solid var(--surface-border)",
              backgroundColor: "var(--background-secondary)"
            }}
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
            <div className="flex flex-col gap-1 max-h-60 overflow-y-auto app-scroll">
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
