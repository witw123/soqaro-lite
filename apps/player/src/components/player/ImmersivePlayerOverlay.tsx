import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { formatDurationMs } from "@/lib/format";
import { selectBestLyrics } from "@/lib/lyrics";
import { usePlayerStore } from "@/stores/player-store";
import { useSettingsStore } from "@/stores/settings-store";
import type { PlayMode, PlayerStyle, TrackItem } from "@/lib/types";
import { getArtworkSourceUrl, type ArtworkPalette } from "./artwork-colors";
import {
  FavoriteHeartButton,
  PlaybackModeIcon,
  QualityBadge
} from "./BottomPlayerControls";
import { SquareAlbumCover, VinylTonearm } from "./PlayerArtwork";
import { PlayerQueueDrawer, type QueueEntry } from "./PlayerQueueDrawer";
import { RoomLyricsPanel } from "./RoomLyricsPanel";
import { Slider } from "./Slider";

export interface ImmersivePlayerOverlayProps {
  isOpen: boolean;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  currentTrack: TrackItem | null;
  artworkUrl: string | null;
  artworkPalette: ArtworkPalette;
  playerStyle: PlayerStyle;
  playMode: PlayMode;
  volume: number;
  muted: boolean;
  isFavorite: boolean;
  showFavorite: boolean;
  queueItems: QueueEntry[];
  onSeekDraft: (value: number | null) => void;
  onCommitSeek: () => void;
  onSeekTo: (positionMs: number) => void;
  onVolumeChange: (value: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onTogglePlay: () => void;
  onCycleMode: () => void;
  onToggleFavorite: () => void;
  onPlayQueueItem: (item: QueueEntry, index: number) => void;
  onRemoveQueueItem: (item: QueueEntry) => void;
  onClearQueue: () => void;
  onClose: () => void;
}

export function ImmersivePlayerOverlay({
  isOpen,
  isPlaying,
  positionMs,
  durationMs,
  currentTrack,
  artworkUrl,
  artworkPalette,
  playerStyle,
  playMode,
  volume,
  muted,
  isFavorite,
  showFavorite,
  queueItems,
  onSeekDraft,
  onCommitSeek,
  onSeekTo,
  onVolumeChange,
  onPrev,
  onNext,
  onTogglePlay,
  onCycleMode,
  onToggleFavorite,
  onPlayQueueItem,
  onRemoveQueueItem,
  onClearQueue,
  onClose
}: ImmersivePlayerOverlayProps) {
  const [mobileView, setMobileView] = useState<"artwork" | "lyrics">("artwork");
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [offsetMs, setOffsetMs] = useState(0);
  const touchStartYRef = useRef<number | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const isScrollingContentRef = useRef(false);

  const lyrics = usePlayerStore((s) => s.lyrics);
  const showTranslation = useSettingsStore((s) => s.showTranslation);
  const showRomanized = useSettingsStore((s) => s.showRomanized);
  const setShowTranslation = useSettingsStore((s) => s.setShowTranslation);
  const setShowRomanized = useSettingsStore((s) => s.setShowRomanized);

  // Reset per-track lyric offset when track changes
  useEffect(() => {
    setOffsetMs(0);
  }, [currentTrack?.id]);

  useEffect(() => {
    if (!isOpen) {
      setMobileView("artwork");
      setDragY(0);
      setIsDragging(false);
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  const primaryLyrics = useMemo(
    () =>
      selectBestLyrics({
        wordSyncedLyric: lyrics?.wordSyncedLyric,
        plainLyric: lyrics?.plainLyric ?? currentTrack?.lyrics
      }),
    [lyrics, currentTrack?.lyrics]
  );

  const canAdjustQuality =
    currentTrack?.sourceType === "netease" || currentTrack?.sourceType === "qqmusic";
  const effectiveVolume = muted ? 0 : volume;
  const controlsDisabled = !currentTrack;

  const handleTouchStart = (e: React.TouchEvent) => {
    if (typeof window !== "undefined" && window.innerWidth >= 768) return;
    touchStartYRef.current = e.touches[0].clientY;
    touchStartXRef.current = e.touches[0].clientX;
    const target = e.target as HTMLElement | null;
    const scrollable = target?.closest(".lyrics-scroller, .hide-scrollbar");
    isScrollingContentRef.current = Boolean(scrollable && scrollable.scrollTop > 0);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (
      touchStartYRef.current === null ||
      touchStartXRef.current === null ||
      isScrollingContentRef.current
    ) {
      return;
    }
    const deltaY = e.touches[0].clientY - touchStartYRef.current;
    const deltaX = e.touches[0].clientX - touchStartXRef.current;
    if (deltaY > 0 && deltaY > Math.abs(deltaX)) {
      setIsDragging(true);
      setDragY(deltaY > 160 ? 160 + (deltaY - 160) * 0.4 : deltaY);
    } else if (deltaY <= 0 && isDragging) {
      setDragY(0);
      setIsDragging(false);
    }
  };

  const handleTouchEnd = () => {
    if (!isDragging && dragY === 0) {
      touchStartYRef.current = null;
      touchStartXRef.current = null;
      return;
    }
    const currentDrag = dragY;
    setIsDragging(false);
    touchStartYRef.current = null;
    touchStartXRef.current = null;
    setDragY(0);
    if (currentDrag > 70) onClose();
  };

  const lyricsPanel = (mobile: boolean) => (
    <RoomLyricsPanel
      align={mobile ? "center" : "left"}
      immersive={!mobile}
      mobile={mobile}
      isPlaying={isPlaying}
      lyrics={primaryLyrics}
      translatedLyrics={lyrics?.translatedLyric ?? currentTrack?.translatedLyrics ?? null}
      romanizedLyrics={lyrics?.romanizedLyric ?? currentTrack?.romanizedLyrics ?? null}
      showTranslation={showTranslation}
      showRomanized={showRomanized}
      offsetMs={offsetMs}
      onOffsetChange={setOffsetMs}
      onToggleTranslation={() => setShowTranslation(!showTranslation)}
      onToggleRomanized={() => setShowRomanized(!showRomanized)}
      onSeek={onSeekTo}
      positionMs={positionMs}
    />
  );

  return (
    <div
      aria-hidden={!isOpen}
      aria-label="沉浸式播放"
      aria-modal="true"
      className={`immersive-player-overlay fixed inset-0 z-[80] h-[calc(100*var(--app-dvh))] max-h-[calc(100*var(--app-dvh))] w-full overflow-hidden text-foreground ${
        isDragging
          ? "touch-none"
          : "transition-[opacity,transform,visibility,background-color] duration-350 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"
      } ${
        isOpen
          ? "visible translate-y-0 opacity-100 md:scale-100"
          : "pointer-events-none invisible translate-y-full opacity-0 md:translate-y-[3%] md:scale-[0.985]"
      }`}
      onTouchEnd={handleTouchEnd}
      onTouchMove={handleTouchMove}
      onTouchStart={handleTouchStart}
      role="dialog"
      style={{
        backgroundColor: artworkPalette.background,
        ...(isDragging ? { transform: `translateY(${dragY}px)`, transition: "none" } : {})
      }}
    >
      {artworkUrl ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-[8%] z-0 overflow-hidden scale-110 opacity-35 blur-3xl transition-[opacity,transform] duration-700 motion-reduce:transition-none"
        >
          <img
            loading="lazy"
            alt=""
            className="h-full w-full object-cover"
            referrerPolicy="no-referrer"
            src={getArtworkSourceUrl(artworkUrl)}
          />
        </div>
      ) : null}

      <div
        aria-hidden="true"
        data-immersive-wash="true"
        className="pointer-events-none absolute inset-0 z-0 backdrop-blur-3xl"
        style={{
          background: `linear-gradient(112deg, ${artworkPalette.background} 0%, rgba(0, 0, 0, 0.58) 52%, ${artworkPalette.surface} 100%)`
        }}
      />
      <div
        aria-hidden="true"
        data-immersive-accent="true"
        className="pointer-events-none absolute inset-0 z-0 opacity-70"
        style={{
          background: `linear-gradient(145deg, ${artworkPalette.accentSoft}, transparent 46%, ${artworkPalette.border})`
        }}
      />

      {/* Mobile Immersive Layout */}
      <section className="relative z-10 flex h-full min-h-0 flex-col px-6 pb-[calc(1rem+var(--safe-area-bottom))] pt-[calc(0.5rem+var(--safe-area-top))] md:hidden">
        <header className="flex h-10 shrink-0 items-center justify-center">
          <button
            aria-label="退出沉浸式播放"
            className="immersive-icon-btn inline-flex h-9 w-24 items-center justify-center rounded-full active:scale-95 cursor-pointer"
            onClick={onClose}
            type="button"
          >
            <span className="immersive-drag-handle h-1 w-9 rounded-full" aria-hidden="true" />
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div
            className={
              mobileView === "lyrics"
                ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                : "min-h-0 flex-none overflow-visible"
            }
          >
            {mobileView === "artwork" ? (
              <div className="flex flex-col items-center justify-start">
                <button
                  aria-label="显示歌词"
                  className="mt-[clamp(1.25rem,6vh,3.5rem)] rounded-[1.35rem] outline-none active:scale-[0.985] cursor-pointer"
                  onClick={() => setMobileView("lyrics")}
                  type="button"
                >
                  <ImmersiveArtwork
                    artworkUrl={artworkUrl}
                    isPlaying={isPlaying}
                    mobile
                    palette={artworkPalette}
                    playerStyle={playerStyle}
                  />
                </button>
                <div className="mt-[clamp(1.5rem,4vh,2.5rem)] flex w-full items-start gap-3">
                  <div className="min-w-0 flex-1 text-left">
                    <h1 className="truncate text-xl font-semibold text-foreground">
                      {currentTrack?.title ?? "等待选择歌曲"}
                    </h1>
                    <p className="mt-1 truncate text-sm text-foreground-muted">
                      {currentTrack?.artist ?? "从曲库中选择一首歌曲"}
                    </p>
                  </div>
                  {showFavorite && currentTrack ? (
                    <FavoriteHeartButton
                      accentColor={artworkPalette.accent}
                      accentSoft={artworkPalette.accentSoft}
                      isFavorite={isFavorite}
                      onToggle={onToggleFavorite}
                      size="large"
                    />
                  ) : null}
                </div>
              </div>
            ) : (
              <div
                className="flex min-h-0 flex-1 flex-col"
                onClick={(event) => {
                  const target = event.target as HTMLElement | null;
                  if (
                    target?.closest(
                      'button, [data-testid="room-lyrics-line"], [data-lyrics-controls]'
                    )
                  ) {
                    return;
                  }
                  setMobileView("artwork");
                }}
              >
                <div className="mb-2 flex min-w-0 shrink-0 items-center gap-2">
                  <button
                    aria-label="显示专辑封面"
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-1.5 text-left cursor-pointer"
                    onClick={() => setMobileView("artwork")}
                    type="button"
                  >
                    <SquareAlbumCover artworkUrl={artworkUrl} className="h-11 w-11 shrink-0 rounded-md" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-foreground">
                        {currentTrack?.title ?? "等待选择歌曲"}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-foreground-muted">
                        {currentTrack?.artist ?? "从曲库中选择一首歌曲"}
                      </span>
                    </span>
                  </button>
                  {showFavorite && currentTrack ? (
                    <FavoriteHeartButton
                      accentColor={artworkPalette.accent}
                      accentSoft={artworkPalette.accentSoft}
                      isFavorite={isFavorite}
                      onToggle={onToggleFavorite}
                    />
                  ) : null}
                </div>
                <div className="flex min-h-0 flex-1 items-stretch overflow-hidden">
                  {isOpen ? lyricsPanel(true) : null}
                </div>
              </div>
            )}
          </div>

          <div className="shrink-0 pt-[clamp(0.875rem,2.4vh,1.5rem)]">
            <Slider
              accentColor={artworkPalette.accent}
              aria-label="播放进度"
              disabled={!durationMs || controlsDisabled}
              max={durationMs || 1}
              onChange={(event) => onSeekDraft(Number(event.target.value))}
              onKeyUp={onCommitSeek}
              onPointerUp={onCommitSeek}
              trackClassName="immersive-slider-track h-[5px]"
              value={positionMs}
            />
            <div className="mt-1.5 grid grid-cols-3 items-center text-xs tabular-nums text-foreground-muted">
              <span>{formatDurationMs(positionMs)}</span>
              <QualityBadge
                canAdjust={canAdjustQuality}
                className="justify-self-center"
                fallbackLabel={currentTrack?.sourceType === "bilibili" ? "B站原声" : null}
                variant="capsule"
                popoverPlacement="center"
              />
              <span className="justify-self-end">
                -{formatDurationMs(Math.max(0, durationMs - positionMs))}
              </span>
            </div>
          </div>
        </div>

        <footer className="shrink-0 pt-[clamp(1rem,2.5vh,1.5rem)]">
          <div className="flex items-center justify-center gap-6">
            <TransportButton ariaLabel="上一首" disabled={controlsDisabled} onClick={onPrev}>
              <svg aria-hidden="true" fill="currentColor" height="22" viewBox="0 0 24 24" width="22">
                <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
              </svg>
            </TransportButton>
            <button
              aria-label={isPlaying ? "暂停" : "播放"}
              className="immersive-play-button inline-flex h-12 w-12 items-center justify-center rounded-full shadow-sm transition-transform duration-250 ease-out active:scale-95 disabled:opacity-40 cursor-pointer"
              disabled={controlsDisabled}
              onClick={onTogglePlay}
              style={{ backgroundColor: artworkPalette.accent, color: "#ffffff" }}
              type="button"
            >
              {isPlaying ? (
                <svg aria-hidden="true" fill="currentColor" height="18" viewBox="0 0 24 24" width="18">
                  <path d="M6 19h4V5H6zm8-14v14h4V5z" />
                </svg>
              ) : (
                <svg aria-hidden="true" fill="currentColor" height="18" viewBox="0 0 24 24" width="18" className="translate-x-[0.5px]">
                  <path d="M8 5v14l11-7z" />
                </svg>
              )}
            </button>
            <TransportButton ariaLabel="下一首" disabled={controlsDisabled} onClick={onNext}>
              <svg aria-hidden="true" fill="currentColor" height="22" viewBox="0 0 24 24" width="22">
                <path d="M6 18l8.5-6L6 6zm10-12v12h2V6z" />
              </svg>
            </TransportButton>
          </div>

          <div className="mt-4 flex items-center gap-3 px-1 text-foreground-muted">
            <SpeakerGlyph volume={effectiveVolume} />
            <Slider
              accentColor={artworkPalette.accent}
              aria-label="音量"
              max={1}
              onChange={(event) => onVolumeChange(Number(event.target.value))}
              step={0.01}
              trackClassName="immersive-slider-track h-1"
              value={effectiveVolume}
            />
          </div>

          <div className="mt-4 grid grid-cols-3 items-center justify-items-center">
            <button
              aria-label={mobileView === "lyrics" ? "返回封面" : "歌词"}
              aria-pressed={mobileView === "lyrics"}
              className={`immersive-icon-btn inline-flex h-10 w-10 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                mobileView === "lyrics"
                  ? "immersive-footer-btn--active text-foreground"
                  : "text-foreground-muted hover:text-foreground"
              }`}
              onClick={() => setMobileView(mobileView === "lyrics" ? "artwork" : "lyrics")}
              type="button"
            >
              <svg aria-hidden="true" fill="none" height="20" viewBox="0 0 24 24" width="20" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8">
                <path d="M5 6h14" />
                <path d="M5 10h10" />
                <path d="M5 14h14" />
                <path d="M5 18h8" />
              </svg>
            </button>
            <button
              aria-label="播放顺序"
              className="immersive-icon-btn inline-flex h-10 w-10 items-center justify-center rounded-xl text-foreground-muted hover:text-foreground cursor-pointer"
              onClick={onCycleMode}
              type="button"
            >
              <PlaybackModeIcon mode={playMode} />
            </button>
            <PlayerQueueDrawer
              items={queueItems}
              accentColor={artworkPalette.accent}
              accentSoft={artworkPalette.accentSoft}
              compactMobile
              placement="bottom-sheet"
              onPlayItem={onPlayQueueItem}
              onRemoveItem={onRemoveQueueItem}
              onClearQueue={onClearQueue}
            />
          </div>
        </footer>
      </section>

      {/* Desktop Close Button */}
      <button
        type="button"
        aria-label="退出沉浸式播放"
        title="退出沉浸式播放"
        onClick={onClose}
        className="light-overlay-control immersive-icon-btn absolute left-4 top-4 z-[60] hidden h-10 w-10 items-center justify-center rounded-full bg-transparent text-foreground-muted backdrop-blur-md transition-[background-color,color,transform] duration-200 active:scale-95 cursor-pointer md:inline-flex"
        style={{ color: artworkPalette.accent }}
      >
        <svg aria-hidden="true" fill="none" height="20" viewBox="0 0 24 24" width="20" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>

      {/* Desktop 2-Column Immersive Layout */}
      <main className="relative z-10 mx-auto hidden h-[calc(100*var(--app-dvh))] min-h-0 w-full max-w-[1560px] grid-cols-[minmax(0,44%)_minmax(0,56%)] lg:grid-cols-[minmax(0,42%)_minmax(0,58%)] items-center gap-10 overflow-hidden px-8 pb-8 pt-16 md:grid lg:gap-14 lg:px-12 xl:gap-20 xl:px-16">
        <div className="relative flex min-h-0 w-full min-w-0 items-center justify-center">
          <section className="flex min-h-0 w-[min(56vh,32rem)] max-w-full flex-col justify-center justify-self-center">
            <ImmersiveArtwork
              artworkUrl={artworkUrl}
              desktop
              isPlaying={isPlaying}
              palette={artworkPalette}
              playerStyle={playerStyle}
            />

            <div className="mt-5 flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-xl sm:text-2xl font-semibold tracking-tight text-foreground leading-snug">
                  {currentTrack?.title ?? "等待选择歌曲"}
                </h1>
                <div className="mt-1 flex items-center gap-2 truncate text-xs sm:text-sm text-foreground-muted">
                  <span className="truncate">
                    {currentTrack?.artist ?? "从曲库中选择一首歌曲"}
                  </span>
                  {currentTrack?.album ? (
                    <span className="truncate opacity-75">{currentTrack.album}</span>
                  ) : null}
                </div>
              </div>
              {showFavorite && currentTrack ? (
                <FavoriteHeartButton
                  accentColor={artworkPalette.accent}
                  accentSoft={artworkPalette.accentSoft}
                  isFavorite={isFavorite}
                  onToggle={onToggleFavorite}
                  size="large"
                />
              ) : null}
            </div>

            <div className="mt-5 flex items-center gap-3">
              <span className="w-10 shrink-0 text-xs tabular-nums text-foreground-muted">
                {formatDurationMs(positionMs)}
              </span>
              <Slider
                accentColor={artworkPalette.accent}
                aria-label="播放进度"
                disabled={!durationMs || controlsDisabled}
                max={durationMs || 1}
                onChange={(event) => onSeekDraft(Number(event.target.value))}
                onKeyUp={onCommitSeek}
                onPointerUp={onCommitSeek}
                trackClassName="immersive-slider-track h-1"
                value={positionMs}
              />
              <span className="w-10 shrink-0 text-right text-xs tabular-nums text-foreground-muted">
                {formatDurationMs(durationMs)}
              </span>
            </div>

            <div className="mt-4 flex items-center justify-center gap-3">
              <button
                aria-label="切换播放模式"
                className="immersive-icon-btn inline-flex h-9 w-9 items-center justify-center rounded-lg text-foreground-muted hover:text-foreground cursor-pointer"
                onClick={onCycleMode}
                type="button"
              >
                <PlaybackModeIcon mode={playMode} />
              </button>
              <TransportButton ariaLabel="上一首" disabled={controlsDisabled} onClick={onPrev}>
                <svg aria-hidden="true" fill="currentColor" height="20" viewBox="0 0 24 24" width="20">
                  <path d="M6 6h2v12H6zm3.5 6 8.5 6V6z" />
                </svg>
              </TransportButton>
              <button
                aria-label={isPlaying ? "暂停" : "播放"}
                className="immersive-play-button inline-flex h-10 w-10 items-center justify-center rounded-full shadow-sm transition-transform duration-250 ease-out active:scale-95 disabled:opacity-40 cursor-pointer"
                disabled={controlsDisabled}
                onClick={onTogglePlay}
                style={{ backgroundColor: artworkPalette.accent, color: "#ffffff" }}
                type="button"
              >
                {isPlaying ? (
                  <svg aria-hidden="true" fill="currentColor" height="18" viewBox="0 0 24 24" width="18">
                    <path d="M6 19h4V5H6zm8-14v14h4V5z" />
                  </svg>
                ) : (
                  <svg aria-hidden="true" fill="currentColor" height="18" viewBox="0 0 24 24" width="18" className="translate-x-[0.5px]">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                )}
              </button>
              <TransportButton ariaLabel="下一首" disabled={controlsDisabled} onClick={onNext}>
                <svg aria-hidden="true" fill="currentColor" height="20" viewBox="0 0 24 24" width="20">
                  <path d="M6 18l8.5-6L6 6zm10-12v12h2V6z" />
                </svg>
              </TransportButton>
              <PlayerQueueDrawer
                items={queueItems}
                accentColor={artworkPalette.accent}
                accentSoft={artworkPalette.accentSoft}
                placement="immersive-desktop"
                onPlayItem={onPlayQueueItem}
                onRemoveItem={onRemoveQueueItem}
                onClearQueue={onClearQueue}
              />
            </div>

            <div className="mt-4 flex items-center gap-3 px-1 text-foreground-muted">
              <SpeakerGlyph volume={effectiveVolume} />
              <Slider
                accentColor={artworkPalette.accent}
                aria-label="音量"
                max={1}
                onChange={(event) => onVolumeChange(Number(event.target.value))}
                step={0.01}
                trackClassName="immersive-slider-track h-1"
                value={effectiveVolume}
              />
            </div>
          </section>
        </div>

        <section
          className="flex h-[min(78vh,52rem)] min-h-0 w-full max-w-[42rem] min-w-0 flex-col justify-center justify-self-start overflow-hidden"
          aria-label="歌曲信息与歌词"
        >
          {isOpen ? lyricsPanel(false) : null}
        </section>
      </main>
    </div>
  );
}

function ImmersiveArtwork({
  artworkUrl,
  desktop = false,
  isPlaying,
  mobile = false,
  palette,
  playerStyle
}: {
  artworkUrl: string | null;
  desktop?: boolean;
  isPlaying: boolean;
  mobile?: boolean;
  palette: ArtworkPalette;
  playerStyle: PlayerStyle;
}) {
  const containerSizeClass = mobile
    ? "w-[min(68vw,calc(31*var(--app-dvh)),22rem)]"
    : desktop
      ? "h-[min(50vh,30rem)] w-auto"
      : "h-[min(60vh,30rem)] w-auto";
  const discRingGradient = `conic-gradient(from 0deg at 50% 50%, ${palette.accentSoft} 0deg, transparent 90deg, ${palette.accentSoft} 180deg, transparent 270deg, ${palette.accentSoft} 360deg)`;

  return (
    <div className={`relative flex aspect-square max-w-full items-center justify-center ${containerSizeClass}`}>
      <div className="relative flex aspect-square w-full items-center justify-center overflow-visible">
        {playerStyle === "square-cover" ? (
          <SquareAlbumCover
            artworkUrl={artworkUrl}
            className={`${desktop ? "rounded-[0.75rem]" : "rounded-[1.25rem]"} h-full w-full shadow-[0_26px_90px_rgba(0,0,0,0.35)]`}
          />
        ) : (
          <>
            <div
              className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-full border border-white/5 bg-gradient-to-tr from-[#020202] via-[#111111] to-[#1a1a1a] shadow-[0_26px_90px_rgba(0,0,0,0.55)] animate-spin-slow"
              style={{ animationPlayState: isPlaying ? "running" : "paused" }}
            >
              <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_70%_30%,rgba(255,255,255,0.1),transparent_40%)]" />
              <div className="absolute inset-0 rounded-full" style={{ background: discRingGradient }} />
              {artworkUrl ? (
                <div className="absolute z-10 aspect-square w-[48%] overflow-hidden rounded-full border border-white/10 shadow-[0_0_24px_rgba(0,0,0,0.35)]">
                  <img
                    loading="lazy"
                    alt=""
                    className="h-full w-full object-cover"
                    referrerPolicy="no-referrer"
                    src={getArtworkSourceUrl(artworkUrl)}
                  />
                </div>
              ) : null}
            </div>
            <VinylTonearm isPlaying={isPlaying} accentColor={palette.accent} />
          </>
        )}
      </div>
    </div>
  );
}

function TransportButton({
  ariaLabel,
  children,
  disabled,
  onClick
}: {
  ariaLabel: string;
  children: ReactNode;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      aria-label={ariaLabel}
      className="immersive-icon-btn inline-flex h-9 w-9 items-center justify-center rounded-lg text-foreground transition-colors duration-250 ease-out active:scale-95 disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
      disabled={disabled}
      onClick={onClick}
      title={ariaLabel}
      type="button"
    >
      {children}
    </button>
  );
}

function SpeakerGlyph({ volume }: { volume: number }) {
  return (
    <svg aria-hidden="true" fill="none" height="18" viewBox="0 0 24 24" width="18" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8">
      <path d="M11 5 6 9H3v6h3l5 4V5Z" />
      {volume <= 0.01 ? (
        <path d="m19 9-5 6m0-6 5 6" />
      ) : (
        <>
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M18.5 5.5a9 9 0 0 1 0 13" />
        </>
      )}
    </svg>
  );
}
