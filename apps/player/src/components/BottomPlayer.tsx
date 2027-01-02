import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { isTauriRuntime, playerBridge } from "@/lib/bridge";
import { formatDurationMs } from "@/lib/format";
import { SoftGlassSurface, useSoftGlassState } from "@/components/SoftGlassSurface";
import { useLibraryStore } from "@/stores/library-store";
import { usePlayerStore } from "@/stores/player-store";
import { useSettingsStore } from "@/stores/settings-store";
import type { UnifiedAudioController } from "@/hooks/useAudioEngine";
import { useArtworkPalette } from "./player/artwork-colors";
import { SquareAlbumCover, VinylBadge } from "./player/PlayerArtwork";
import { PlayerQueueDrawer, type QueueEntry } from "./player/PlayerQueueDrawer";
import {
  FavoriteHeartButton,
  ImmersiveToggleButton,
  LyricsToggleButton,
  MiniPlayerToggleButton,
  PlaybackModeButton,
  QualityBadge,
  TopEdgeScrubber,
  VolumeControl
} from "./player/BottomPlayerControls";
import { ImmersivePlayerOverlay } from "./player/ImmersivePlayerOverlay";
import { MiniPlayerOverlay, requestMiniPlayerWindow } from "./player/MiniPlayerOverlay";

