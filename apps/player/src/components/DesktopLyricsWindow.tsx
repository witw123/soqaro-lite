import { useEffect, useMemo, useState } from "react";
import { GripHorizontal, Pause, Play, SkipBack, SkipForward, X } from "lucide-react";
import {
  DESKTOP_LYRICS_CHANNEL,
  type DesktopLyricsCommand,
  type DesktopLyricsPayload
} from "@/hooks/useAudioEngine";
import { playerBridge } from "@/lib/bridge";
import {
  alignLyricLines,
  getActiveLyricIndex,
  getDisplayWords,
  getWordProgress,
  parseLyrics,
  selectBestLyrics
} from "@/lib/lyrics";

export function DesktopLyricsWindow() {
  const [state, setState] = useState<DesktopLyricsPayload | null>(null);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.lyricsWindow = "true";
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(DESKTOP_LYRICS_CHANNEL);
    channel.onmessage = (event) => {
      const data = event.data as DesktopLyricsPayload;
      if (data?.type === "state") setState(data);
    };
    return () => channel.close();
  }, []);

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

  const primaryLines = useMemo(() => parseLyrics(primarySource), [primarySource]);
  const translatedLines = useMemo(
    () => alignLyricLines(primaryLines, parseLyrics(state?.translatedLyric)),
    [primaryLines, state?.translatedLyric]
  );

  const activeIdx = useMemo(
    () => getActiveLyricIndex(primaryLines, state?.positionMs ?? 0),
    [primaryLines, state?.positionMs]
  );

  const activeLine = activeIdx >= 0 ? primaryLines[activeIdx] : null;
  const activeWords = activeIdx >= 0 ? getDisplayWords(primaryLines, activeIdx) : [];
  const activeTranslation = activeIdx >= 0 ? translatedLines[activeIdx] : null;

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="flex h-screen w-screen flex-col items-center justify-center px-4 select-none transition-colors duration-[250ms] ease-out"
      style={{
        backgroundColor: hovered ? "rgba(17, 17, 19, 0.72)" : "transparent",
        borderRadius: hovered ? "12px" : "0px"
      }}
    >
      {hovered ? (
        <div className="mb-1 flex items-center gap-2 text-white/90">
          <button
            type="button"
            aria-label="拖动歌词窗口"
            onMouseDown={() => void playerBridge.dragDesktopLyrics()}
            className="p-1 cursor-grab"
          >
            <GripHorizontal size={14} />
          </button>
          <button type="button" aria-label="上一首" onClick={() => sendCommand("prev")} className="p-1 cursor-pointer">
            <SkipBack size={14} />
          </button>
          <button
            type="button"
            aria-label={state?.isPlaying ? "暂停" : "播放"}
            onClick={() => sendCommand("toggle-play")}
            className="p-1 cursor-pointer"
          >
            {state?.isPlaying ? <Pause size={14} /> : <Play size={14} />}
          </button>
          <button type="button" aria-label="下一首" onClick={() => sendCommand("next")} className="p-1 cursor-pointer">
            <SkipForward size={14} />
          </button>
          <button
            type="button"
            aria-label="关闭桌面歌词"
            onClick={() => sendCommand("close")}
            className="p-1 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      ) : null}

      <div
        className="max-w-full truncate text-center text-xl font-bold leading-snug"
        style={{ filter: "drop-shadow(0 2px 6px rgba(0, 0, 0, 0.78))" }}
      >
        {activeLine ? (
          activeWords.length > 0 ? (
            activeWords.map((word, idx) => {
              const progress = getWordProgress(word, state?.positionMs ?? 0);
              const fillPercent = `${(progress * 100).toFixed(1)}%`;
              return (
                <span
                  key={`${activeLine.id}:${idx}`}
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
            <span className="text-white">{activeLine.text}</span>
          )
        ) : (
          <span className="text-white/90">
            {state?.trackTitle ? `${state.trackTitle} ${state.trackArtist}` : "Soqaro Lite"}
          </span>
        )}
      </div>

      {state?.showTranslation && activeTranslation ? (
        <div
          className="mt-0.5 max-w-full truncate text-center text-xs text-white/85"
          style={{ filter: "drop-shadow(0 1px 4px rgba(0, 0, 0, 0.78))" }}
        >
          {activeTranslation.text}
        </div>
      ) : null}
    </div>
  );
}
