import { useRef, useState, type CSSProperties } from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Heart, Repeat, Repeat1, Shuffle, Volume2, VolumeX } from "lucide-react";
import { formatDurationMs } from "@/lib/format";
import { useSettingsStore } from "@/stores/settings-store";
import type { AudioQuality, PlayMode } from "@/lib/types";
import { withAlpha } from "./artwork-colors";

const playbackModeLabels: Record<PlayMode, string> = {
  sequence: "列表循环",
  shuffle: "随机播放",
  single: "单曲循环"
};

export function PlaybackModeIcon({ mode }: { mode: PlayMode }) {
  if (mode === "shuffle") return <Shuffle size={16} strokeWidth={1.8} aria-hidden="true" />;
  if (mode === "single") return <Repeat1 size={16} strokeWidth={1.8} aria-hidden="true" />;
  return <Repeat size={16} strokeWidth={1.8} aria-hidden="true" />;
}

export function PlaybackModeButton({
  mode,
  onCycle,
  disabled = false,
  accentColor = "var(--accent)",
  accentSoft = "var(--accent-subtle)"
}: {
  mode: PlayMode;
  onCycle: () => void;
  disabled?: boolean;
  accentColor?: string;
  accentSoft?: string;
}) {
  const label = playbackModeLabels[mode];
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={`当前为${label}，点击切换`}
      title={`当前：${label}，点击切换`}
      onClick={onCycle}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-foreground-muted transition-colors hover:text-[var(--hover-color)] hover:bg-[var(--hover-bg)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
      style={
        {
          color: accentColor,
          "--hover-color": accentColor,
          "--hover-bg": accentSoft
        } as CSSProperties
      }
    >
      <PlaybackModeIcon mode={mode} />
    </button>
  );
}

export function FavoriteHeartButton({
  isFavorite,
  onToggle,
  accentColor = "var(--accent)",
  accentSoft = "var(--accent-subtle)",
  size = "default",
  className = ""
}: {
  isFavorite: boolean;
  onToggle: () => void;
  accentColor?: string;
  accentSoft?: string;
  size?: "default" | "large";
  className?: string;
}) {
  const iconSize = size === "large" ? 19 : 16;
  const dim = size === "large" ? "h-9 w-9" : "h-8 w-8";
  return (
    <button
      type="button"
      aria-label={isFavorite ? "取消喜欢" : "喜欢"}
      title={isFavorite ? "取消喜欢" : "喜欢"}
      onClick={onToggle}
      className={`inline-flex ${dim} shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--hover-bg)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${className}`}
      style={
        {
          color: isFavorite ? "var(--red-9, #e5484d)" : "var(--foreground-muted)",
          "--hover-bg": accentSoft,
          "--hover-color": accentColor
        } as CSSProperties
      }
    >
      <Heart size={iconSize} fill={isFavorite ? "currentColor" : "none"} strokeWidth={1.8} />
    </button>
  );
}

