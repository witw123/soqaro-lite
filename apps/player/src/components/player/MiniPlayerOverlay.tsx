import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { formatDurationMs } from "@/lib/format";
import { getArtworkSourceUrl, type ArtworkPalette } from "./artwork-colors";
import { Slider } from "./Slider";

type DocumentPictureInPictureApi = {
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
};

type WindowWithDocumentPictureInPicture = Window & {
  documentPictureInPicture?: DocumentPictureInPictureApi;
};

export function requestMiniPlayerWindow(): Promise<Window | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  const api = (window as WindowWithDocumentPictureInPicture).documentPictureInPicture;
  return api ? api.requestWindow({ width: 520, height: 620 }) : Promise.resolve(null);
}

const floatingInset = 12;

export function MiniPlayerOverlay({
  isOpen,
  isPlaying,
  canControl,
  title,
  artist,
  positionMs,
  durationMs,
  artworkUrl,
  palette,
  onSeekDraft,
  onCommitSeek,
  onPrev,
  onNext,
  onTogglePlay,
  onOpenImmersive,
  onClose,
  pipWindow = null
}: {
  isOpen: boolean;
  isPlaying: boolean;
  canControl: boolean;
  title: string;
  artist: string;
  positionMs: number;
  durationMs: number;
  artworkUrl: string | null;
  palette: ArtworkPalette;
  onSeekDraft: (value: number | null) => void;
  onCommitSeek: () => void;
  onPrev: () => void;
  onNext: () => void;
  onTogglePlay: () => void;
  onOpenImmersive: () => void;
  onClose: () => void;
  pipWindow?: Window | null;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const dragRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (!pipWindow) return;
    const pipDocument = pipWindow.document;
    if (!pipDocument.head.querySelector("[data-mini-player-pip-styles]")) {
      document.querySelectorAll('link[rel="stylesheet"], style').forEach((sheet) => {
        pipDocument.head.appendChild(sheet.cloneNode(true));
      });
      const baseStyle = pipDocument.createElement("style");
      baseStyle.dataset.miniPlayerPipStyles = "true";
      baseStyle.textContent = "html, body { width: 100%; height: 100%; margin: 0; overflow: hidden; }";
      pipDocument.head.appendChild(baseStyle);
    }
    const syncTheme = () => {
      const root = document.documentElement;
      const pipRoot = pipDocument.documentElement;
      pipRoot.dataset.theme = root.dataset.theme ?? "dark";
      pipRoot.dataset.themeMode = root.dataset.themeMode ?? "dark";
      pipRoot.dataset.uiTheme = root.dataset.uiTheme ?? "default";
      const hostMeta = document.querySelector('meta[name="color-scheme"]');
      let pipMeta = pipDocument.querySelector('meta[name="color-scheme"]');
      if (!pipMeta) {
        pipMeta = pipDocument.createElement("meta");
        pipMeta.setAttribute("name", "color-scheme");
        pipDocument.head.appendChild(pipMeta);
      }
      pipMeta.setAttribute("content", hostMeta?.getAttribute("content") ?? "light dark");
    };
    syncTheme();
    const obs = new MutationObserver(syncTheme);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-theme-mode", "data-ui-theme"]
    });
    const onPageHide = () => onClose();
    pipWindow.addEventListener("pagehide", onPageHide);
    return () => {
      obs.disconnect();
      pipWindow.removeEventListener("pagehide", onPageHide);
    };
  }, [onClose, pipWindow]);

  useEffect(() => {
    if (!isOpen) {
      dragRef.current = null;
      setPosition(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const clampPos = (next: { left: number; top: number }, panel: HTMLElement) => {
    const owner = panel.ownerDocument.defaultView ?? window;
    return {
      left: Math.min(Math.max(floatingInset, next.left), Math.max(floatingInset, owner.innerWidth - panel.offsetWidth - floatingInset)),
      top: Math.min(Math.max(floatingInset, next.top), Math.max(floatingInset, owner.innerHeight - panel.offsetHeight - floatingInset))
    };
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    const panel = panelRef.current;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const panel = panelRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !panel) return;
    setPosition(clampPos({ left: event.clientX - drag.offsetX, top: event.clientY - drag.offsetY }, panel));
  };

  const stopDragging = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const artworkSource = artworkUrl ? getArtworkSourceUrl(artworkUrl) : null;

  const player = (
    <section
      ref={panelRef}
      aria-label="迷你播放器"
      data-testid="mini-player-overlay"
      role="dialog"
      className={`fixed z-[75] text-foreground ${
        pipWindow
          ? "inset-0 h-full w-full overflow-hidden rounded-none border-0"
          : `w-[min(440px,calc(100dvw-1.5rem))] overflow-hidden rounded-xl border shadow-2xl ${
              position ? "" : "left-1/2 top-12 -translate-x-1/2"
            }`
      }`}
      style={{
        ...(position ? { left: position.left, top: position.top } : {}),
        backgroundColor: palette.surface,
        borderColor: palette.border
      }}
    >
      {!pipWindow ? (
        <div
          data-player-header="true"
          className="flex h-12 cursor-grab touch-none items-center gap-2 border-b px-4 active:cursor-grabbing"
          style={{ borderColor: palette.border }}
          onPointerCancel={stopDragging}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={stopDragging}
        >
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">迷你播放器</span>
          <button
            aria-label="打开沉浸式播放"
            className="light-overlay-control immersive-icon-btn inline-flex h-8 w-8 items-center justify-center rounded-lg text-foreground-muted hover:text-foreground cursor-pointer"
            onClick={onOpenImmersive}
            type="button"
          >
            <svg aria-hidden="true" fill="none" height="16" viewBox="0 0 24 24" width="16" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8">
              <path d="M9 4H4v5" />
              <path d="m4 4 6 6" />
              <path d="M15 20h5v-5" />
              <path d="m20 20-6-6" />
            </svg>
          </button>
          <button
            aria-label="关闭迷你播放器"
            className="light-overlay-control immersive-icon-btn inline-flex h-8 w-8 items-center justify-center rounded-lg text-foreground-muted hover:text-foreground cursor-pointer"
            onClick={onClose}
            type="button"
          >
            <svg aria-hidden="true" fill="none" height="16" viewBox="0 0 24 24" width="16" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8">
              <path d="m6 6 12 12" />
              <path d="m18 6-12 12" />
            </svg>
          </button>
        </div>
      ) : null}

      <div className={pipWindow ? "flex h-full min-h-0 flex-col p-2.5" : "p-2.5"}>
        <div
          data-testid="mini-player-cover"
          className={`group relative overflow-hidden rounded-xl border border-surface-border ${
            pipWindow ? "min-h-0 flex-1" : "aspect-[1.25] shrink-0"
          }`}
          style={{ backgroundColor: artworkSource ? palette.accent : palette.background }}
        >
          {artworkSource ? (
            <img
              loading="lazy"
              alt=""
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full object-cover"
              src={artworkSource}
            />
          ) : null}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-black/45 opacity-100 transition-opacity duration-200 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
            style={{
              background: `linear-gradient(180deg, rgba(0,0,0,0.18), ${palette.accentSoft} 48%, rgba(0,0,0,0.8) 100%)`
            }}
          />
          <div className="pointer-events-auto absolute inset-0 flex flex-col items-center justify-center gap-8 opacity-100 transition-opacity duration-200 sm:pointer-events-none sm:opacity-0 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 sm:group-focus-within:pointer-events-auto sm:group-focus-within:opacity-100">
            <div className="flex items-center justify-center gap-4 text-white">
              <MiniTransportButton ariaLabel="上一首" disabled={!canControl} onClick={onPrev}>
                <svg aria-hidden="true" fill="currentColor" height="16" viewBox="0 0 24 24" width="16">
                  <path d="M6 6h2v12H6zm3.5 6 8.5 6V6z" />
                </svg>
              </MiniTransportButton>
              <MiniTransportButton ariaLabel={isPlaying ? "暂停" : "播放"} disabled={!canControl} onClick={onTogglePlay} prominent>
                {isPlaying ? (
                  <svg aria-hidden="true" fill="currentColor" height="20" viewBox="0 0 24 24" width="20">
                    <path d="M6 19h4V5H6zm8-14v14h4V5z" />
                  </svg>
                ) : (
                  <svg aria-hidden="true" fill="currentColor" height="20" viewBox="0 0 24 24" width="20" className="translate-x-[0.5px]">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                )}
              </MiniTransportButton>
              <MiniTransportButton ariaLabel="下一首" disabled={!canControl} onClick={onNext}>
                <svg aria-hidden="true" fill="currentColor" height="16" viewBox="0 0 24 24" width="16">
                  <path d="m6 18 8.5-6L6 6zm10-12v12h2V6z" />
                </svg>
              </MiniTransportButton>
            </div>

            <div className="flex w-full items-center gap-2 px-4">
              <span className="w-10 shrink-0 text-right text-xs tabular-nums text-white/80">
                {formatDurationMs(positionMs)}
              </span>
              <Slider
                aria-label="迷你播放器进度"
                value={positionMs}
                max={durationMs || 1}
                accentColor={palette.accent}
                trackClassName="h-1 bg-white/30"
                disabled={!durationMs || !canControl}
                onChange={(event) => onSeekDraft(Number(event.target.value))}
                onPointerUp={onCommitSeek}
                onKeyUp={onCommitSeek}
              />
              <span className="w-10 shrink-0 text-xs tabular-nums text-white/80">
                {formatDurationMs(durationMs)}
              </span>
            </div>
          </div>
        </div>

        <div className="px-2 pb-1 pt-2.5">
          <h2 className="truncate text-base font-semibold text-foreground">{title}</h2>
          <p className="mt-0.5 truncate text-xs text-foreground-muted">{artist}</p>
        </div>
      </div>
    </section>
  );

  return pipWindow ? createPortal(player, pipWindow.document.body) : player;
}

function MiniTransportButton({
  ariaLabel,
  children,
  disabled,
  onClick,
  prominent = false
}: {
  ariaLabel: string;
  children: ReactNode;
  disabled: boolean;
  onClick: () => void;
  prominent?: boolean;
}) {
  return (
    <button
      aria-label={ariaLabel}
      className={
        prominent
          ? "inline-flex h-10 w-10 items-center justify-center rounded-full bg-white text-black shadow-lg transition-transform hover:scale-105 active:scale-95 disabled:opacity-40 cursor-pointer"
          : "inline-flex h-9 w-9 items-center justify-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white disabled:opacity-35 cursor-pointer"
      }
      disabled={disabled}
      onClick={onClick}
      title={ariaLabel}
      type="button"
    >
      {children}
    </button>
  );
}
