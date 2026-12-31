import {
  Heart,
  ListMusic,
  Mic2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Subtitles,
  Trash2,
  Volume2,
  VolumeX,
  X
} from "lucide-react";
import { isTauriRuntime, playerBridge } from "@/lib/bridge";
import { formatDurationMs } from "@/lib/format";
import { SoftGlassSurface } from "@/components/SoftGlassSurface";
import { useLibraryStore } from "@/stores/library-store";
import { usePlayerStore } from "@/stores/player-store";
import type { UnifiedAudioController } from "@/hooks/useAudioEngine";

export function BottomPlayer({ controller }: { controller: UnifiedAudioController }) {
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const playMode = usePlayerStore((s) => s.playMode);
  const resolving = usePlayerStore((s) => s.resolving);
  const errorMessage = usePlayerStore((s) => s.errorMessage);
  const lyricsOpen = usePlayerStore((s) => s.lyricsOpen);
  const queueOpen = usePlayerStore((s) => s.queueOpen);
  const desktopLyricsOpen = usePlayerStore((s) => s.desktopLyricsOpen);

  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const setLyricsOpen = usePlayerStore((s) => s.setLyricsOpen);
  const setQueueOpen = usePlayerStore((s) => s.setQueueOpen);
  const setDesktopLyricsOpen = usePlayerStore((s) => s.setDesktopLyricsOpen);
  const setCurrentIndex = usePlayerStore((s) => s.setCurrentIndex);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const clearQueue = usePlayerStore((s) => s.clearQueue);

  const favorites = useLibraryStore((s) => s.favorites);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  const isDesktop = isTauriRuntime();
  const track = controller.activeTrack;
  const activeMode = controller.isSyncMode
    ? controller.sync.state.snapshot?.playback.mode ?? "sequence"
    : playMode;
  const liked = Boolean(track && favorites.some((f) => f.id === track.id));

  const syncSnapshot = controller.sync.state.snapshot;
  const drawerItems = controller.isSyncMode && syncSnapshot
    ? syncSnapshot.queue
        .map((q) => {
          const t = syncSnapshot.tracks.find((tr) => tr.id === q.trackId);
          return t
            ? {
                key: q.id,
                trackId: t.id,
                title: t.title,
                artist: t.artist,
                durationMs: t.durationMs,
                isActive: syncSnapshot.playback.trackId === t.id
              }
            : null;
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
    : queue.map((t, idx) => ({
        key: t.id,
        trackId: t.id,
        title: t.title,
        artist: t.artist,
        durationMs: t.durationMs,
        isActive: idx === currentIndex,
        index: idx
      }));

  return (
    <>
      {queueOpen ? (
        <div
          className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-xl overflow-hidden flex flex-col max-h-[60vh]"
          style={{
            border: "0.5px solid var(--surface-border)",
            backgroundColor: "var(--background-secondary)"
          }}
        >
          <div
            className="flex items-center justify-between px-3 py-2.5"
            style={{ borderBottom: "0.5px solid var(--surface-border)" }}
          >
            <span className="text-xs font-semibold">
              {controller.isSyncMode ? "房间播放队列" : "播放队列"} ({drawerItems.length})
            </span>
            <div className="flex items-center gap-2">
              {drawerItems.length > 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    controller.isSyncMode ? controller.sync.clearQueue() : clearQueue()
                  }
                  className="text-xs text-foreground-muted hover:text-foreground cursor-pointer"
                >
                  清空
                </button>
              ) : null}
              <button
                type="button"
                aria-label="关闭队列"
                onClick={() => setQueueOpen(false)}
                className="text-foreground-muted hover:text-foreground cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          <div className="app-scroll flex-1 overflow-y-auto divide-y" style={{ borderColor: "var(--surface-border)" }}>
            {drawerItems.length === 0 ? (
              <div className="py-10 text-center text-xs text-foreground-muted">队列为空</div>
            ) : (
              drawerItems.map((item, idx) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-surface-hover"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (controller.isSyncMode) {
                        controller.sync.sendPlaybackCommand({
                          action: "play",
                          trackId: item.trackId,
                          queueItemId: item.key
                        });
                      } else {
                        setCurrentIndex(idx, true);
                      }
                    }}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div
                      className="truncate font-medium"
                      style={{ color: item.isActive ? "var(--accent)" : "var(--foreground)" }}
                    >
                      {item.title}
                    </div>
                    <div className="truncate text-foreground-muted">{item.artist}</div>
                  </button>
                  <button
                    type="button"
                    aria-label="移出队列"
                    onClick={() =>
                      controller.isSyncMode
                        ? controller.sync.removeFromQueue([item.key])
                        : removeFromQueue(item.trackId)
                    }
                    className="text-foreground-muted hover:text-foreground cursor-pointer"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}

      <SoftGlassSurface
        glassRadius={0}
        className="relative z-40 shrink-0 px-4 py-2.5"
        fallbackClassName="bg-background-secondary"
        style={{
          borderTop: "0.5px solid var(--surface-border)",
          paddingBottom: "calc(0.625rem + var(--safe-area-bottom))"
        }}
      >
        {errorMessage ? (
          <div className="mb-1.5 text-center text-xs" style={{ color: "var(--red-11)" }}>
            {errorMessage}
          </div>
        ) : null}

        <div className="grid grid-cols-[1fr_auto] md:grid-cols-[260px_1fr_240px] items-center gap-3">
          {/* Left: Track Info */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setLyricsOpen(!lyricsOpen)}
              className="shrink-0 cursor-pointer"
              title="展开歌词"
            >
              {track?.artworkUrl ? (
                <img
                  src={track.artworkUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 rounded-md object-cover"
                />
              ) : (
                <div className="flex h-10 w-10 items-center justify-center rounded-md bg-surface text-xs text-foreground-muted">
                  ♪
                </div>
              )}
            </button>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">
                {track ? track.title : "未在播放"}
              </div>
              <div className="truncate text-xs text-foreground-muted">
                {resolving ? "正在解析音源…" : track ? track.artist : "Soqaro Lite"}
              </div>
            </div>
            {isDesktop && track ? (
              <button
                type="button"
                aria-label={liked ? "取消喜欢" : "喜欢"}
                onClick={() => void toggleFavorite(track)}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md cursor-pointer"
                style={{ color: liked ? "var(--red-9)" : "var(--foreground-muted)" }}
              >
                <Heart size={14} fill={liked ? "currentColor" : "none"} />
              </button>
            ) : null}
          </div>

          {/* Center: Transport & Scrubber */}
          <div className="flex flex-col items-center gap-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="播放模式"
                onClick={controller.cycleMode}
                className="hidden sm:flex h-7 w-7 items-center justify-center rounded-md text-foreground-muted hover:text-foreground cursor-pointer"
              >
                {activeMode === "shuffle" ? (
                  <Shuffle size={14} />
                ) : activeMode === "single" ? (
                  <Repeat1 size={14} />
                ) : (
                  <Repeat size={14} />
                )}
              </button>

              <button
                type="button"
                aria-label="上一首"
                onClick={controller.playPrev}
                className="flex h-7 w-7 items-center justify-center rounded-md text-foreground-muted hover:text-foreground cursor-pointer"
              >
                <SkipBack size={16} />
              </button>

              <button
                type="button"
                aria-label={controller.activeIsPlaying ? "暂停" : "播放"}
                onClick={controller.togglePlayPause}
                className="flex h-8 w-8 items-center justify-center rounded-full text-white cursor-pointer"
                style={{ backgroundColor: "var(--accent)" }}
              >
                {controller.activeIsPlaying ? <Pause size={15} /> : <Play size={15} />}
              </button>

              <button
                type="button"
                aria-label="下一首"
                onClick={controller.playNext}
                className="flex h-7 w-7 items-center justify-center rounded-md text-foreground-muted hover:text-foreground cursor-pointer"
              >
                <SkipForward size={16} />
              </button>
            </div>

            <div className="hidden md:flex w-full max-w-md items-center gap-2">
              <span className="w-10 text-right text-xs tabular-nums text-foreground-muted">
                {formatDurationMs(controller.activePositionMs)}
              </span>
              <input
                type="range"
                aria-label="播放进度"
                min={0}
                max={Math.max(1, controller.activeDurationMs)}
                value={Math.min(controller.activePositionMs, Math.max(1, controller.activeDurationMs))}
                onChange={(e) => controller.seekTo(Number(e.target.value))}
                className="player-range flex-1"
              />
              <span className="w-10 text-xs tabular-nums text-foreground-muted">
                {formatDurationMs(controller.activeDurationMs)}
              </span>
            </div>
          </div>

          {/* Right: Lyrics, Desktop Lyrics, Queue, Volume */}
          <div className="hidden md:flex items-center justify-end gap-1.5">
            <button
              type="button"
              title="歌词页"
              aria-label="歌词页"
              onClick={() => setLyricsOpen(!lyricsOpen)}
              className="flex h-7 w-7 items-center justify-center rounded-md cursor-pointer"
              style={{ color: lyricsOpen ? "var(--accent)" : "var(--foreground-muted)" }}
            >
              <Mic2 size={15} />
            </button>

            {isDesktop ? (
              <button
                type="button"
                title="桌面悬浮歌词"
                aria-label="桌面悬浮歌词"
                onClick={async () => {
                  const visible = await playerBridge.toggleDesktopLyrics();
                  setDesktopLyricsOpen(visible);
                }}
                className="flex h-7 w-7 items-center justify-center rounded-md cursor-pointer"
                style={{ color: desktopLyricsOpen ? "var(--accent)" : "var(--foreground-muted)" }}
              >
                <Subtitles size={15} />
              </button>
            ) : null}

            <button
              type="button"
              title="播放队列"
              aria-label="播放队列"
              onClick={() => setQueueOpen(!queueOpen)}
              className="flex h-7 w-7 items-center justify-center rounded-md cursor-pointer"
              style={{ color: queueOpen ? "var(--accent)" : "var(--foreground-muted)" }}
            >
              <ListMusic size={15} />
            </button>

            <button
              type="button"
              aria-label={muted ? "取消静音" : "静音"}
              onClick={toggleMute}
              className="flex h-7 w-7 items-center justify-center rounded-md text-foreground-muted hover:text-foreground cursor-pointer"
            >
              {muted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>

            <input
              type="range"
              aria-label="音量"
              min={0}
              max={1}
              step={0.02}
              value={muted ? 0 : volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              className="player-range w-20"
            />
          </div>
        </div>
      </SoftGlassSurface>
    </>
  );
}
