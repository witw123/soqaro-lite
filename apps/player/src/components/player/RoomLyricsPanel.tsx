import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent
} from "react";
import {
  alignLyricLines,
  getActiveLyricIndex,
  getDisplayWords,
  getWordProgress,
  parseLyrics
} from "@/lib/lyrics";

export function hasChineseLyrics(value: string | null | undefined): boolean {
  if (!value?.trim()) return false;
  const content = value
    .replace(/^\[[^\]]+\]/gm, "")
    .replace(/\(\d+,\d+(?:,\d+)?\)/g, "")
    .replace(/\s/g, "");
  if (!content) return false;
  if (/[\u3040-\u30ff\uac00-\ud7af]/.test(content)) return false;
  const hanCount = (content.match(/[\u3400-\u9fff]/g) ?? []).length;
  const letterCount = (content.match(/[\p{L}]/gu) ?? []).length;
  return hanCount > 0 && (letterCount === 0 || hanCount / letterCount >= 0.5);
}

export function RoomLyricsPanel({
  lyrics,
  translatedLyrics,
  romanizedLyrics,
  positionMs,
  isPlaying,
  align = "left",
  immersive = false,
  mobile = false,
  showTranslation = true,
  showRomanized = false,
  offsetMs = 0,
  onOffsetChange,
  onToggleTranslation,
  onToggleRomanized,
  onSeek
}: {
  lyrics: string | null;
  translatedLyrics?: string | null;
  romanizedLyrics?: string | null;
  positionMs: number;
  isPlaying: boolean;
  align?: "left" | "center";
  immersive?: boolean;
  mobile?: boolean;
  showTranslation?: boolean;
  showRomanized?: boolean;
  offsetMs?: number;
  onOffsetChange?: (nextOffsetMs: number) => void;
  onToggleTranslation?: () => void;
  onToggleRomanized?: () => void;
  onSeek?: (positionMs: number) => void;
}) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLParagraphElement | null>(null);
  const startSentinelRef = useRef<HTMLDivElement | null>(null);
  const endSentinelRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextActivationRef = useRef(false);
  const [pendingSeekLineId, setPendingSeekLineId] = useState<string | null>(null);

  // Smooth rAF interpolation between audio timeupdate ticks for buttery word fill
  const [smoothPositionMs, setSmoothPositionMs] = useState(positionMs);
  const anchorRef = useRef({ baseMs: positionMs, at: performance.now() });

  useEffect(() => {
    anchorRef.current = { baseMs: positionMs, at: performance.now() };
    setSmoothPositionMs(positionMs);
  }, [positionMs]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTick = 0;
    const step = () => {
      const now = performance.now();
      if (now - lastTick >= 32) {
        lastTick = now;
        setSmoothPositionMs(anchorRef.current.baseMs + Math.max(0, now - anchorRef.current.at));
      }
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const isChinese = useMemo(() => hasChineseLyrics(lyrics), [lyrics]);
  const lines = useMemo(() => parseLyrics(lyrics), [lyrics]);
  const translatedLines = useMemo(
    () => (isChinese ? [] : alignLyricLines(lines, parseLyrics(translatedLyrics))),
    [isChinese, lines, translatedLyrics]
  );
  const romanizedLines = useMemo(
    () => (isChinese ? [] : alignLyricLines(lines, parseLyrics(romanizedLyrics))),
    [isChinese, lines, romanizedLyrics]
  );
  const displayWordsByLine = useMemo(
    () => lines.map((_, idx) => getDisplayWords(lines, idx)),
    [lines]
  );

  const effectivePositionMs = Math.max(0, smoothPositionMs + offsetMs);
  const activeIndex = useMemo(
    () => getActiveLyricIndex(lines, effectivePositionMs),
    [lines, effectivePositionMs]
  );

  useEffect(() => {
    setPendingSeekLineId(null);
  }, [activeIndex]);

  useEffect(() => {
    if (activeIndex < 0) return;
    activeLineRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center"
    });
  }, [activeIndex]);

  // IntersectionObserver fallback when scroll-driven animations are unavailable
  useEffect(() => {
    const scroller = scrollContainerRef.current;
    const startSentinel = startSentinelRef.current;
    const endSentinel = endSentinelRef.current;
    if (!scroller || !startSentinel || !endSentinel) return;
    if (typeof CSS !== "undefined" && CSS.supports("animation-timeline", "scroll(self block)")) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.target === startSentinel) {
            scroller.classList.toggle("lyrics-more-start", !entry.isIntersecting);
          } else if (entry.target === endSentinel) {
            scroller.classList.toggle("lyrics-more-end", !entry.isIntersecting);
          }
        }
      },
      { root: scroller, threshold: 0 }
    );
    observer.observe(startSentinel);
    observer.observe(endSentinel);
    return () => observer.disconnect();
  }, [lines.length]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragStartRef.current = { x: event.clientX, y: event.clientY };
  };
  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    if (!start) return;
    if (Math.abs(event.clientX - start.x) > 6 || Math.abs(event.clientY - start.y) > 6) {
      suppressNextActivationRef.current = true;
    }
  };
  const handlePointerEnd = () => {
    dragStartRef.current = null;
    if (suppressNextActivationRef.current) {
      window.setTimeout(() => {
        suppressNextActivationRef.current = false;
      }, 0);
    }
  };

  const handleLineClick = (lineId: string, timeMs: number | null) => {
    if (suppressNextActivationRef.current) {
      suppressNextActivationRef.current = false;
      return;
    }
    if (timeMs === null || !onSeek) return;
    setPendingSeekLineId(lineId);
    onSeek(Math.max(0, timeMs - offsetMs));
  };

  const canToggleTranslation = !isChinese && translatedLines.some(Boolean) && Boolean(onToggleTranslation);
  const canToggleRomanized = !isChinese && romanizedLines.some(Boolean) && Boolean(onToggleRomanized);

  return (
    <section
      aria-label="歌词"
      className="pointer-events-auto relative z-20 mx-auto flex h-full w-full flex-1 flex-col overflow-hidden"
    >
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div
          ref={scrollContainerRef}
          className={`lyrics-scroller ${mobile ? "hide-scrollbar" : "app-scroll"} h-full touch-pan-y overflow-y-auto ${
            align === "left" ? "pl-5 pr-4 sm:pl-6" : "px-3"
          }`}
          style={
            {
              paddingTop: "clamp(2rem, 28%, 6.5rem)",
              paddingBottom: "clamp(2rem, 28%, 6.5rem)",
              "--fade-size": "2.75rem"
            } as CSSProperties
          }
          onPointerCancel={handlePointerEnd}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
        >
          <div ref={startSentinelRef} aria-hidden="true" className="h-px w-full shrink-0" />
          {lines.length > 0 ? (
            <div
              className={`mx-auto flex min-h-full w-full flex-col justify-start gap-4 py-1 sm:gap-5 sm:py-2 ${
                align === "left" ? "items-start text-left" : "items-center text-center"
              }`}
            >
              {lines.map((line, index) => {
                const isActive = index === activeIndex;
                const isPendingSeek = !isActive && line.id === pendingSeekLineId;
                const canSeekLine = line.timeMs !== null && Boolean(onSeek);
                const displayWords = displayWordsByLine[index] ?? [];
                const tr = translatedLines[index]?.text ?? null;
                const ro = romanizedLines[index]?.text ?? null;

                return (
                  <p
                    key={line.id}
                    ref={isActive ? activeLineRef : undefined}
                    aria-current={isActive ? "true" : undefined}
                    onClick={canSeekLine ? () => handleLineClick(line.id, line.timeMs) : undefined}
                    onKeyDown={
                      canSeekLine
                        ? (event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              handleLineClick(line.id, line.timeMs);
                            }
                          }
                        : undefined
                    }
                    role={canSeekLine ? "button" : undefined}
                    tabIndex={canSeekLine ? 0 : undefined}
                    data-testid="room-lyrics-line"
                    style={{
                      fontSize: isActive
                        ? immersive
                          ? "1.55rem"
                          : "1.35rem"
                        : immersive
                          ? "1.05rem"
                          : "1rem"
                    }}
                    className={[
                      "group/line relative flex w-full shrink-0 items-center break-words leading-[1.42] [text-wrap:balance] transition-[color,opacity] duration-250 ease-out",
                      align === "left" ? "justify-start text-left" : "justify-center text-center",
                      canSeekLine
                        ? "cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                        : "",
                      isActive
                        ? "room-lyrics-line--active py-0.5 font-semibold"
                        : isPendingSeek
                          ? "room-lyrics-line--pending py-0.5 font-medium"
                          : "room-lyrics-line--inactive py-0.5 font-medium",
                      mobile ? "max-w-none px-1" : "max-w-[40rem]"
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    {canSeekLine && !isActive && align === "left" ? (
                      <span
                        aria-hidden="true"
                        className="room-lyrics-play-cue pointer-events-none absolute -left-4 top-1/2 -translate-y-1/2 opacity-0 transition-opacity duration-250 ease-out group-hover/line:opacity-100 hidden sm:inline-flex"
                      >
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M8 5v14l11-7z" />
                        </svg>
                      </span>
                    ) : null}

                    <span className="block w-full whitespace-pre-wrap">
                      {displayWords.length > 0
                        ? displayWords.map((word, wordIndex) => {
                            if (!isActive) {
                              return (
                                <span
                                  key={`${line.id}:w:${wordIndex}`}
                                  className="inline-block whitespace-pre"
                                >
                                  {word.text}
                                </span>
                              );
                            }
                            if (!word.text.trim()) {
                              return (
                                <span
                                  key={`${line.id}:w:${wordIndex}`}
                                  className="inline whitespace-pre opacity-[0.44]"
                                >
                                  {word.text}
                                </span>
                              );
                            }
                            const progress = getWordProgress(word, effectivePositionMs);
                            if (progress >= 1) {
                              return (
                                <span
                                  key={`${line.id}:w:${wordIndex}`}
                                  className="inline-block whitespace-pre opacity-100"
                                >
                                  {word.text}
                                </span>
                              );
                            }
                            if (progress <= 0) {
                              return (
                                <span
                                  key={`${line.id}:w:${wordIndex}`}
                                  className="inline-block whitespace-pre opacity-[0.44]"
                                >
                                  {word.text}
                                </span>
                              );
                            }
                            const fillPercent = `${(progress * 100).toFixed(1)}%`;
                            return (
                              <span
                                key={`${line.id}:w:${wordIndex}`}
                                className="inline-block whitespace-pre"
                                style={{
                                  backgroundImage: `linear-gradient(to right, var(--lyric-active-ink, var(--foreground)) 0%, var(--lyric-active-ink, var(--foreground)) ${fillPercent}, color-mix(in oklab, var(--lyric-active-ink, var(--foreground)) 44%, transparent) ${fillPercent}, color-mix(in oklab, var(--lyric-active-ink, var(--foreground)) 44%, transparent) 100%)`,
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
                        : line.text}

                      {!isChinese && showTranslation && tr && tr !== line.text ? (
                        <span
                          className={`mt-1 block font-normal leading-[1.45] ${
                            isActive
                              ? "room-lyrics-sub--active text-[max(13px,0.72em)]"
                              : "room-lyrics-sub--inactive text-xs"
                          }`}
                        >
                          {tr}
                        </span>
                      ) : null}

                      {!isChinese && showRomanized && ro && ro !== line.text ? (
                        <span
                          className={`mt-1 block font-normal leading-[1.45] ${
                            isActive
                              ? "room-lyrics-sub--romanized text-[max(12px,0.68em)]"
                              : "room-lyrics-sub--inactive text-xs"
                          }`}
                        >
                          {ro}
                        </span>
                      ) : null}
                    </span>
                  </p>
                );
              })}
            </div>
          ) : (
            <p className="flex h-full items-center justify-center text-sm text-foreground-muted">
              暂无歌词
            </p>
          )}
          <div ref={endSentinelRef} aria-hidden="true" className="h-px w-full shrink-0" />
        </div>
      </div>

      {canToggleTranslation || canToggleRomanized || onOffsetChange ? (
        <div
          data-lyrics-controls="true"
          className={`flex shrink-0 items-center gap-2 pt-2 ${
            align === "left" ? "justify-start pl-5 sm:pl-6" : "justify-center"
          }`}
        >
          {canToggleTranslation ? (
            <button
              type="button"
              aria-label={showTranslation ? "关闭翻译" : "开启翻译"}
              aria-pressed={showTranslation}
              onClick={onToggleTranslation}
              className={`room-lyrics-control-btn inline-flex h-7 min-w-7 items-center justify-center rounded-full border-[0.5px] px-2 text-xs font-medium transition-colors duration-250 ease-out cursor-pointer ${
                showTranslation ? "room-lyrics-control-btn--active" : ""
              }`}
            >
              译
            </button>
          ) : null}
          {canToggleRomanized ? (
            <button
              type="button"
              aria-label={showRomanized ? "关闭音译" : "开启音译"}
              aria-pressed={showRomanized}
              onClick={onToggleRomanized}
              className={`room-lyrics-control-btn inline-flex h-7 min-w-7 items-center justify-center rounded-full border-[0.5px] px-2 text-xs font-medium transition-colors duration-250 ease-out cursor-pointer ${
                showRomanized ? "room-lyrics-control-btn--active" : ""
              }`}
            >
              音
            </button>
          ) : null}
          {onOffsetChange && lines.length > 0 ? (
            <div className="room-lyrics-offset-group inline-flex h-7 items-center rounded-full border-[0.5px] px-1 text-xs text-foreground-muted">
              <button
                type="button"
                aria-label="歌词提前 0.5 秒"
                onClick={() => onOffsetChange(offsetMs - 500)}
                className="px-1.5 hover:text-foreground cursor-pointer"
              >
                -0.5s
              </button>
              {offsetMs !== 0 ? (
                <button
                  type="button"
                  title="重置歌词偏移"
                  onClick={() => onOffsetChange(0)}
                  className="px-1 tabular-nums text-foreground cursor-pointer"
                >
                  {offsetMs > 0 ? `+${(offsetMs / 1000).toFixed(1)}s` : `${(offsetMs / 1000).toFixed(1)}s`}
                </button>
              ) : null}
              <button
                type="button"
                aria-label="歌词延后 0.5 秒"
                onClick={() => onOffsetChange(offsetMs + 500)}
                className="px-1.5 hover:text-foreground cursor-pointer"
              >
                +0.5s
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
