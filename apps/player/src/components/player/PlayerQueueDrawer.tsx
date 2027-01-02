import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ListMusic, Play, Trash2, X } from "lucide-react";
import { formatDurationMs } from "@/lib/format";
import { getArtworkSourceUrl } from "./artwork-colors";

export interface QueueEntry {
  key: string;
  trackId: string;
  title: string;
  artist: string;
  artworkUrl: string | null;
  durationMs: number;
  isActive: boolean;
}

export type PlayerQueuePlacement = "default" | "immersive-desktop" | "bottom-sheet";

export function PlayerQueueDrawer({
  items,
  accentColor = "var(--accent)",
  accentSoft = "var(--accent-subtle)",
  compactMobile = false,
  placement = compactMobile ? "bottom-sheet" : "default",
  onPlayItem,
  onRemoveItem,
  onClearQueue
}: {
  items: QueueEntry[];
  accentColor?: string;
  accentSoft?: string;
  compactMobile?: boolean;
  placement?: PlayerQueuePlacement;
  onPlayItem: (item: QueueEntry, index: number) => void;
  onRemoveItem: (item: QueueEntry) => void;
  onClearQueue: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen]);

  const isImmersiveDesktop = placement === "immersive-desktop";
  const isBottomSheet = placement === "bottom-sheet";

  const buttonClasses = isImmersiveDesktop
    ? `immersive-icon-btn relative inline-flex h-9 items-center justify-center gap-1 rounded-xl px-2 transition-colors duration-250 ease-out hover:text-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
        isOpen ? "immersive-footer-btn--active text-foreground" : "text-foreground-muted"
      }`
    : compactMobile
      ? `immersive-icon-btn relative inline-flex h-10 shrink-0 items-center justify-center gap-1 rounded-xl px-2.5 transition-colors duration-250 ease-out active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
          isOpen
            ? "immersive-footer-btn--active text-foreground"
            : "text-foreground-muted hover:text-foreground"
        }`
      : `relative inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-full px-2 text-foreground-muted transition-colors duration-250 ease-out hover:text-[var(--hover-color)] hover:bg-[var(--hover-bg)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
          isOpen ? "bg-[var(--hover-bg)] text-[var(--hover-color)]" : ""
        }`;

  const buttonStyle =
    isImmersiveDesktop || compactMobile
      ? undefined
      : ({
          "--hover-color": accentColor,
          "--hover-bg": accentSoft,
          ...(isOpen ? { backgroundColor: accentSoft } : {})
        } as CSSProperties);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        className={buttonClasses}
        style={buttonStyle}
        onClick={() => setIsOpen((c) => !c)}
        aria-expanded={isOpen}
        aria-label={items.length > 0 ? `歌曲队列（${items.length} 首）` : "歌曲队列"}
        title="歌曲队列"
      >
        <ListMusic size={compactMobile ? 18 : 17} aria-hidden="true" />
        {items.length > 0 ? (
          <span className="text-xs font-medium tabular-nums leading-none opacity-80">
            {items.length}
          </span>
        ) : null}
      </button>

      {isOpen ? (
        <>
          {isImmersiveDesktop ? (
            <div
              aria-hidden="true"
              className="fixed inset-0 z-[85] bg-black/35 md:backdrop-blur-[1px]"
              onClick={() => setIsOpen(false)}
            />
          ) : isBottomSheet ? (
            <div
              aria-hidden="true"
              className="fixed inset-0 z-[95] bg-black/60 md:backdrop-blur-sm"
              onClick={() => setIsOpen(false)}
            />
          ) : (
            <div
              aria-hidden="true"
              className="fixed inset-0 z-[95] bg-black/60 sm:hidden"
              onClick={() => setIsOpen(false)}
            />
          )}

          <aside
            aria-label="播放队列"
            data-testid="player-queue-drawer"
            className={
              isImmersiveDesktop
                ? "light-player-queue fixed bottom-10 right-6 lg:right-10 xl:right-14 z-[90] flex max-h-[min(calc(72*var(--app-dvh)),560px)] w-[min(460px,calc(100dvw-3rem))] flex-col overflow-hidden rounded-2xl border border-surface-border bg-background-secondary text-foreground shadow-2xl animate-slide-up origin-bottom-right"
                : isBottomSheet
                  ? "light-player-queue fixed inset-x-0 bottom-0 top-auto z-[100] mb-0 flex w-full max-h-[calc(75*var(--app-dvh))] flex-col overflow-hidden rounded-t-2xl border-t border-surface-border bg-background-secondary text-foreground shadow-2xl animate-slide-up pb-[calc(0.5rem+var(--safe-area-bottom))]"
                  : "light-player-queue fixed bottom-[4.5rem] right-4 z-[90] flex max-h-[calc(60*var(--app-dvh))] w-[min(460px,calc(100dvw-1.5rem))] flex-col overflow-hidden rounded-xl border border-surface-border bg-background-secondary text-foreground shadow-2xl animate-slide-up origin-bottom-right max-sm:inset-x-0 max-sm:bottom-0 max-sm:right-0 max-sm:w-full max-sm:max-h-[calc(75*var(--app-dvh))] max-sm:rounded-b-none max-sm:rounded-t-2xl max-sm:pb-[calc(0.5rem+var(--safe-area-bottom))]"
            }
          >
            {isBottomSheet ? (
              <div className="flex shrink-0 items-center justify-center pt-2 pb-1 sm:hidden">
                <div className="h-1 w-10 rounded-full bg-surface-border" />
              </div>
            ) : null}

            <div className="flex shrink-0 items-center justify-between border-b border-surface-border/70 px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-foreground">播放队列</span>
                <span className="text-xs tabular-nums text-foreground-muted">
                  ({items.length} 首)
                </span>
              </div>
              <div className="flex items-center gap-2">
                {items.length > 0 ? (
                  <button
                    type="button"
                    onClick={onClearQueue}
                    className="rounded-md px-2 py-0.5 text-xs text-foreground-muted hover:bg-surface-hover hover:text-foreground cursor-pointer transition-colors"
                  >
                    清空
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-foreground-muted transition-colors hover:bg-surface-hover hover:text-foreground cursor-pointer"
                  aria-label="关闭播放队列"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="app-scroll flex-1 overflow-y-auto divide-y divide-surface-border/50">
              {items.length === 0 ? (
                <div className="py-12 text-center text-xs text-foreground-muted">
                  队列为空，可在搜歌或歌单页点播曲目
                </div>
              ) : (
                items.map((item, idx) => (
                  <div
                    key={item.key}
                    className="group flex items-center justify-between gap-2.5 px-3.5 py-2 hover:bg-surface-hover transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onPlayItem(item, idx)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                    >
                      {item.artworkUrl ? (
                        <img
                          src={getArtworkSourceUrl(item.artworkUrl)}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="h-9 w-9 shrink-0 rounded-md object-cover border border-surface-border/60"
                        />
                      ) : (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-surface text-xs text-foreground-muted">
                          <Play size={12} />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div
                          className="truncate text-xs font-medium"
                          style={{ color: item.isActive ? accentColor : "var(--foreground)" }}
                        >
                          {item.title}
                        </div>
                        <div className="truncate text-xs text-foreground-muted">
                          {item.artist}
                        </div>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-2">
                      {item.durationMs > 0 ? (
                        <span className="text-xs tabular-nums text-foreground-muted">
                          {formatDurationMs(item.durationMs)}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        aria-label="移出队列"
                        onClick={() => onRemoveItem(item)}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-foreground-muted opacity-70 hover:bg-surface-active hover:text-foreground hover:opacity-100 cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        </>
      ) : null}
    </div>
  );
}