export function LyricsToggleButton({
  isOpen,
  onToggle,
  disabled = false,
  accentColor = "var(--accent)",
  accentSoft = "var(--accent-subtle)"
}: {
  isOpen: boolean;
  onToggle: () => void;
  disabled?: boolean;
  accentColor?: string;
  accentSoft?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={isOpen}
      aria-label={isOpen ? "关闭桌面歌词" : "打开桌面歌词"}
      title={isOpen ? "关闭桌面歌词" : "打开桌面歌词"}
      onClick={onToggle}
      disabled={disabled}
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold leading-none transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer ${
        isOpen
          ? "border shadow-sm active:scale-95"
          : "text-foreground-muted hover:text-[var(--hover-color)] hover:bg-[var(--hover-bg)] active:scale-95"
      }`}
      style={
        {
          "--hover-color": accentColor,
          "--hover-bg": accentSoft,
          ...(isOpen
            ? {
                color: accentColor,
                backgroundColor: accentSoft,
                borderColor: withAlpha(accentColor, 0.35)
              }
            : {})
        } as CSSProperties
      }
    >
      <span className="text-[13px] font-bold font-sans leading-none">词</span>
    </button>
  );
}

export function VolumeControl({
  volume,
  muted,
  onChange,
  accentColor = "var(--accent)",
  accentSoft = "var(--accent-subtle)"
}: {
  volume: number;
  muted: boolean;
  onChange: (value: number) => void;
  accentColor?: string;
  accentSoft?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const effectiveVolume = muted ? 0 : volume;
  const percentage = Math.round(Math.max(0, Math.min(1, effectiveVolume)) * 100);

  return (
    <PopoverPrimitive.Root open={isOpen} onOpenChange={setIsOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          aria-expanded={isOpen}
          aria-label={`音量 ${percentage}%，点击${isOpen ? "收起" : "调整"}`}
          title={`音量 ${percentage}%`}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-foreground-muted transition-colors hover:text-[var(--hover-color)] hover:bg-[var(--hover-bg)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
          style={
            {
              "--hover-color": accentColor,
              "--hover-bg": accentSoft,
              ...(isOpen ? { color: accentColor, backgroundColor: accentSoft } : {})
            } as CSSProperties
          }
        >
          {effectiveVolume <= 0.01 ? (
            <VolumeX size={17} strokeWidth={1.8} />
          ) : (
            <Volume2 size={17} strokeWidth={1.8} />
          )}
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side="top"
          align="center"
          sideOffset={8}
          className="light-popover-surface z-[95] flex h-[9.25rem] w-14 flex-col items-center rounded-2xl border border-surface-border bg-background-secondary p-2.5 shadow-lg backdrop-blur-xl outline-none"
        >
          <div className="relative h-24 w-5 shrink-0">
            <div className="absolute left-1/2 top-0 h-full w-1.5 -translate-x-1/2 overflow-hidden rounded-full bg-surface-active">
              <div
                className="absolute inset-x-0 bottom-0 rounded-full transition-[height,background-color] duration-150"
                style={{
                  height: `${percentage}%`,
                  backgroundColor: accentColor
                }}
              />
            </div>
            <div
              aria-hidden="true"
              className="absolute left-1/2 h-4 w-4 -translate-x-1/2 translate-y-1/2 rounded-full border border-surface-border bg-foreground shadow-sm transition-[bottom] duration-150"
              style={{ bottom: `${percentage}%` }}
            />
            <input
              aria-label="音量"
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={effectiveVolume}
              onChange={(event) => onChange(Number(event.target.value))}
              className="absolute left-1/2 top-1/2 h-8 w-24 -translate-x-1/2 -translate-y-1/2 -rotate-90 cursor-pointer opacity-0 focus-visible:opacity-100 focus-visible:outline-none"
            />
          </div>
          <span className="mt-2 text-xs tabular-nums text-foreground-muted">{percentage}%</span>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

const AUDIO_QUALITY_OPTIONS: Array<{
  value: AudioQuality;
  label: string;
  badge: string;
  bitrate: string;
}> = [
  { value: "hires", label: "Hi-Res", badge: "Hi-Res", bitrate: "高解析" },
  { value: "lossless", label: "无损", badge: "无损", bitrate: "FLAC" },
  { value: "exhigh", label: "极高", badge: "极高", bitrate: "320k" },
  { value: "high", label: "较高", badge: "较高", bitrate: "192k" },
  { value: "standard", label: "标准", badge: "标准", bitrate: "128k" }
];

export function QualityBadge({
  canAdjust = true,
  fallbackLabel = null,
  variant = "default",
  popoverPlacement = "right",
  className = "",
  accentColor = "var(--accent)",
  accentSoft = "var(--accent-subtle)"
}: {
  canAdjust?: boolean;
  fallbackLabel?: string | null;
  variant?: "default" | "capsule";
  popoverPlacement?: "right" | "center";
  className?: string;
  accentColor?: string;
  accentSoft?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const preferredQuality = useSettingsStore((s) => s.quality);
  const setQuality = useSettingsStore((s) => s.setQuality);

  const currentOption =
    AUDIO_QUALITY_OPTIONS.find((opt) => opt.value === preferredQuality) ??
    AUDIO_QUALITY_OPTIONS[2];

  const isCapsule = variant === "capsule";
  const displayLabel = canAdjust ? currentOption.badge : fallbackLabel ?? "原声";

  return (
    <PopoverPrimitive.Root
      open={canAdjust && isOpen}
      onOpenChange={(next) => setIsOpen(canAdjust ? next : false)}
    >
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          disabled={!canAdjust}
          aria-disabled={!canAdjust}
          aria-label={
            canAdjust
              ? `音频音质设置：当前${currentOption.label}`
              : `当前歌曲音质：${displayLabel}`
          }
          title={
            canAdjust
              ? "点击切换网易云 / QQ 音乐首选音质"
              : "仅网易云音乐与 QQ 音乐支持调整音质"
          }
          className={
            isCapsule
              ? `immersive-capsule-badge inline-flex h-6 items-center justify-center gap-1 rounded-full border-[0.5px] px-2.5 text-xs font-medium leading-none transition-colors duration-250 ease-out select-none ${
                  canAdjust ? "active:scale-95 cursor-pointer" : "opacity-50 cursor-not-allowed"
                } ${className}`
              : `inline-flex h-8 items-center justify-center gap-1 rounded-lg px-2 text-xs font-medium leading-none text-foreground-muted select-none transition-colors ${
                  canAdjust
                    ? "cursor-pointer hover:text-[var(--hover-color)] hover:bg-[var(--hover-bg)] active:scale-95"
                    : "opacity-45 cursor-not-allowed"
                } ${className}`
          }
          style={
            isCapsule || !canAdjust
              ? undefined
              : ({
                  "--hover-color": accentColor,
                  "--hover-bg": accentSoft,
                  ...(isOpen ? { color: accentColor, backgroundColor: accentSoft } : {})
                } as CSSProperties)
          }
        >
          <span className="leading-none">{displayLabel}</span>
          {canAdjust ? (
            <svg
              width={10}
              height={10}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={`opacity-60 transition-transform duration-150 ${isOpen ? "rotate-180" : ""}`}
              aria-hidden="true"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          ) : null}
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side="top"
          align={popoverPlacement === "center" ? "center" : "end"}
          sideOffset={8}
          className="light-popover-surface z-[95] w-52 rounded-xl border border-surface-border bg-background-secondary p-1.5 shadow-lg outline-none"
        >
          <div className="flex items-center justify-between px-2 py-1 text-xs text-foreground-muted">
            <span className="font-medium">音质偏好</span>
            <span className="opacity-75">网易云 / QQ</span>
          </div>
          <div className="space-y-0.5">
            {AUDIO_QUALITY_OPTIONS.map((opt) => {
              const isSelected = opt.value === preferredQuality;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setQuality(opt.value);
                    setIsOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs transition-colors cursor-pointer ${
                    isSelected
                      ? "font-semibold"
                      : "text-foreground hover:bg-surface-hover"
                  }`}
                  style={
                    isSelected
                      ? { backgroundColor: accentSoft, color: accentColor }
                      : undefined
                  }
                >
                  <div className="flex items-center gap-1.5">
                    <span>{opt.label}</span>
                    <span className="text-xs text-foreground-muted/75">({opt.bitrate})</span>
                  </div>
                  {isSelected ? (
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  ) : null}
                </button>
              );
            })}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

