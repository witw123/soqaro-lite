import { useEffect, useState } from "react";
import { ChevronRight, Copy, Heart, Layers, ListPlus, Play, Plus, Trash2 } from "lucide-react";
import { formatDurationMs } from "@/lib/format";
import { getArtworkSourceUrl } from "@/components/player/artwork-colors";
import type { MusicProvider } from "@/lib/types";

export interface TrackTableRow {
  id: string;
  provider: MusicProvider;
  providerTrackId: string;
  title: string;
  artist: string;
  album: string | null;
  durationMs: number;
  artworkUrl: string | null;
  bvid?: string | null;
  pageCount?: number | null;
}

export function TrackTable({
  rows,
  activeTrackId,
  emptyText,
  showDesktopActions = true,
  isSyncMode = false,
  isFavorite,
  onPlay,
  onEnqueue,
  onToggleFavorite,
  onAddToPlaylist,
  onRemove,
  onOpenBilibiliParts
}: {
  rows: TrackTableRow[];
  activeTrackId?: string | null;
  emptyText: string;
  showDesktopActions?: boolean;
  isSyncMode?: boolean;
  isFavorite?: (id: string) => boolean;
  onPlay: (row: TrackTableRow) => void;
  onEnqueue?: (row: TrackTableRow) => void;
  onToggleFavorite?: (row: TrackTableRow) => void;
  onAddToPlaylist?: (row: TrackTableRow) => void;
  onRemove?: (row: TrackTableRow) => void;
  onOpenBilibiliParts?: (row: TrackTableRow) => void;
}) {
  const [contextMenu, setContextMenu] = useState<{
    row: TrackTableRow;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [contextMenu]);

  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border border-surface-border bg-surface/30 py-14 text-center text-xs text-foreground-muted">
        {emptyText}
      </div>
    );
  }

  return (
    <>
      <div className="min-w-0 overflow-hidden rounded-2xl border border-surface-border bg-surface/40">
        {/* Desktop 6-Column Header (1:1 with original SongsResults) */}
        <div className="hidden grid-cols-[40px_minmax(0,1.45fr)_minmax(110px,0.75fr)_minmax(120px,0.9fr)_68px_132px] gap-3 border-b border-surface-border px-4 py-2 text-xs font-medium text-foreground-muted md:grid">
          <span className="text-center">#</span>
          <span>单曲</span>
          <span>歌手</span>
          <span>专辑</span>
          <span className="text-right">时长</span>
          <span className="text-right">操作</span>
        </div>

        <div className="divide-y divide-surface-border/50">
          {rows.map((row, index) => {
            const isCurrent = activeTrackId === row.id;
            const liked = isFavorite?.(row.id) ?? false;
            const hasMultiParts =
              Boolean(onOpenBilibiliParts) &&
              row.provider === "bilibili" &&
              Boolean(row.bvid) &&
              (row.pageCount ?? 1) > 1;

            return (
              <article
                key={`${row.id}-${index}`}
                className="group relative transition-colors duration-250 ease-out hover:bg-surface-hover/60"
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenu({
                    row,
                    x: Math.min(e.clientX, window.innerWidth - 190),
                    y: Math.min(e.clientY, window.innerHeight - 220)
                  });
                }}
              >
                {/* Mobile Row */}
                <div
                  className="flex items-center justify-between gap-2.5 px-3 py-2 md:hidden cursor-pointer"
                  onClick={() => (hasMultiParts ? onOpenBilibiliParts?.(row) : onPlay(row))}
                >
                  <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-surface-border bg-surface">
                    {row.artworkUrl ? (
                      <img
                        src={getArtworkSourceUrl(row.artworkUrl)}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-xs text-foreground-muted">
                        ♪
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="truncate text-sm font-medium leading-tight"
                        style={{ color: isCurrent ? "var(--accent)" : "var(--foreground)" }}
                      >
                        {row.title}
                      </span>
                      {hasMultiParts ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenBilibiliParts?.(row);
                          }}
                          className="shrink-0 inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-xs font-medium cursor-pointer"
                          style={{
                            border: "0.5px solid var(--pink-6)",
                            backgroundColor: "var(--pink-3)",
                            color: "var(--pink-11)"
                          }}
                        >
                          <Layers size={11} aria-hidden="true" />
                          <span>合集</span>
                          <ChevronRight size={11} aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-foreground-muted truncate">
                      <span className="truncate">{row.artist}</span>
                      {row.album ? (
                        <span className="truncate opacity-75">/ {row.album}</span>
                      ) : null}
                    </div>
                  </div>
                  <div
                    className="flex shrink-0 items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {hasMultiParts ? (
                      <button
                        type="button"
                        aria-label={`打开合集 ${row.title}`}
                        onClick={() => onOpenBilibiliParts?.(row)}
                        className="inline-flex h-8 items-center gap-0.5 rounded-md border border-surface-border px-2 text-xs text-foreground-muted hover:text-foreground cursor-pointer"
                      >
                        <span>展开</span>
                        <ChevronRight size={13} aria-hidden="true" />
                      </button>
                    ) : (
                      <>
                        {onEnqueue ? (
                          <button
                            type="button"
                            aria-label={isSyncMode ? "加入房间队列" : "加入队列"}
                            onClick={() => onEnqueue(row)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-foreground-muted hover:text-foreground cursor-pointer"
                          >
                            <ListPlus size={15} />
                          </button>
                        ) : null}
                        {onRemove ? (
                          <button
                            type="button"
                            aria-label="移除"
                            onClick={() => onRemove(row)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-foreground-muted hover:text-foreground cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        ) : null}
                      </>
                    )}
                  </div>
                </div>

                {/* Desktop 6-Column Row */}
                <div className="hidden grid-cols-[40px_minmax(0,1.45fr)_minmax(110px,0.75fr)_minmax(120px,0.9fr)_68px_132px] items-center gap-3 px-4 py-2 md:grid">
                  {/* Column 1: Index / Hover Play (or open collection) */}
                  <div className="flex items-center justify-center">
                    <span
                      className={`text-xs tabular-nums group-hover:hidden ${
                        isCurrent ? "font-semibold text-accent" : "text-foreground-muted"
                      }`}
                    >
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <button
                      type="button"
                      aria-label={hasMultiParts ? `查看合集 ${row.title}` : `播放 ${row.title}`}
                      title={hasMultiParts ? "查看合集曲目" : "播放"}
                      onClick={() => (hasMultiParts ? onOpenBilibiliParts?.(row) : onPlay(row))}
                      className="hidden h-7 w-7 items-center justify-center rounded-md text-foreground hover:bg-surface-active group-hover:inline-flex cursor-pointer"
                    >
                      {hasMultiParts ? (
                        <Layers size={14} aria-hidden="true" />
                      ) : (
                        <Play size={14} fill="currentColor" aria-hidden="true" />
                      )}
                    </button>
                  </div>

                  {/* Column 2: Cover + Title + Multi-P badge */}
                  <button
                    type="button"
                    onClick={() => (hasMultiParts ? onOpenBilibiliParts?.(row) : onPlay(row))}
                    className="flex min-w-0 items-center gap-3 text-left cursor-pointer"
                  >
                    {row.artworkUrl ? (
                      <img
                        src={getArtworkSourceUrl(row.artworkUrl)}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="h-10 w-10 shrink-0 rounded-lg border border-surface-border object-cover"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-surface-border bg-surface text-xs text-foreground-muted">
                        ♪
                      </div>
                    )}
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <span
                        className="truncate text-sm font-medium"
                        style={{ color: isCurrent ? "var(--accent)" : "var(--foreground)" }}
                        title={row.title}
                      >
                        {row.title}
                      </span>
                      {hasMultiParts ? (
                        <span
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenBilibiliParts?.(row);
                          }}
                          className="shrink-0 inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-xs font-medium transition-opacity hover:opacity-85"
                          style={{
                            border: "0.5px solid var(--pink-6)",
                            backgroundColor: "var(--pink-3)",
                            color: "var(--pink-11)"
                          }}
                        >
                          <Layers size={11} aria-hidden="true" />
                          <span>合集</span>
                        </span>
                      ) : null}
                    </div>
                  </button>

                  {/* Column 3: Artist */}
                  <span className="truncate text-xs text-foreground-muted" title={row.artist}>
                    {row.artist}
                  </span>

                  {/* Column 4: Album */}
                  <span
                    className="truncate text-xs text-foreground-muted/80"
                    title={row.album ?? ""}
                  >
                    {row.album || "未知专辑"}
                  </span>

                  {/* Column 5: Duration */}
                  <span className="text-right text-xs tabular-nums text-foreground-muted">
                    {row.durationMs > 0 ? formatDurationMs(row.durationMs) : "--:--"}
                  </span>

                  {/* Column 6: Actions */}
                  <div className="flex items-center justify-end gap-0.5">
                    {hasMultiParts ? (
                      <button
                        type="button"
                        title="展开合集曲目"
                        aria-label={`展开合集 ${row.title}`}
                        onClick={() => onOpenBilibiliParts?.(row)}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-surface-border bg-background-secondary px-2 text-xs text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
                      >
                        <span>查看合集</span>
                        <ChevronRight size={12} aria-hidden="true" />
                      </button>
                    ) : (
                      <>
                        {onEnqueue ? (
                          <button
                            type="button"
                            title={isSyncMode ? "加入房间队列" : "加入播放队列"}
                            aria-label={isSyncMode ? "加入房间队列" : "加入播放队列"}
                            onClick={() => onEnqueue(row)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-foreground-muted hover:bg-surface-active hover:text-foreground cursor-pointer"
                          >
                            <ListPlus size={14} />
                          </button>
                        ) : null}
                        {showDesktopActions && onToggleFavorite ? (
                          <button
                            type="button"
                            title={liked ? "取消喜欢" : "喜欢"}
                            aria-label={liked ? "取消喜欢" : "喜欢"}
                            onClick={() => onToggleFavorite(row)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-surface-active cursor-pointer"
                            style={{ color: liked ? "var(--red-9)" : "var(--foreground-muted)" }}
                          >
                            <Heart size={14} fill={liked ? "currentColor" : "none"} />
                          </button>
                        ) : null}
                        {showDesktopActions && onAddToPlaylist ? (
                          <button
                            type="button"
                            title="收藏到歌单"
                            aria-label="收藏到歌单"
                            onClick={() => onAddToPlaylist(row)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-foreground-muted hover:bg-surface-active hover:text-foreground cursor-pointer"
                          >
                            <Plus size={14} />
                          </button>
                        ) : null}
                        {onRemove ? (
                          <button
                            type="button"
                            title="移除"
                            aria-label="移除"
                            onClick={() => onRemove(row)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-foreground-muted hover:bg-surface-active hover:text-foreground cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        ) : null}
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {/* Right-Click Context Menu */}
      {contextMenu ? (
        <div
          role="menu"
          className="fixed z-[110] w-44 rounded-xl border border-surface-border bg-background-secondary p-1 shadow-xl"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {onOpenBilibiliParts &&
          contextMenu.row.provider === "bilibili" &&
          contextMenu.row.bvid ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onOpenBilibiliParts(contextMenu.row);
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-foreground hover:bg-surface-hover cursor-pointer"
            >
              <Layers size={13} />
              <span>查看合集 / 分P</span>
            </button>
          ) : null}
          {!(
            onOpenBilibiliParts &&
            contextMenu.row.provider === "bilibili" &&
            contextMenu.row.bvid &&
            (contextMenu.row.pageCount ?? 1) > 1
          ) ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onPlay(contextMenu.row);
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-foreground hover:bg-surface-hover cursor-pointer"
            >
              <Play size={13} />
              <span>立即播放</span>
            </button>
          ) : null}
          {onEnqueue ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onEnqueue(contextMenu.row);
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-foreground hover:bg-surface-hover cursor-pointer"
            >
              <ListPlus size={13} />
              <span>{isSyncMode ? "加入房间队列" : "加入播放队列"}</span>
            </button>
          ) : null}
          {showDesktopActions && onToggleFavorite ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onToggleFavorite(contextMenu.row);
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-foreground hover:bg-surface-hover cursor-pointer"
            >
              <Heart size={13} />
              <span>{isFavorite?.(contextMenu.row.id) ? "取消喜欢" : "喜欢单曲"}</span>
            </button>
          ) : null}
          {showDesktopActions && onAddToPlaylist ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onAddToPlaylist(contextMenu.row);
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-foreground hover:bg-surface-hover cursor-pointer"
            >
              <Plus size={13} />
              <span>收藏到本地歌单</span>
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              void navigator.clipboard
                ?.writeText(`${contextMenu.row.title} - ${contextMenu.row.artist}`)
                .catch(() => {});
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-foreground hover:bg-surface-hover cursor-pointer"
          >
            <Copy size={13} />
            <span>复制歌曲信息</span>
          </button>
        </div>
      ) : null}
    </>
  );
}
