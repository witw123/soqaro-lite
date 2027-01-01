import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent
} from "react";
import { Pause, Play, SkipBack, SkipForward, X } from "lucide-react";
import {
  DESKTOP_LYRICS_CHANNEL,
  type DesktopLyricsCommand,
  type DesktopLyricsPayload
} from "@/hooks/useAudioEngine";
import { playerBridge } from "@/lib/bridge";
import { formatDurationMs } from "@/lib/format";
import {
  alignLyricLines,
  getActiveLyricIndex,
  getDisplayWords,
  getWordProgress,
  parseLyrics,
  selectBestLyrics
} from "@/lib/lyrics";
import { toCssUrlValue } from "./player/artwork-colors";
import { hasChineseLyrics } from "./player/RoomLyricsPanel";

export function DesktopLyricsWindow() {
  const [state, setState] = useState<DesktopLyricsPayload | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [surfaceSize, setSurfaceSize] = useState({ width: 860, height: 96 });
  const [overflowPx, setOverflowPx] = useState(0);
  const [smoothPositionMs, setSmoothPositionMs] = useState(0);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const textContentRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const autoCollapseRef = useRef<number | null>(null);
  const anchorRef = useRef({ baseMs: 0, receivedAt: performance.now() });

  useEffect(() => {
    document.documentElement.dataset.lyricsWindow = "true";
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(DESKTOP_LYRICS_CHANNEL);
    channel.onmessage = (event) => {
      const data = event.data as DesktopLyricsPayload;
      if (data?.type === "state") {
        setState(data);
        const hostElapsed =
          data.anchorAt > 0 && data.isPlaying
            ? Math.max(0, Math.min(500, Date.now() - data.anchorAt))
            : 0;
        const base = data.positionMs + hostElapsed;
        anchorRef.current = { baseMs: base, receivedAt: performance.now() };
        setSmoothPositionMs(base);
      }
    };
    return () => channel.close();
  }, []);

  useEffect(() => {
    if (!state?.isPlaying) return;
    let rafId = 0;
    let lastTick = 0;
    const step = () => {
      const now = performance.now();
      if (now - lastTick >= 32) {
        lastTick = now;
        setSmoothPositionMs(
          anchorRef.current.baseMs + Math.max(0, now - anchorRef.current.receivedAt)
        );
      }
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [state?.isPlaying, state?.positionMs]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setSurfaceSize({ width: rect.width, height: rect.height });
      }
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  const resetAutoCollapse = useCallback(() => {
    if (autoCollapseRef.current) window.clearTimeout(autoCollapseRef.current);
    autoCollapseRef.current = window.setTimeout(() => setIsExpanded(false), 5000);
  }, []);

  useEffect(
    () => () => {
      if (autoCollapseRef.current) window.clearTimeout(autoCollapseRef.current);
    },
    []
  );

  const sendCommand = (action: DesktopLyricsCommand["action"]) => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(DESKTOP_LYRICS_CHANNEL);
    channel.postMessage({ type: "command", action } satisfies DesktopLyricsCommand);
    channel.close();
  };

  const primarySource = useMemo(
    () =>
      selectBestLyrics({
        wordSyncedLyric: state?.wordSyncedLyric,
        plainLyric: state?.plainLyric
      }),
    [state?.wordSyncedLyric, state?.plainLyric]
  );

  const isChinese = useMemo(() => hasChineseLyrics(primarySource), [primarySource]);
  const lines = useMemo(() => parseLyrics(primarySource), [primarySource]);
  const translatedLines = useMemo(
    () => (isChinese ? [] : alignLyricLines(lines, parseLyrics(state?.translatedLyric))),
    [isChinese, lines, state?.translatedLyric]
  );
  const romanizedLines = useMemo(
    () => (isChinese ? [] : alignLyricLines(lines, parseLyrics(state?.romanizedLyric))),
    [isChinese, lines, state?.romanizedLyric]
  );

  const activeIndex = useMemo(
    () => (lines.length > 0 ? Math.max(0, getActiveLyricIndex(lines, smoothPositionMs)) : -1),
    [lines, smoothPositionMs]
  );
  const activeLine = activeIndex >= 0 ? lines[activeIndex] : null;
  const displayWords = useMemo(
    () => (activeIndex >= 0 ? getDisplayWords(lines, activeIndex) : []),
    [lines, activeIndex]
  );
  const lineText =
    displayWords.length > 0
      ? displayWords.map((w) => w.text).join("")
      : activeLine?.text ?? null;

  const subLineText = useMemo(() => {
    if (activeIndex < 0 || isChinese) return null;
    if (state?.showTranslation) {
      const tr = translatedLines[activeIndex]?.text?.trim() || null;
      if (tr && tr !== lineText) return tr;
    }
    if (state?.showRomanized) {
      const ro = romanizedLines[activeIndex]?.text?.trim() || null;
      if (ro && ro !== lineText) return ro;
    }
    return null;
  }, [
    activeIndex,
    isChinese,
    lineText,
    romanizedLines,
    state?.showRomanized,
    state?.showTranslation,
    translatedLines
  ]);

  const hasSubLine = Boolean(subLineText);
  const availableHeight = Math.max(44, surfaceSize.height - 10);
  const baseFontSize = hasSubLine
    ? Math.round(Math.min(48, Math.floor((availableHeight - 6) / 2.02), Math.max(15, availableHeight * 0.4)))
    : Math.round(Math.min(56, Math.floor(availableHeight * 0.66), Math.max(18, availableHeight * 0.52)));
  const subFontSize = Math.round(
    Math.max(12, Math.min(Math.floor((availableHeight - baseFontSize * 1.24 - 6) / 1.32), baseFontSize * 0.56))
  );

  useEffect(() => {
    const container = containerRef.current;
    const text = textContentRef.current;
    if (!container || !text) {
      setOverflowPx(0);
      return;
    }
    const update = () => {
      const diff = text.scrollWidth - container.clientWidth;
      setOverflowPx(diff > 4 ? diff : 0);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver(update);
    obs.observe(container);
    obs.observe(text);
    return () => obs.disconnect();
  }, [activeIndex, lineText, baseFontSize, surfaceSize.width]);

  const scrollOffset = useMemo(() => {
    if (overflowPx <= 0 || displayWords.length === 0) return 0;
    const startMs = displayWords[0]?.timeMs ?? 0;
    const last = displayWords[displayWords.length - 1];
    const endMs = (last?.timeMs ?? 0) + (last?.durationMs ?? 1000);
    const ratio = Math.min(1, Math.max(0, (smoothPositionMs - startMs) / Math.max(800, endMs - startMs)));
    return -Math.min(overflowPx, Math.round(ratio * (overflowPx + 24)));
  }, [displayWords, overflowPx, smoothPositionMs]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button")) return;
    dragStartRef.current = { x: event.clientX, y: event.clientY };
    void playerBridge.dragDesktopLyrics();
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button")) return;
    if (dragStartRef.current) {
      const dx = Math.abs(event.clientX - dragStartRef.current.x);
      const dy = Math.abs(event.clientY - dragStartRef.current.y);
      if (dx < 6 && dy < 6) {
        setIsExpanded((prev) => {
          const next = !prev;
          if (next) resetAutoCollapse();
          return next;
        });
      }
    }
    dragStartRef.current = null;
  };

  const showLeftTrackInfo = surfaceSize.width >= 560;
  const isBeforeFirstLine = Boolean(
    activeIndex === 0 &&
      activeLine?.timeMs !== null &&
      activeLine?.timeMs !== undefined &&
      smoothPositionMs < activeLine.timeMs
  );

  return (
    <div
      ref={rootRef}
      className={`desktop-lyrics-surface group relative flex h-screen w-screen min-w-0 items-center justify-center rounded-2xl px-3 py-1 text-white select-none cursor-grab active:cursor-grabbing transition-[background-color] duration-250 ease-out ${
        isExpanded ? "bg-zinc-950/60" : "bg-transparent"
      }`}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") {
          setIsExpanded(true);
          resetAutoCollapse();
        }
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") {
          if (autoCollapseRef.current) window.clearTimeout(autoCollapseRef.current);
          setIsExpanded(false);
        }
      }}
      onPointerMove={() => {
        if (isExpanded) resetAutoCollapse();
      }}
    >
      {/* Left Floating Track Card */}
      {showLeftTrackInfo ? (
        <div
          className={`absolute left-3 top-1/2 -translate-y-1/2 z-20 flex max-w-[14rem] items-center rounded-xl bg-zinc-950/88 backdrop-blur-md border-[0.5px] border-white/15 px-2.5 py-1.5 shadow-[0_6px_20px_rgba(0,0,0,0.45)] transition-[opacity,transform] duration-250 ease-out ${
            isExpanded
              ? "opacity-100 scale-100 pointer-events-auto"
              : "opacity-0 scale-95 pointer-events-none -translate-x-2"
          }`}
        >
          <div
            aria-hidden="true"
            className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg border-[0.5px] border-white/15 bg-black/40 bg-cover bg-center"
            style={{ backgroundImage: toCssUrlValue(state?.artworkUrl) }}
          >
            {!state?.artworkUrl ? (
              <div className="grid h-full w-full place-items-center text-white/60 text-xs">♪</div>
            ) : null}
          </div>
          <div className="ml-2 flex min-w-0 flex-col text-left leading-tight">
            <span className="truncate text-xs font-semibold text-white">
              {state?.trackTitle || "等待选择歌曲"}
            </span>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-white/75 truncate">
              {state?.trackArtist ? <span className="truncate">{state.trackArtist}</span> : null}
              <span className="shrink-0 tabular-nums text-white/55">
                {formatDurationMs(smoothPositionMs)}
                {state?.durationMs ? ` / ${formatDurationMs(state.durationMs)}` : ""}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {/* Center Karaoke Line */}
      <div
        ref={containerRef}
        className="relative z-10 flex h-full w-full min-w-0 flex-col justify-center items-center overflow-hidden px-4 text-center select-none"
      >
        <div
          ref={textContentRef}
          className={`whitespace-nowrap ${
            overflowPx > 0 ? "self-start text-left" : "self-center text-center"
          } font-bold tracking-tight text-white leading-[1.22]`}
          style={{
            fontSize: `${baseFontSize}px`,
            filter:
              "drop-shadow(0 1px 3px rgba(0, 0, 0, 0.85)) drop-shadow(0 0 1px rgba(0, 0, 0, 0.92))",
            transform: overflowPx > 0 && scrollOffset !== 0 ? `translateX(${scrollOffset}px)` : undefined
          }}
        >
          {lines.length > 0 && displayWords.length > 0 ? (
            displayWords.map((word, idx) => {
              if (!word.text.trim()) {
                return (
                  <span key={`${activeLine?.id}:${idx}`} className="inline whitespace-pre opacity-[0.55] text-white font-bold">
                    {word.text}
                  </span>
                );
              }
              if (isBeforeFirstLine) {
                return (
                  <span key={`${activeLine?.id}:${idx}`} className="inline-block whitespace-pre opacity-80 text-white font-bold">
                    {word.text}
                  </span>
                );
              }
              const progress = getWordProgress(word, smoothPositionMs);
              if (progress >= 1) {
                return (
                  <span key={`${activeLine?.id}:${idx}`} className="inline-block whitespace-pre opacity-100 text-white font-bold">
                    {word.text}
                  </span>
                );
              }
              if (progress <= 0) {
                return (
                  <span key={`${activeLine?.id}:${idx}`} className="inline-block whitespace-pre opacity-[0.55] text-white font-bold">
                    {word.text}
                  </span>
                );
              }
              const fillPercent = `${(progress * 100).toFixed(1)}%`;
              return (
                <span
                  key={`${activeLine?.id}:${idx}`}
                  className="inline-block whitespace-pre font-bold"
                  style={{
                    backgroundImage: `linear-gradient(to right, #ffffff 0%, #ffffff ${fillPercent}, rgba(255, 255, 255, 0.55) ${fillPercent}, rgba(255, 255, 255, 0.55) 100%)`,
                    backgroundClip: "text",
                    WebkitBackgroundClip: "text",
                    color: "transparent",
                    WebkitTextFillColor: "transparent",
                    WebkitBoxDecorationBreak: "clone",
                    boxDecorationBreak: "clone"
                  }}
                >
                  {word.text}
                </span>
              );
            })
          ) : (
            <span className="block truncate text-white/90">
              {lineText ?? (state?.trackTitle || "Soqaro Lite")}
            </span>
          )}
        </div>

        {hasSubLine ? (
          <div
            className="mt-1 max-w-full truncate text-white/82 font-medium leading-[1.3]"
            style={{
              fontSize: `${subFontSize}px`,
              filter: "drop-shadow(0 1px 2px rgba(0, 0, 0, 0.85))"
            }}
          >
            {subLineText}
          </div>
        ) : null}
      </div>

      {/* Right Floating Transport Controls */}
      <div
        className={`absolute right-3 top-1/2 -translate-y-1/2 z-20 flex shrink-0 items-center gap-1 rounded-full bg-zinc-950/88 backdrop-blur-md border-[0.5px] border-white/15 px-1.5 py-1 shadow-[0_6px_20px_rgba(0,0,0,0.45)] cursor-default transition-[opacity,transform] duration-250 ease-out ${
          isExpanded
            ? "opacity-100 scale-100 pointer-events-auto"
            : "opacity-0 scale-95 pointer-events-none translate-x-2"
        }`}
        onClick={resetAutoCollapse}
      >
        <button
          type="button"
          aria-label="上一首"
          onClick={() => sendCommand("prev")}
          className="grid h-7 w-7 place-items-center rounded-full text-white/80 hover:bg-white/15 hover:text-white cursor-pointer"
        >
          <SkipBack size={14} />
        </button>
        <button
          type="button"
          aria-label={state?.isPlaying ? "暂停" : "播放"}
          onClick={() => sendCommand("toggle-play")}
          className="grid h-7 w-7 place-items-center rounded-full bg-white text-zinc-950 hover:opacity-90 cursor-pointer"
        >
          {state?.isPlaying ? <Pause size={13} /> : <Play size={13} className="translate-x-[0.5px]" />}
        </button>
        <button
          type="button"
          aria-label="下一首"
          onClick={() => sendCommand("next")}
          className="grid h-7 w-7 place-items-center rounded-full text-white/80 hover:bg-white/15 hover:text-white cursor-pointer"
        >
          <SkipForward size={14} />
        </button>
        <button
          type="button"
          aria-label="关闭桌面歌词"
          onClick={() => sendCommand("close")}
          className="grid h-7 w-7 place-items-center rounded-full text-white/75 hover:bg-white/15 hover:text-white cursor-pointer"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