export function TopEdgeScrubber({
  progressMs,
  durationMs,
  canSeek,
  onSeekDraft,
  onCommitSeek,
  accentColor = "var(--accent)"
}: {
  progressMs: number;
  durationMs: number;
  canSeek: boolean;
  onSeekDraft: (value: number | null) => void;
  onCommitSeek: () => void;
  accentColor?: string;
}) {
  const [isHovering, setIsHovering] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [hoverData, setHoverData] = useState<{ ratio: number; timeMs: number } | null>(null);
  const scrubberRef = useRef<HTMLDivElement>(null);

  const effectiveDuration = durationMs > 0 ? durationMs : 1;
  const currentRatio = Math.max(0, Math.min(1, progressMs / effectiveDuration));
  const displayRatio = isDragging && hoverData ? hoverData.ratio : currentRatio;

  const calculateRatio = (clientX: number) => {
    if (!scrubberRef.current) return 0;
    const rect = scrubberRef.current.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!canSeek || durationMs <= 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDragging(true);
    const ratio = calculateRatio(event.clientX);
    const timeMs = Math.round(ratio * durationMs);
    setHoverData({ ratio, timeMs });
    onSeekDraft(timeMs);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (durationMs <= 0) return;
    const ratio = calculateRatio(event.clientX);
    const timeMs = Math.round(ratio * durationMs);
    setHoverData({ ratio, timeMs });
    if (isDragging) {
      onSeekDraft(timeMs);
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (isDragging) {
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch {
        // ignore
      }
      setIsDragging(false);
      onCommitSeek();
    }
  };

  const handlePointerCancel = (event: React.PointerEvent<HTMLDivElement>) => {
    if (isDragging) {
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch {
        // ignore
      }
      setIsDragging(false);
      onSeekDraft(null);
    }
  };

  return (
    <div
      ref={scrubberRef}
      role="slider"
      data-testid="player-seek-slider"
      aria-label="播放进度"
      aria-valuemin={0}
      aria-valuemax={durationMs}
      aria-valuenow={progressMs}
      aria-valuetext={`${formatDurationMs(progressMs)} / ${formatDurationMs(durationMs)}`}
      tabIndex={canSeek ? 0 : -1}
      className="group/scrubber absolute inset-x-0 -top-1.5 z-30 h-3.5 cursor-pointer select-none"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onPointerEnter={() => setIsHovering(true)}
      onPointerLeave={() => {
        if (!isDragging) {
          setIsHovering(false);
          setHoverData(null);
        }
      }}
    >
      <div className="player-scrubber-track absolute inset-x-0 top-1.5 h-[2px] transition-[height,top] duration-150 group-hover/scrubber:top-[4.5px] group-hover/scrubber:h-[3.5px]">
        <div
          className="relative h-full transition-[width] duration-75"
          style={{
            width: `${displayRatio * 100}%`,
            backgroundColor: accentColor
          }}
        >
          <div
            className={`absolute right-0 top-1/2 -translate-y-1/2 translate-x-1/2 rounded-full border-[0.5px] border-surface-border bg-foreground shadow-sm transition-all duration-150 ${
              isHovering || isDragging
                ? "h-3 w-3 opacity-100 scale-100"
                : "h-2 w-2 opacity-0 scale-75 pointer-events-none"
            }`}
          />
        </div>
      </div>

      {(isHovering || isDragging) && hoverData !== null && durationMs > 0 ? (
        <div
          className="pointer-events-none absolute -top-8 -translate-x-1/2 rounded-full border border-surface-border bg-background-secondary px-2.5 py-0.5 text-xs font-medium tabular-nums text-foreground shadow-sm animate-fade-in"
          style={{
            left: `${Math.max(0.04, Math.min(0.96, hoverData.ratio)) * 100}%`
          }}
        >
          {formatDurationMs(hoverData.timeMs)} / {formatDurationMs(durationMs)}
        </div>
      ) : null}
    </div>
  );
}

export function ImmersiveToggleButton({
  isOpen,
  onToggle,
  accentColor = "var(--accent)",
  accentSoft = "var(--accent-subtle)"
}: {
  isOpen: boolean;
  onToggle: () => void;
  accentColor?: string;
  accentSoft?: string;
}) {
  return (
    <button
      type="button"
      aria-label={isOpen ? "退出沉浸式播放" : "打开沉浸式播放"}
      title={isOpen ? "退出沉浸式播放" : "打开沉浸式播放"}
      onClick={onToggle}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-foreground-muted transition-colors hover:text-[var(--hover-color)] hover:bg-[var(--hover-bg)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
      style={
        {
          "--hover-color": accentColor,
          "--hover-bg": accentSoft,
          ...(isOpen ? { color: accentColor, backgroundColor: accentSoft } : {})
        } as CSSProperties
      }
    >
      {isOpen ? (
        <svg aria-hidden="true" fill="none" height="17" viewBox="0 0 24 24" width="17" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8">
          <path d="M9 15H4v5" />
          <path d="m4 20 6-6" />
          <path d="M15 9h5V4" />
          <path d="m20 4-6 6" />
        </svg>
      ) : (
        <svg aria-hidden="true" fill="none" height="17" viewBox="0 0 24 24" width="17" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8">
          <path d="M4 9V4h5" />
          <path d="m4 4 6 6" />
          <path d="M20 15v5h-5" />
          <path d="m20 20-6-6" />
        </svg>
      )}
    </button>
  );
}

export function MiniPlayerToggleButton({
  isOpen,
  onToggle,
  accentColor = "var(--accent)",
  accentSoft = "var(--accent-subtle)"
}: {
  isOpen: boolean;
  onToggle: () => void;
  accentColor?: string;
  accentSoft?: string;
}) {
  return (
    <button
      type="button"
      aria-label={isOpen ? "关闭迷你播放器" : "打开迷你播放器"}
      title={isOpen ? "关闭迷你播放器" : "打开迷你播放器"}
      onClick={onToggle}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-foreground-muted transition-colors hover:text-[var(--hover-color)] hover:bg-[var(--hover-bg)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
      style={
        {
          "--hover-color": accentColor,
          "--hover-bg": accentSoft,
          ...(isOpen ? { color: accentColor, backgroundColor: accentSoft } : {})
        } as CSSProperties
      }
    >
      <svg aria-hidden="true" fill="none" height="17" viewBox="0 0 24 24" width="17" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8">
        <rect x="3.5" y="4" width="17" height="16" rx="2" />
        <rect x="11" y="12" width="7" height="5" rx="0.8" />
      </svg>
    </button>
  );
}
