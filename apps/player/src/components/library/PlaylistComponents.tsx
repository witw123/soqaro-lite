import { useMemo } from "react";
import { ArrowLeft, Check, FolderPlus, ListPlus, Play, RefreshCw, Trash2 } from "lucide-react";
import { formatDurationMs } from "@/lib/format";
import type { TrackItem } from "@/lib/types";
import { getArtworkSourceUrl } from "@/components/player/artwork-colors";
import { TrackTable, type TrackTableRow } from "./TrackTable";

export function PlaylistCollageArtwork({
  artworkUrls,
  title
}: {
  artworkUrls: ReadonlyArray<string | null | undefined>;
  title: string;
}) {
  const uniqueUrls = useMemo(() => {
    const out: string[] = [];
    for (const raw of artworkUrls) {
      if (!raw) continue;
      const safe = getArtworkSourceUrl(raw);
      if (safe && !out.includes(safe)) out.push(safe);
      if (out.length >= 4) break;
    }
    return out;
  }, [artworkUrls]);

  if (uniqueUrls.length >= 4) {
    return (
      <div className="grid h-full w-full grid-cols-2 grid-rows-2">
        {uniqueUrls.slice(0, 4).map((url, idx) => (
          <img
            key={`${url}-${idx}`}
            src={url}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        ))}
      </div>
    );
  }

  if (uniqueUrls.length > 0) {
    return (
      <img
        src={uniqueUrls[0]}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        className="h-full w-full object-cover"
      />
    );
  }

  return (
    <div className="flex h-full w-full items-center justify-center bg-surface text-2xl font-bold text-foreground-muted">
      {title.slice(0, 1).toUpperCase()}
    </div>
  );
}

export function SquarePlaylistCard({
  title,
  subtitle,
  artworkUrls,
  onOpen,
  onDelete
}: {
  title: string;
  subtitle: string;
  artworkUrls: ReadonlyArray<string | null | undefined>;
  onOpen: () => void;
  onDelete?: () => void;
}) {
  return (
    <article className="group relative min-w-0">
      <button
        type="button"
        aria-label={`打开歌单 ${title}`}
        onClick={onOpen}
        className="block w-full min-w-0 rounded-xl text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <div className="relative aspect-square overflow-hidden rounded-xl border border-surface-border bg-surface transition-transform duration-250 ease-out group-hover:-translate-y-0.5">
          <PlaylistCollageArtwork artworkUrls={artworkUrls} title={title} />
        </div>
        <div className="min-w-0 px-0.5 pt-2">
          <strong className="block truncate text-xs font-medium text-foreground sm:text-sm">
            {title}
          </strong>
          <p className="mt-0.5 truncate text-xs text-foreground-muted">{subtitle}</p>
        </div>
      </button>
      {onDelete ? (
        <button
          type="button"
          aria-label={`删除歌单 ${title}`}
          title="删除歌单"
          onClick={onDelete}
          className="absolute right-1.5 top-1.5 inline-flex h-7 w-7 items-center justify-center rounded-md border border-surface-border bg-background/80 text-foreground-muted opacity-100 backdrop-blur-md transition-opacity duration-250 ease-out sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
          style={{ color: "var(--red-11)" }}
        >
          <Trash2 size={13} aria-hidden="true" />
        </button>
      ) : null}
    </article>
  );
}

