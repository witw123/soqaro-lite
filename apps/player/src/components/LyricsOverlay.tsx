import { useEffect, useMemo, useRef } from "react";
import { ChevronDown } from "lucide-react";
import {
  alignLyricLines,
  getActiveLyricIndex,
  getDisplayWords,
  getWordProgress,
  parseLyrics,
  selectBestLyrics
} from "@/lib/lyrics";
import { usePlayerStore } from "@/stores/player-store";
import { useSettingsStore } from "@/stores/settings-store";
import type { UnifiedAudioController } from "@/hooks/useAudioEngine";

export function LyricsOverlay({ controller }: { controller: UnifiedAudioController }) {
  const lyricsOpen = usePlayerStore((s) => s.lyricsOpen);
  const setLyricsOpen = usePlayerStore((s) => s.setLyricsOpen);
  const lyrics = usePlayerStore((s) => s.lyrics);
  const showTranslation = useSettingsStore((s) => s.showTranslation);
  const showRomanized = useSettingsStore((s) => s.showRomanized);
  const setShowTranslation = useSettingsStore((s) => s.setShowTranslation);
  const setShowRomanized = useSettingsStore((s) => s.setShowRomanized);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const activeRowRef = useRef<HTMLButtonElement | null>(null);

  const primarySource = useMemo(
    () =>
      selectBestLyrics({
        wordSyncedLyric: lyrics?.wordSyncedLyric,
        plainLyric: lyrics?.plainLyric
      }),
    [lyrics]
  );

  const primaryLines = useMemo(() => parseLyrics(primarySource), [primarySource]);
  const translatedLines = useMemo(
    () => alignLyricLines(primaryLines, parseLyrics(lyrics?.translatedLyric)),
    [primaryLines, lyrics?.translatedLyric]
  );
  const romanizedLines = useMemo(
    () => alignLyricLines(primaryLines, parseLyrics(lyrics?.romanizedLyric)),
    [primaryLines, lyrics?.romanizedLyric]
  );

  const activeIndex = useMemo(
    () => getActiveLyricIndex(primaryLines, controller.activePositionMs),
    [primaryLines, controller.activePositionMs]
  );

  useEffect(() => {
    if (!lyricsOpen || activeIndex < 0) return;
    activeRowRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center"
    });
  }, [activeIndex, lyricsOpen]);

  // Fallback fade markers for engines without scroll-driven animations
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !lyricsOpen) return;
    if (typeof CSS !== "undefined" && CSS.supports("animation-timeline", "scroll(self block)")) {
      return;
    }
    const update = () => {
      el.classList.toggle("lyrics-more-start", el.scrollTop > 4);
      el.classList.toggle("lyrics-more-end", el.scrollTop + el.clientHeight < el.scrollHeight - 4);
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    return () => el.removeEventListener("scroll", update);
  }, [lyricsOpen, primaryLines.length]);

  if (!lyricsOpen) return null;

  const track = controller.activeTrack;
  const hasTranslation = translatedLines.some(Boolean);
  const hasRomanized = romanizedLines.some(Boolean);

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col"
      style={{
        backgroundColor: "var(--background)",
        paddingTop: "var(--safe-area-top)",
        paddingBottom: "calc(4.5rem + var(--safe-area-bottom))"
      }}
    >
      <header
        className="flex items-center justify-between gap-3 px-5 py-3"
        style={{ borderBottom: "0.5px solid var(--surface-border)" }}
      >
        <button
          type="button"
          onClick={() => setLyricsOpen(false)}
          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs text-foreground-muted hover:text-foreground cursor-pointer"
          style={{ border: "0.5px solid var(--surface-border)" }}
        >
          <ChevronDown size={15} />
          <span>收起歌词</span>
        </button>

        <div className="min-w-0 text-center">
          <div className="truncate text-sm font-semibold">{track?.title || "暂无播放"}</div>
          <div className="truncate text-xs text-foreground-muted">{track?.artist || ""}</div>
        </div>

        <div className="flex items-center gap-1.5">
          {hasTranslation ? (
            <button
              type="button"
              onClick={() => setShowTranslation(!showTranslation)}
              className="rounded-md px-2 py-1 text-xs cursor-pointer"
              style={{
                border: "0.5px solid var(--surface-border)",
                backgroundColor: showTranslation ? "var(--accent-subtle)" : "transparent",
                color: showTranslation ? "var(--accent-muted)" : "var(--foreground-muted)"
              }}
            >
              译
            </button>
          ) : null}
          {hasRomanized ? (
            <button
              type="button"
              onClick={() => setShowRomanized(!showRomanized)}
              className="rounded-md px-2 py-1 text-xs cursor-pointer"
              style={{
                border: "0.5px solid var(--surface-border)",
                backgroundColor: showRomanized ? "var(--accent-subtle)" : "transparent",
                color: showRomanized ? "var(--accent-muted)" : "var(--foreground-muted)"
              }}
            >
              音
            </button>
          ) : null}
        </div>
      </header>

      <div className="grid flex-1 min-h-0 md:grid-cols-[320px_1fr] gap-6 px-6 py-6 max-w-5xl w-full mx-auto">
        <div className="hidden md:flex flex-col items-center justify-center gap-4">
          {track?.artworkUrl ? (
            <img
              src={track.artworkUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="h-64 w-64 rounded-xl object-cover"
              style={{ border: "0.5px solid var(--surface-border)" }}
            />
          ) : (
            <div
              className="flex h-64 w-64 items-center justify-center rounded-xl bg-surface text-foreground-muted text-xl"
              style={{ border: "0.5px solid var(--surface-border)" }}
            >
              ♪
            </div>
          )}
          <div className="text-center">
            <div className="text-base font-semibold">{track?.title || "暂无曲目"}</div>
            <div className="text-xs text-foreground-muted">{track?.artist || ""}</div>
          </div>
        </div>

        <div
          ref={scrollerRef}
          className="lyrics-scroller app-scroll flex flex-col gap-5 py-24 px-2"
        >
          {primaryLines.length === 0 ? (
            <div className="my-auto text-center text-sm text-foreground-muted">暂无歌词</div>
          ) : (
            primaryLines.map((line, index) => {
              const isActive = index === activeIndex;
              const words = isActive ? getDisplayWords(primaryLines, index) : [];
              const tr = translatedLines[index];
              const ro = romanizedLines[index];

              return (
                <button
                  key={line.id}
                  ref={isActive ? activeRowRef : undefined}
                  type="button"
                  onClick={() => {
                    if (line.timeMs !== null) controller.seekTo(line.timeMs);
                  }}
                  className={`text-left transition-colors duration-[250ms] ease-out cursor-pointer ${
                    isActive ? "lyrics-line--active" : "lyrics-line--inactive"
                  }`}
                >
                  <div className={isActive ? "text-xl font-semibold leading-relaxed" : "text-base leading-relaxed"}>
                    {isActive && words.length > 0
                      ? words.map((word, wIdx) => {
                          const progress = getWordProgress(word, controller.activePositionMs);
                          const fillPercent = `${(progress * 100).toFixed(1)}%`;
                          return (
                            <span
                              key={`${line.id}:w:${wIdx}`}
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
                  </div>
                  {showTranslation && tr ? (
                    <div className="mt-1 text-xs text-foreground-muted">{tr.text}</div>
                  ) : null}
                  {showRomanized && ro ? (
                    <div className="mt-0.5 text-xs text-foreground-muted opacity-80">
                      {ro.text}
                    </div>
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