export function BottomPlayer({ controller }: { controller: UnifiedAudioController }) {
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const playMode = usePlayerStore((s) => s.playMode);
  const resolving = usePlayerStore((s) => s.resolving);
  const errorMessage = usePlayerStore((s) => s.errorMessage);
  const desktopLyricsOpen = usePlayerStore((s) => s.desktopLyricsOpen);

  const setVolume = usePlayerStore((s) => s.setVolume);
  const setDesktopLyricsOpen = usePlayerStore((s) => s.setDesktopLyricsOpen);
  const setCurrentIndex = usePlayerStore((s) => s.setCurrentIndex);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const clearQueue = usePlayerStore((s) => s.clearQueue);

  const favorites = useLibraryStore((s) => s.favorites);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  const playerStyle = useSettingsStore((s) => s.playerStyle);
  const { enabled: isSoftGlass } = useSoftGlassState();

  const [seekDraft, setSeekDraft] = useState<number | null>(null);
  const [isImmersiveOpen, setIsImmersiveOpen] = useState(false);
  const [isMiniOpen, setIsMiniOpen] = useState(false);
  const [miniPlayerWindow, setMiniPlayerWindow] = useState<Window | null>(null);
  const miniWindowRef = useRef<Window | null>(null);
  const miniReqIdRef = useRef(0);

  const pointerStartY = useRef<number | null>(null);
  const pointerStartX = useRef<number | null>(null);

  const closeMiniPlayer = useCallback(() => {
    miniReqIdRef.current += 1;
    miniWindowRef.current?.close();
    miniWindowRef.current = null;
    setMiniPlayerWindow(null);
    setIsMiniOpen(false);
  }, []);

  const toggleMiniPlayer = useCallback(() => {
    setIsImmersiveOpen(false);
    if (isMiniOpen) {
      closeMiniPlayer();
      return;
    }
    const reqId = miniReqIdRef.current + 1;
    miniReqIdRef.current = reqId;
    setIsMiniOpen(true);
    void requestMiniPlayerWindow()
      .then((nextWin) => {
        if (!nextWin) return;
        if (reqId !== miniReqIdRef.current) {
          nextWin.close();
          return;
        }
        miniWindowRef.current = nextWin;
        setMiniPlayerWindow(nextWin);
      })
      .catch(() => {});
  }, [closeMiniPlayer, isMiniOpen]);

  useEffect(() => () => miniWindowRef.current?.close(), []);

  const isDesktop = isTauriRuntime();
  const track = controller.activeTrack;
  const artworkUrl = track?.artworkUrl ?? null;
  const artworkPalette = useArtworkPalette(artworkUrl);

  const activeMode = controller.isSyncMode
    ? controller.sync.state.snapshot?.playback.mode ?? "sequence"
    : playMode;
  const liked = Boolean(track && favorites.some((f) => f.id === track.id));
  const durationMs = controller.activeDurationMs;
  const boundedProgressMs =
    durationMs > 0
      ? Math.min(Math.max(0, seekDraft ?? controller.activePositionMs), durationMs)
      : Math.max(0, seekDraft ?? controller.activePositionMs);

  const commitSeek = useCallback(() => {
    if (seekDraft !== null) {
      controller.seekTo(seekDraft);
      setSeekDraft(null);
    }
  }, [controller, seekDraft]);

  const canAdjustQuality =
    !track || track.sourceType === "netease" || track.sourceType === "qqmusic";
  const qualityFallbackLabel = track?.sourceType === "bilibili" ? "B站原声" : null;

  const title = track?.title ?? "等待选择歌曲";
  const artist = resolving
    ? "正在解析音源…"
    : track?.artist ?? "从曲库或搜索页选择一首歌";

  const syncSnapshot = controller.sync.state.snapshot;
  const queueItems = useMemo<QueueEntry[]>(() => {
    if (controller.isSyncMode && syncSnapshot) {
      return syncSnapshot.queue
        .map((q) => {
          const t = syncSnapshot.tracks.find((tr) => tr.id === q.trackId);
          return t
            ? {
                key: q.id,
                trackId: t.id,
                title: t.title,
                artist: t.artist,
                artworkUrl: t.artworkUrl ?? null,
                durationMs: t.durationMs,
                isActive: syncSnapshot.playback.trackId === t.id
              }
            : null;
        })
        .filter((x): x is QueueEntry => Boolean(x));
    }
    return queue.map((t, idx) => ({
      key: t.id,
      trackId: t.id,
      title: t.title,
      artist: t.artist,
      artworkUrl: t.artworkUrl,
      durationMs: t.durationMs,
      isActive: idx === currentIndex
    }));
  }, [controller.isSyncMode, currentIndex, queue, syncSnapshot]);

  const handlePlayQueueItem = useCallback(
    (item: QueueEntry, index: number) => {
      if (controller.isSyncMode) {
        controller.sync.sendPlaybackCommand({
          action: "play",
          trackId: item.trackId,
          queueItemId: item.key
        });
      } else {
        setCurrentIndex(index, true);
      }
    },
    [controller.isSyncMode, controller.sync, setCurrentIndex]
  );

  const handleRemoveQueueItem = useCallback(
    (item: QueueEntry) => {
      if (controller.isSyncMode) {
        controller.sync.removeFromQueue([item.key]);
      } else {
        removeFromQueue(item.trackId);
      }
    },
    [controller.isSyncMode, controller.sync, removeFromQueue]
  );

  const handleClearQueue = useCallback(() => {
    if (controller.isSyncMode) controller.sync.clearQueue();
    else clearQueue();
  }, [clearQueue, controller.isSyncMode, controller.sync]);

  const handleToggleDesktopLyrics = useCallback(async () => {
    if (!isDesktop) return;
    const visible = await playerBridge.toggleDesktopLyrics();
    setDesktopLyricsOpen(visible);
  }, [isDesktop, setDesktopLyricsOpen]);

  const playerSurfaceStyle: CSSProperties = {
    backgroundColor: artworkPalette.surface,
    borderColor: artworkPalette.border
  };

  const footerClassName = isSoftGlass
    ? "fixed inset-x-2.5 bottom-[calc(4rem+var(--safe-area-bottom))] z-[60] box-border flex h-14 flex-col justify-center overflow-visible md:inset-x-3 md:bottom-2.5 md:h-16"
    : "fixed inset-x-2.5 bottom-[calc(3.75rem+var(--safe-area-bottom))] z-[60] box-border flex h-14 flex-col justify-center overflow-visible rounded-xl border border-surface-border bg-background-secondary/95 px-2.5 shadow-lg transition-[background-color,border-color,transform,opacity] duration-300 ease-out md:inset-x-0 md:bottom-0 md:h-16 md:rounded-none md:border-x-0 md:border-b-0 md:border-t md:border-surface-border md:bg-background-secondary/95 md:backdrop-blur-xl md:px-0 md:py-0";

  return (
    <>
      <footer
        className={footerClassName}
        style={isSoftGlass ? undefined : playerSurfaceStyle}
        data-testid="bottom-player"
        data-mobile-variant="compact"
      >
        {errorMessage ? (
          <div
            className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 rounded-full border border-surface-border bg-background-secondary px-3 py-1 text-xs shadow-md"
            style={{ color: "var(--red-11)" }}
          >
            {errorMessage}
          </div>
        ) : null}

        <SoftGlassSurface
          glassRadius={20}
          className="relative z-10 flex h-full min-h-0 w-full min-w-0 flex-col justify-center overflow-visible"
          glassClassName="px-2.5 md:px-0"
        >
          {/* Mobile Compact Layout */}
          <div
            className="relative mx-auto w-full max-w-[760px] md:hidden select-none"
            onPointerDown={(e) => {
              if (e.pointerType === "mouse") return;
              pointerStartY.current = e.clientY;
              pointerStartX.current = e.clientX;
            }}
            onPointerUp={(e) => {
              if (pointerStartY.current === null || pointerStartX.current === null) return;
              const dy = e.clientY - pointerStartY.current;
              const dx = e.clientX - pointerStartX.current;
              pointerStartY.current = null;
              pointerStartX.current = null;
              if (dy < -25 && Math.abs(dy) > Math.abs(dx)) {
                setIsImmersiveOpen(true);
              }
            }}
          >
            <div className="immersive-drag-handle absolute -top-1 left-1/2 -translate-x-1/2 h-0.5 w-7 rounded-full opacity-70 pointer-events-none" />
            <div className="flex h-12 items-center gap-2.5 px-1">
              <button
                aria-label="打开播放详情"
                className="flex min-w-0 flex-1 items-center gap-2.5 py-1 text-left outline-none active:scale-[0.98] cursor-pointer"
                onClick={() => setIsImmersiveOpen(true)}
                type="button"
              >
                <SquareAlbumCover
                  artworkUrl={artworkUrl}
                  className="h-10 w-10 shrink-0 rounded-md border-0 shadow-sm"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-foreground leading-tight">
                    {title}
                  </p>
                  <p className="truncate text-xs text-foreground-muted mt-0.5 leading-tight">
                    {artist}
                  </p>
                </div>
              </button>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  aria-label={controller.activeIsPlaying ? "暂停" : "播放"}
                  className="immersive-play-button inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white shadow-sm active:scale-90 disabled:opacity-40 cursor-pointer"
                  style={{ backgroundColor: artworkPalette.accent || "var(--accent)", color: "#ffffff" }}
                  disabled={!track}
                  onClick={controller.togglePlayPause}
                  type="button"
                >
                  {controller.activeIsPlaying ? (
                    <svg aria-hidden="true" fill="currentColor" height="15" viewBox="0 0 24 24" width="15">
                      <path d="M6 19h4V5H6zm8-14v14h4V5z" />
                    </svg>
                  ) : (
                    <svg aria-hidden="true" fill="currentColor" height="15" viewBox="0 0 24 24" width="15" className="translate-x-[0.5px]">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  )}
                </button>

                <PlayerQueueDrawer
                  items={queueItems}
                  accentColor={artworkPalette.accent}
                  accentSoft={artworkPalette.accentSoft}
                  compactMobile
                  placement="bottom-sheet"
                  onPlayItem={handlePlayQueueItem}
                  onRemoveItem={handleRemoveQueueItem}
                  onClearQueue={handleClearQueue}
                />
              </div>
            </div>
          </div>

          {/* Desktop Layout (1:1 aligned with original Soqaro BottomPlayer) */}
          <div
            className="relative hidden h-full w-full items-center justify-between px-4 sm:px-6 md:flex"
            data-player-layout="desktop"
          >
            {/* Top-Edge Full-Width Scrubber */}
            <TopEdgeScrubber
              progressMs={boundedProgressMs}
              durationMs={durationMs}
              canSeek={Boolean(track && durationMs > 0)}
              onSeekDraft={setSeekDraft}
              onCommitSeek={commitSeek}
              accentColor={artworkPalette.accent}
            />

            {/* Left: Cover + Title/Artist + Favorite Heart */}
            <div className="flex min-w-0 items-center gap-3 w-[260px] lg:w-[320px] shrink-0">
              <button
                className={`group/cover relative outline-none focus-visible:ring-2 focus-visible:ring-accent shrink-0 cursor-pointer ${
                  playerStyle === "square-cover" ? "rounded-md" : "rounded-full"
                }`}
                onClick={() => setIsImmersiveOpen((c) => !c)}
                title="打开沉浸式播放"
                aria-label="打开沉浸式播放"
                type="button"
              >
                <VinylBadge
                  compact
                  accentColor={artworkPalette.accent}
                  accentSoft={artworkPalette.accentSoft}
                  artworkUrl={artworkUrl}
                  isPlaying={controller.activeIsPlaying}
                  playerStyle={playerStyle}
                />
                <div
                  className={`absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover/cover:opacity-100 ${
                    playerStyle === "square-cover" ? "rounded-md" : "rounded-full"
                  }`}
                >
                  <svg className="h-4 w-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
                  </svg>
                </div>
              </button>

              <div className="min-w-0 max-w-[140px] lg:max-w-[190px]">
                <h3
                  className="truncate text-sm font-medium text-foreground hover:text-accent transition-colors cursor-pointer"
                  onClick={() => setIsImmersiveOpen((c) => !c)}
                  title={title}
                >
                  {title}
                </h3>
                <p
                  className="truncate text-xs text-foreground-muted hover:text-foreground transition-colors cursor-pointer"
                  onClick={() => setIsImmersiveOpen((c) => !c)}
                  title={artist}
                >
                  {artist}
                </p>
              </div>

              {isDesktop && track ? (
                <FavoriteHeartButton
                  accentColor={artworkPalette.accent}
                  accentSoft={artworkPalette.accentSoft}
                  isFavorite={liked}
                  onToggle={() => void toggleFavorite(track)}
                  className="shrink-0 ml-1"
                />
              ) : null}
            </div>

            {/* Center: Playback Mode + Prev + Circular Play/Pause + Next + Queue (Dead Center) */}
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center gap-3 sm:gap-3.5 pointer-events-auto">
              <PlaybackModeButton
                mode={activeMode}
                onCycle={controller.cycleMode}
                accentColor={artworkPalette.accent}
                accentSoft={artworkPalette.accentSoft}
              />

              <button
                type="button"
                disabled={!track}
                onClick={controller.playPrev}
                title="上一首"
                aria-label="上一首"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-foreground-muted transition-colors hover:text-[var(--hover-color)] hover:bg-[var(--hover-bg)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                style={
                  {
                    "--hover-color": artworkPalette.accent,
                    "--hover-bg": artworkPalette.accentSoft
                  } as CSSProperties
                }
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
                </svg>
              </button>

              <button
                className="immersive-play-button inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white shadow-md outline-none transition-transform hover:scale-105 active:scale-95 disabled:opacity-50 cursor-pointer"
                style={{ backgroundColor: artworkPalette.accent || "var(--accent)", color: "#ffffff" }}
                disabled={!track}
                onClick={controller.togglePlayPause}
                title={controller.activeIsPlaying ? "暂停" : "播放"}
                aria-label={controller.activeIsPlaying ? "暂停" : "播放"}
                type="button"
              >
                {controller.activeIsPlaying ? (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M6 19h4V5H6zm8-14v14h4V5z" />
                  </svg>
                ) : (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" className="translate-x-[0.5px]">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                )}
              </button>

              <button
                type="button"
                disabled={!track}
                onClick={controller.playNext}
                title="下一首"
                aria-label="下一首"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-foreground-muted transition-colors hover:text-[var(--hover-color)] hover:bg-[var(--hover-bg)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                style={
                  {
                    "--hover-color": artworkPalette.accent,
                    "--hover-bg": artworkPalette.accentSoft
                  } as CSSProperties
                }
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M6 18l8.5-6L6 6zm10-12v12h2V6z" />
                </svg>
              </button>

              <PlayerQueueDrawer
                items={queueItems}
                accentColor={artworkPalette.accent}
                accentSoft={artworkPalette.accentSoft}
                onPlayItem={handlePlayQueueItem}
                onRemoveItem={handleRemoveQueueItem}
                onClearQueue={handleClearQueue}
              />
            </div>

            {/* Right: Time + QualityBadge + 词 + Volume Popover + Immersive + Mini */}
            <div className="flex min-w-0 items-center justify-end gap-2 sm:gap-2.5 lg:gap-3 min-w-[280px] lg:min-w-[340px] shrink-0 ml-auto h-8">
              {durationMs > 0 ? (
                <span className="hidden lg:inline-flex h-8 items-center text-xs font-mono tabular-nums text-foreground-muted/85 select-none mr-1 shrink-0 leading-none">
                  {formatDurationMs(boundedProgressMs)} / {formatDurationMs(durationMs)}
                </span>
              ) : null}

              <QualityBadge
                canAdjust={canAdjustQuality}
                fallbackLabel={qualityFallbackLabel}
                accentColor={artworkPalette.accent}
                accentSoft={artworkPalette.accentSoft}
              />

              {isDesktop ? (
                <LyricsToggleButton
                  accentColor={artworkPalette.accent}
                  accentSoft={artworkPalette.accentSoft}
                  disabled={!track}
                  isOpen={desktopLyricsOpen}
                  onToggle={() => void handleToggleDesktopLyrics()}
                />
              ) : null}

              <VolumeControl
                volume={volume}
                muted={muted}
                onChange={setVolume}
                accentColor={artworkPalette.accent}
                accentSoft={artworkPalette.accentSoft}
              />

              <ImmersiveToggleButton
                accentColor={artworkPalette.accent}
                accentSoft={artworkPalette.accentSoft}
                isOpen={isImmersiveOpen}
                onToggle={() => setIsImmersiveOpen((c) => !c)}
              />

              <MiniPlayerToggleButton
                accentColor={artworkPalette.accent}
                accentSoft={artworkPalette.accentSoft}
                isOpen={isMiniOpen}
                onToggle={toggleMiniPlayer}
              />
            </div>
          </div>
        </SoftGlassSurface>
      </footer>

      <ImmersivePlayerOverlay
        isOpen={isImmersiveOpen}
        isPlaying={controller.activeIsPlaying}
        positionMs={boundedProgressMs}
        durationMs={durationMs}
        currentTrack={track}
        artworkUrl={artworkUrl}
        artworkPalette={artworkPalette}
        playerStyle={playerStyle}
        playMode={activeMode}
        volume={volume}
        muted={muted}
        isFavorite={liked}
        showFavorite={isDesktop}
        queueItems={queueItems}
        onSeekDraft={setSeekDraft}
        onCommitSeek={commitSeek}
        onSeekTo={controller.seekTo}
        onVolumeChange={setVolume}
        onPrev={controller.playPrev}
        onNext={controller.playNext}
        onTogglePlay={controller.togglePlayPause}
        onCycleMode={controller.cycleMode}
        onToggleFavorite={() => {
          if (track) void toggleFavorite(track);
        }}
        onPlayQueueItem={handlePlayQueueItem}
        onRemoveQueueItem={handleRemoveQueueItem}
        onClearQueue={handleClearQueue}
        onClose={() => setIsImmersiveOpen(false)}
      />

      <MiniPlayerOverlay
        isOpen={isMiniOpen}
        isPlaying={controller.activeIsPlaying}
        canControl={Boolean(track)}
        title={title}
        artist={artist}
        positionMs={boundedProgressMs}
        durationMs={durationMs}
        artworkUrl={artworkUrl}
        palette={artworkPalette}
        onSeekDraft={setSeekDraft}
        onCommitSeek={commitSeek}
        onPrev={controller.playPrev}
        onNext={controller.playNext}
        onTogglePlay={controller.togglePlayPause}
        onOpenImmersive={() => {
          closeMiniPlayer();
          setIsImmersiveOpen(true);
        }}
        onClose={closeMiniPlayer}
        pipWindow={miniPlayerWindow}
      />
    </>
  );
}
