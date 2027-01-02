import { useEffect, useState, type CSSProperties } from "react";
import type { PlayerStyle } from "@/lib/types";
import { getArtworkSourceUrl, withAlpha } from "./artwork-colors";

export function SquareAlbumCover({
  artworkUrl,
  className = "",
  style
}: {
  artworkUrl: string | null;
  className?: string;
  style?: CSSProperties;
}) {
  const [loadError, setLoadError] = useState(false);
  const src = artworkUrl ? getArtworkSourceUrl(artworkUrl) : null;

  useEffect(() => {
    setLoadError(false);
  }, [artworkUrl]);

  const showImage = Boolean(src && !loadError);

  return (
    <div
      aria-hidden="true"
      className={`relative overflow-hidden bg-surface border border-surface-border shadow-sm ${className}`}
      data-testid="square-album-cover"
      style={style}
    >
      {showImage ? (
        <img
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
          loading="eager"
          referrerPolicy="no-referrer"
          src={src!}
          onError={() => setLoadError(true)}
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-foreground-muted">
          <svg
            aria-hidden="true"
            fill="none"
            height="20"
            viewBox="0 0 24 24"
            width="20"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.6"
          >
            <path d="M9 18V5l10-2v13" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="16" cy="16" r="3" />
          </svg>
        </div>
      )}
    </div>
  );
}

export function VinylBadge({
  isPlaying,
  compact = false,
  accentColor = "rgb(161 161 170)",
  accentSoft = "rgba(161, 161, 170, 0.16)",
  artworkUrl = null,
  playerStyle = "square-cover"
}: {
  isPlaying: boolean;
  compact?: boolean;
  accentColor?: string;
  accentSoft?: string;
  artworkUrl?: string | null;
  playerStyle?: PlayerStyle;
}) {
  const shellSize = compact ? "h-10 w-10" : "h-12 w-12";
  const centerSize = compact ? "h-3.5 w-3.5" : "h-4 w-4";

  if (playerStyle === "square-cover") {
    return (
      <SquareAlbumCover
        artworkUrl={artworkUrl}
        className={`${shellSize} shrink-0 rounded-md shadow-sm border border-surface-border`}
      />
    );
  }

  return (
    <div className={`relative flex ${shellSize} shrink-0 items-center justify-center`}>
      <div
        className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-full border border-white/5 bg-gradient-to-tr from-[#020202] via-[#111111] to-[#1a1a1a] shadow-2xl transition-transform duration-700 will-change-transform animate-spin-slow"
        style={{ animationPlayState: isPlaying ? "running" : "paused" }}
      >
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_70%_30%,rgba(255,255,255,0.1),transparent_40%)]" />
        <div
          className="absolute inset-0 rounded-full"
          style={{
            background: `conic-gradient(from 0deg at 50% 50%, ${withAlpha(accentColor, 0.1)} 0deg, transparent 90deg, ${withAlpha(accentColor, 0.1)} 180deg, transparent 270deg, ${withAlpha(accentColor, 0.1)} 360deg)`
          }}
        />
        {Array.from({ length: 4 }).map((_, index) => (
          <div
            key={index}
            className="absolute rounded-full border border-white/[0.03]"
            style={{ width: `${100 - index * 18}%`, height: `${100 - index * 18}%` }}
          />
        ))}
        {artworkUrl ? (
          <div
            aria-hidden="true"
            className="absolute z-10 aspect-square w-[55%] overflow-hidden rounded-full border border-white/10 shadow-[0_0_12px_rgba(0,0,0,0.4)]"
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
          className={`absolute z-20 flex ${centerSize} items-center justify-center rounded-full border shadow-inner`}
          style={{ borderColor: accentSoft, backgroundColor: accentSoft, color: accentColor }}
        >
          <div className="h-1.5 w-1.5 rounded-full border border-white/5 bg-black shadow-inner" />
        </div>
      </div>
    </div>
  );
}

export function VinylTonearm({
  isPlaying,
  accentColor
}: {
  isPlaying: boolean;
  accentColor?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute z-30 flex flex-col items-center transition-transform duration-500 ease-out ${
        isPlaying ? "rotate-[20deg]" : "-rotate-[15deg]"
      }`}
      style={{
        right: "-8%",
        top: "3%",
        width: "12%",
        height: "64%",
        transformOrigin: "12% 8%"
      }}
    >
      <div className="absolute top-0 z-10 flex aspect-square w-[18%] items-center justify-center rounded-full border-2 border-[#111] bg-gradient-to-br from-neutral-300 to-neutral-600 shadow-xl">
        <div className="aspect-square w-[42%] rounded-full bg-[#111] shadow-inner" />
      </div>
      <div className="h-[78%] w-[28%] bg-gradient-to-r from-neutral-400 via-neutral-200 to-neutral-500 pt-[12%] shadow-lg" />
      <div
        className="relative ml-[-35%] h-[24%] w-[105%] skew-x-[15deg] border-accent border-b-2 bg-[#222] shadow-2xl"
        style={accentColor ? { borderBottomColor: accentColor } : undefined}
      >
        <div className="absolute right-0 top-2 h-2 w-2 rounded-full bg-red-500/80" />
      </div>
    </div>
  );
}