export function PlaylistDetailPanel({
  title,
  subtitle,
  backLabel = "返回全部歌单",
  artworkUrls,
  tracks,
  activeTrackId,
  isSyncMode,
  isFavorite,
  onBack,
  onPlayAll,
  onEnqueueAll,
  onDelete,
  onSaveLocal,
  savingLocal = false,
  savedLocal = false,
  onRefreshTracks,
  refreshingTracks = false,
  onPlayRow,
  onEnqueueRow,
  onToggleFavorite,
  onAddToPlaylist,
  onRemoveRow
}: {
  title: string;
  subtitle: string;
  backLabel?: string;
  artworkUrls: ReadonlyArray<string | null | undefined>;
  tracks: TrackItem[];
  activeTrackId?: string | null;
  isSyncMode: boolean;
  isFavorite: (id: string) => boolean;
  onBack: () => void;
  onPlayAll: () => void;
  onEnqueueAll: () => void;
  onDelete?: () => void;
  onSaveLocal?: () => void;
  savingLocal?: boolean;
  savedLocal?: boolean;
  onRefreshTracks?: () => void;
  refreshingTracks?: boolean;
  onPlayRow: (row: TrackTableRow) => void;
  onEnqueueRow: (row: TrackTableRow) => void;
  onToggleFavorite: (row: TrackTableRow) => void;
  onAddToPlaylist?: (row: TrackTableRow) => void;
  onRemoveRow?: (row: TrackTableRow) => void;
}) {
  const totalMs = useMemo(
    () => tracks.reduce((sum, t) => sum + (t.durationMs || 0), 0),
    [tracks]
  );

  const rows = useMemo<TrackTableRow[]>(
    () =>
      tracks.map((t) => ({
        id: t.id,
        provider: t.sourceType,
        providerTrackId: t.providerTrackId,
        title: t.title,
        artist: t.artist,
        album: t.album,
        durationMs: t.durationMs,
        artworkUrl: t.artworkUrl
      })),
    [tracks]
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 rounded-xl border border-surface-border bg-background-secondary/60 p-4 sm:flex-row sm:items-end">
        <div className="h-28 w-28 shrink-0 overflow-hidden rounded-lg border border-surface-border bg-surface sm:h-36 sm:w-36">
          <PlaylistCollageArtwork artworkUrls={artworkUrls} title={title} />
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex w-fit items-center gap-1 rounded-md border border-surface-border px-2 py-1 text-xs text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
          >
            <ArrowLeft size={13} aria-hidden="true" />
            <span>{backLabel}</span>
          </button>

          <h2 className="truncate text-lg font-semibold tracking-tight text-foreground">{title}</h2>
          <p className="text-xs text-foreground-muted">
            {subtitle}
            {totalMs > 0 ? ` / 总时长 ${formatDurationMs(totalMs)}` : ""}
          </p>

          <div className="mt-1 flex flex-wrap items-center gap-2">
            {tracks.length > 0 ? (
              <>
                <button
                  type="button"
                  onClick={onPlayAll}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg px-4 text-xs font-medium text-white cursor-pointer"
                  style={{ backgroundColor: "var(--accent)" }}
                >
                  <Play size={13} fill="currentColor" aria-hidden="true" />
                  <span>播放全部</span>
                </button>
                <button
                  type="button"
                  onClick={onEnqueueAll}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-surface-border bg-background px-3 text-xs text-foreground transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer"
                >
                  <ListPlus size={13} aria-hidden="true" />
                  <span>全部加入队列</span>
                </button>
              </>
            ) : null}
            {onSaveLocal ? (
              <button
                type="button"
                disabled={savingLocal}
                onClick={onSaveLocal}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-surface-border bg-background px-3 text-xs text-foreground transition-colors duration-250 ease-out hover:bg-surface-hover disabled:opacity-50 cursor-pointer"
              >
                {savedLocal ? (
                  <Check size={13} aria-hidden="true" />
                ) : (
                  <FolderPlus size={13} aria-hidden="true" />
                )}
                <span>
                  {savingLocal ? "同步中…" : savedLocal ? "已同步到本地" : "同步到本地歌单"}
                </span>
              </button>
            ) : null}
            {onRefreshTracks ? (
              <button
                type="button"
                disabled={refreshingTracks}
                onClick={onRefreshTracks}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-surface-border bg-background px-3 text-xs text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  size={13}
                  aria-hidden="true"
                  className={refreshingTracks ? "animate-spin" : ""}
                />
                <span>刷新</span>
              </button>
            ) : null}
            {onDelete ? (
              <button
                type="button"
                onClick={onDelete}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-surface-border px-3 text-xs transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer"
                style={{ color: "var(--red-11)" }}
              >
                <Trash2 size={13} aria-hidden="true" />
                <span>删除歌单</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <TrackTable
        rows={rows}
        activeTrackId={activeTrackId}
        emptyText="歌单暂无曲目"
        isSyncMode={isSyncMode}
        isFavorite={isFavorite}
        onPlay={onPlayRow}
        onEnqueue={onEnqueueRow}
        onToggleFavorite={onToggleFavorite}
        onAddToPlaylist={onAddToPlaylist}
        onRemove={onRemoveRow}
      />
    </div>
  );
}
