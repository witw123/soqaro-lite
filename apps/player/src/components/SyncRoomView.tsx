import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  Check,
  Copy,
  ListMusic,
  LogOut,
  Pencil,
  Play,
  QrCode,
  Search,
  Trash2,
  Upload,
  Users
} from "lucide-react";
import { hasSyncPermission } from "@soqaro/sync-room";
import { isTauriRuntime } from "@/lib/bridge";
import { formatDurationMs, syncTrackToTrackItem, trackToSyncTrack } from "@/lib/format";
import { useLibraryStore } from "@/stores/library-store";
import { usePlayerStore } from "@/stores/player-store";
import { useSettingsStore } from "@/stores/settings-store";
import type { UnifiedAudioController } from "@/hooks/useAudioEngine";
import { TrackTable, type TrackTableRow } from "./library/TrackTable";
import { getArtworkSourceUrl } from "./player/artwork-colors";
import { SyncInviteDialog } from "./sync/SyncInviteDialog";
import { SyncRoomLobby } from "./sync/SyncRoomLobby";
import { SyncRoomMembers } from "./sync/SyncRoomMembers";

type RoomTabId = "library" | "queue" | "members";

export function SyncRoomView({
  controller,
  onGoSearch
}: {
  controller: UnifiedAudioController;
  onGoSearch?: () => void;
}) {
  const nickname = useSettingsStore((s) => s.nickname);
  const setNickname = useSettingsStore((s) => s.setNickname);
  const localQueue = usePlayerStore((s) => s.queue);
  const favorites = useLibraryStore((s) => s.favorites);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  const [activeTab, setActiveTab] = useState<RoomTabId>("library");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [editingRoomName, setEditingRoomName] = useState(false);
  const [roomNameDraft, setRoomNameDraft] = useState("");

  const roomNameInputId = useId();
  const libraryTabId = useId();
  const queueTabId = useId();
  const membersTabId = useId();
  const tabRefs = useRef<Partial<Record<RoomTabId, HTMLButtonElement | null>>>({});

  const isDesktop = isTauriRuntime();

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = () => {
      if (mq.matches) {
        setActiveTab((cur) => (cur === "members" ? "library" : cur));
      }
    };
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const { sync } = controller;
  const { state, hostInfo, isHosting, isBusy, syncError } = sync;
  const snapshot = state.snapshot;

  const isHostMember = Boolean(snapshot && state.memberId && snapshot.hostId === state.memberId);
  const canControlPlayback = hasSyncPermission(snapshot, state.memberId, "playback");
  const canManageQueue = hasSyncPermission(snapshot, state.memberId, "queue");
  const canManageLibrary = hasSyncPermission(snapshot, state.memberId, "library");

  const trackById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof syncTrackToTrackItem>>();
    if (!snapshot) return map;
    for (const track of snapshot.tracks) {
      map.set(track.id, syncTrackToTrackItem(track));
    }
    return map;
  }, [snapshot]);

  const libraryRows = useMemo<TrackTableRow[]>(() => {
    if (!snapshot) return [];
    return snapshot.tracks.map((track) => {
      const item = syncTrackToTrackItem(track);
      return {
        id: item.id,
        provider: item.sourceType,
        providerTrackId: item.providerTrackId,
        title: item.title,
        artist: item.artist,
        album: item.album,
        durationMs: item.durationMs,
        artworkUrl: item.artworkUrl
      };
    });
  }, [snapshot]);

  const queueEntries = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.queue
      .map((entry) => {
        const track = trackById.get(entry.trackId);
        return track ? { entry, track } : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [snapshot, trackById]);

  if (!controller.isSyncMode || !snapshot) {
    return (
      <SyncRoomLobby
        sync={sync}
        nickname={nickname}
        onNicknameChange={setNickname}
        canHost={isDesktop}
        localQueueCount={localQueue.length}
        getInitialTracks={() => localQueue.map(trackToSyncTrack)}
      />
    );
  }

  const shareUrls = hostInfo?.lanUrls?.length
    ? hostInfo.lanUrls
    : snapshot.hostUrls.length
      ? snapshot.hostUrls
      : state.serverHttpUrl
        ? [state.serverHttpUrl]
        : [];
  const primaryShareUrl = shareUrls[0] ?? "";
  const onlineCount = snapshot.members.filter((m) => m.online).length;

  const copyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      // Clipboard may be unavailable on non-HTTPS LAN origins.
    }
  };

  const handleImportLocalQueue = () => {
    if (localQueue.length === 0) return;
    const tracks = localQueue.map(trackToSyncTrack);
    sync.upsertTracks(tracks);
    sync.addToQueue(tracks.map((t) => t.id));
  };

  const startRenameRoom = () => {
    if (!isHostMember) return;
    setRoomNameDraft(snapshot.roomName);
    setEditingRoomName(true);
  };

  const commitRenameRoom = (e?: FormEvent) => {
    e?.preventDefault();
    setEditingRoomName(false);
    const trimmed = roomNameDraft.trim();
    if (trimmed && trimmed !== snapshot.roomName) {
      sync.updateRoom({ roomName: trimmed });
    }
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: RoomTabId) => {
    const visibleTabs: RoomTabId[] =
      typeof window !== "undefined" && window.innerWidth < 1024
        ? ["library", "queue", "members"]
        : ["library", "queue"];
    const idx = visibleTabs.indexOf(current);
    if (idx === -1) return;
    let next: RoomTabId | null = null;
    if (event.key === "ArrowRight") next = visibleTabs[(idx + 1) % visibleTabs.length]!;
    else if (event.key === "ArrowLeft")
      next = visibleTabs[(idx - 1 + visibleTabs.length) % visibleTabs.length]!;
    else if (event.key === "Home") next = visibleTabs[0]!;
    else if (event.key === "End") next = visibleTabs[visibleTabs.length - 1]!;
    if (!next) return;
    event.preventDefault();
    setActiveTab(next);
    tabRefs.current[next]?.focus();
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      {/* Top Room Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-border pb-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{
              backgroundColor:
                state.connectionState === "reconnecting" ? "var(--amber-9)" : "var(--green-9)"
            }}
          />

          {editingRoomName ? (
            <form onSubmit={commitRenameRoom} className="min-w-0">
              <label htmlFor={roomNameInputId} className="sr-only">
                房间名称
              </label>
              <input
                id={roomNameInputId}
                autoFocus
                value={roomNameDraft}
                maxLength={60}
                onChange={(e) => setRoomNameDraft(e.target.value)}
                onBlur={() => commitRenameRoom()}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setEditingRoomName(false);
                }}
                className="h-8 w-52 rounded-md border border-accent bg-background px-2.5 text-sm font-semibold text-foreground outline-none"
              />
            </form>
          ) : (
            <div className="flex min-w-0 items-center gap-1.5">
              <h1 className="truncate text-lg font-semibold tracking-tight text-foreground">
                {snapshot.roomName}
              </h1>
              {isHostMember ? (
                <button
                  type="button"
                  onClick={startRenameRoom}
                  aria-label="修改房间名称"
                  title="修改房间名称"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
                >
                  <Pencil size={12} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          )}

          <button
            type="button"
            onClick={() => void copyValue("header-code", snapshot.joinCode)}
            aria-label={`复制房间码 ${snapshot.joinCode}`}
            title="点击复制房间码"
            className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-surface-border bg-background-secondary px-2 font-mono text-xs text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
          >
            <span>{snapshot.joinCode}</span>
            {copiedKey === "header-code" ? (
              <Check size={11} aria-hidden="true" />
            ) : (
              <Copy size={11} aria-hidden="true" />
            )}
          </button>

          <span className="hidden text-xs tabular-nums text-foreground-muted sm:inline">
            在线 {onlineCount} 人
          </span>
        </div>

        <div className="flex items-center gap-2">
          {primaryShareUrl ? (
            <button
              type="button"
              onClick={() => setInviteOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-surface-border bg-background-secondary px-3 text-xs font-medium text-foreground transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer"
            >
              <QrCode size={14} aria-hidden="true" />
              <span>邀请</span>
            </button>
          ) : null}

          <button
            type="button"
            disabled={isBusy}
            onClick={sync.leaveRoom}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-surface-border px-3 text-xs font-medium transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer disabled:opacity-50"
            style={{ color: "var(--red-11)" }}
          >
            <LogOut size={14} aria-hidden="true" />
            <span>{isHosting ? "关闭房间" : "退出"}</span>
          </button>
        </div>
      </header>

      {/* Autoplay Blocked / Error Inline Strips */}
      {sync.autoplayBlocked ? (
        <div
          className="flex items-center justify-between gap-3 rounded-lg px-3.5 py-2 text-xs"
          style={{
            border: "0.5px solid var(--amber-9)",
            backgroundColor: "var(--amber-3)",
            color: "var(--amber-11)"
          }}
        >
          <span>浏览器限制了自动播放，点击恢复同步声音</span>
          <button
            type="button"
            onClick={() => void sync.unlockAudio()}
            className="shrink-0 rounded-md px-3 py-1 text-xs font-medium text-white cursor-pointer"
            style={{ backgroundColor: "var(--accent)" }}
          >
            恢复播放
          </button>
        </div>
      ) : null}

      {syncError ? (
        <p
          role="alert"
          className="rounded-lg px-3.5 py-2 text-xs"
          style={{
            border: "0.5px solid var(--red-6)",
            backgroundColor: "var(--red-3)",
            color: "var(--red-11)"
          }}
        >
          {syncError}
        </p>
      ) : null}

      {/* Main 2-Column Room Body */}
      <div className="flex min-h-0 flex-1 gap-6">
        {/* Left Primary Pane: Shared Library & Queue */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="房间内容视图"
              className="inline-flex items-center gap-0.5 rounded-lg border border-surface-border bg-background-secondary p-0.5"
            >
              <button
                ref={(el) => {
                  tabRefs.current.library = el;
                }}
                id={libraryTabId}
                type="button"
                role="tab"
                aria-selected={activeTab === "library"}
                tabIndex={activeTab === "library" ? 0 : -1}
                onClick={() => setActiveTab("library")}
                onKeyDown={(e) => handleTabKeyDown(e, "library")}
                className={`sync-room-tab relative inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-xs font-medium transition-colors duration-250 ease-out cursor-pointer ${
                  activeTab === "library"
                    ? "bg-surface-active text-foreground"
                    : "text-foreground-muted hover:bg-surface-hover hover:text-foreground"
                }`}
              >
                <ListMusic size={13} aria-hidden="true" />
                <span>共享曲库</span>
                <span className="tabular-nums text-foreground-muted">
                  {snapshot.tracks.length}
                </span>
              </button>

              <button
                ref={(el) => {
                  tabRefs.current.queue = el;
                }}
                id={queueTabId}
                type="button"
                role="tab"
                aria-selected={activeTab === "queue"}
                tabIndex={activeTab === "queue" ? 0 : -1}
                onClick={() => setActiveTab("queue")}
                onKeyDown={(e) => handleTabKeyDown(e, "queue")}
                className={`sync-room-tab relative inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-xs font-medium transition-colors duration-250 ease-out cursor-pointer ${
                  activeTab === "queue"
                    ? "bg-surface-active text-foreground"
                    : "text-foreground-muted hover:bg-surface-hover hover:text-foreground"
                }`}
              >
                <span>播放队列</span>
                <span className="tabular-nums text-foreground-muted">
                  {queueEntries.length}
                </span>
              </button>

              <button
                ref={(el) => {
                  tabRefs.current.members = el;
                }}
                id={membersTabId}
                type="button"
                role="tab"
                aria-selected={activeTab === "members"}
                tabIndex={activeTab === "members" ? 0 : -1}
                onClick={() => setActiveTab("members")}
                onKeyDown={(e) => handleTabKeyDown(e, "members")}
                className={`sync-room-tab relative inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-xs font-medium transition-colors duration-250 ease-out cursor-pointer lg:hidden ${
                  activeTab === "members"
                    ? "bg-surface-active text-foreground"
                    : "text-foreground-muted hover:bg-surface-hover hover:text-foreground"
                }`}
              >
                <Users size={13} aria-hidden="true" />
                <span>成员</span>
                <span className="tabular-nums text-foreground-muted">{onlineCount}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {activeTab === "library" && canManageLibrary ? (
                <>
                  {isDesktop && localQueue.length > 0 ? (
                    <button
                      type="button"
                      onClick={handleImportLocalQueue}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-surface-border bg-background-secondary px-2.5 text-xs text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
                    >
                      <Upload size={13} aria-hidden="true" />
                      <span>导入本地队列</span>
                    </button>
                  ) : null}
                  {onGoSearch ? (
                    <button
                      type="button"
                      onClick={onGoSearch}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-surface-border bg-background-secondary px-2.5 text-xs font-medium text-foreground transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer"
                    >
                      <Search size={13} aria-hidden="true" />
                      <span>搜歌添加</span>
                    </button>
                  ) : null}
                </>
              ) : null}

              {activeTab === "queue" && canManageQueue && queueEntries.length > 0 ? (
                <button
                  type="button"
                  onClick={() => sync.clearQueue()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-surface-border px-2.5 text-xs text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
                >
                  <Trash2 size={13} aria-hidden="true" />
                  <span>清空队列</span>
                </button>
              ) : null}
            </div>
          </div>

          <div className="app-scroll min-h-0 flex-1 overflow-y-auto pb-4">
            {/* Shared Library Panel */}
            <div
              role="tabpanel"
              aria-labelledby={libraryTabId}
              hidden={activeTab !== "library"}
            >
              {libraryRows.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-surface-border bg-surface/25 px-6 py-16 text-center">
                  <ListMusic
                    size={24}
                    aria-hidden="true"
                    className="mb-3 text-foreground-muted/50"
                  />
                  <p className="text-sm font-medium text-foreground">房间曲库暂无歌曲</p>
                  {canManageLibrary ? (
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                      {onGoSearch ? (
                        <button
                          type="button"
                          onClick={onGoSearch}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium text-white cursor-pointer"
                          style={{ backgroundColor: "var(--accent)" }}
                        >
                          <Search size={13} aria-hidden="true" />
                          <span>去搜歌添加</span>
                        </button>
                      ) : null}
                      {isDesktop && localQueue.length > 0 ? (
                        <button
                          type="button"
                          onClick={handleImportLocalQueue}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-surface-border bg-background-secondary px-3 text-xs font-medium text-foreground transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer"
                        >
                          <Upload size={13} aria-hidden="true" />
                          <span>导入本地队列</span>
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : (
                <TrackTable
                  rows={libraryRows}
                  activeTrackId={snapshot.playback.trackId}
                  emptyText="房间曲库暂无歌曲"
                  showDesktopActions={isDesktop}
                  isSyncMode
                  isFavorite={(id) => favorites.some((f) => f.id === id)}
                  onPlay={(row) => {
                    if (!canControlPlayback) return;
                    sync.sendPlaybackCommand({ action: "play", trackId: row.id });
                  }}
                  onEnqueue={
                    canManageQueue ? (row) => sync.addToQueue([row.id]) : undefined
                  }
                  onToggleFavorite={
                    isDesktop
                      ? (row) => {
                          const found = trackById.get(row.id);
                          if (found) void toggleFavorite(found);
                        }
                      : undefined
                  }
                  onRemove={
                    canManageLibrary ? (row) => sync.removeTracks([row.id]) : undefined
                  }
                />
              )}
            </div>

            {/* Playback Queue Panel */}
            <div
              role="tabpanel"
              aria-labelledby={queueTabId}
              hidden={activeTab !== "queue"}
            >
              {queueEntries.length === 0 ? (
                <div className="rounded-xl border border-surface-border bg-surface/25 py-16 text-center text-xs text-foreground-muted">
                  当前播放队列为空
                </div>
              ) : (
                <ul className="divide-y divide-surface-border/50 overflow-hidden rounded-xl border border-surface-border bg-surface/35">
                  {queueEntries.map(({ entry, track }, index) => {
                    const isCurrent =
                      snapshot.playback.queueItemId === entry.id ||
                      (!snapshot.playback.queueItemId &&
                        snapshot.playback.trackId === track.id);
                    return (
                      <li
                        key={entry.id}
                        className="group flex items-center justify-between gap-3 px-4 py-2 transition-colors duration-250 ease-out hover:bg-surface-hover/60"
                      >
                        <button
                          type="button"
                          disabled={!canControlPlayback}
                          onClick={() =>
                            sync.sendPlaybackCommand({
                              action: "play",
                              trackId: track.id,
                              queueItemId: entry.id
                            })
                          }
                          className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer disabled:cursor-default"
                        >
                          <span className="flex w-6 shrink-0 items-center justify-center">
                            <span
                              className={`text-xs tabular-nums ${
                                canControlPlayback ? "group-hover:hidden" : ""
                              } ${isCurrent ? "font-semibold text-accent" : "text-foreground-muted"}`}
                            >
                              {String(index + 1).padStart(2, "0")}
                            </span>
                            {canControlPlayback ? (
                              <Play
                                size={13}
                                fill="currentColor"
                                aria-hidden="true"
                                className="hidden text-foreground group-hover:block"
                              />
                            ) : null}
                          </span>

                          {track.artworkUrl ? (
                            <img
                              src={getArtworkSourceUrl(track.artworkUrl)}
                              alt=""
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="h-9 w-9 shrink-0 rounded-md border border-surface-border object-cover"
                            />
                          ) : (
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-surface-border bg-surface text-xs text-foreground-muted">
                              ♪
                            </div>
                          )}

                          <div className="min-w-0 flex-1">
                            <div
                              className="truncate text-sm font-medium"
                              style={{
                                color: isCurrent ? "var(--accent)" : "var(--foreground)"
                              }}
                            >
                              {track.title}
                            </div>
                            <div className="mt-0.5 flex items-center gap-2 text-xs text-foreground-muted">
                              <span className="truncate">{track.artist}</span>
                              {entry.requestedBy ? (
                                <span className="shrink-0 opacity-80">
                                  点播 {entry.requestedBy}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </button>

                        <div className="flex shrink-0 items-center gap-2">
                          <span className="text-xs tabular-nums text-foreground-muted">
                            {track.durationMs > 0 ? formatDurationMs(track.durationMs) : "--:--"}
                          </span>
                          {canManageQueue ? (
                            <button
                              type="button"
                              aria-label={`从队列移除 ${track.title}`}
                              onClick={() => sync.removeFromQueue([entry.id])}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-active hover:text-foreground cursor-pointer"
                            >
                              <Trash2 size={13} aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Mobile Members Panel (< lg) */}
            <div
              role="tabpanel"
              aria-labelledby={membersTabId}
              hidden={activeTab !== "members"}
              className="lg:hidden"
            >
              <div className="flex flex-col gap-4">
                {primaryShareUrl ? (
                  <div className="flex items-center gap-1.5 rounded-lg border border-surface-border bg-background-secondary pl-3 pr-1.5 h-9">
                    <code className="flex-1 truncate font-mono text-xs text-foreground">
                      {primaryShareUrl}
                    </code>
                    <button
                      type="button"
                      aria-label="复制局域网地址"
                      onClick={() => void copyValue("mobile-url", primaryShareUrl)}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-foreground-muted hover:bg-surface-hover hover:text-foreground cursor-pointer"
                    >
                      {copiedKey === "mobile-url" ? <Check size={13} /> : <Copy size={13} />}
                    </button>
                  </div>
                ) : null}

                <div className="rounded-xl border border-surface-border bg-surface/35 px-3.5">
                  <SyncRoomMembers
                    members={snapshot.members}
                    selfMemberId={state.memberId}
                    isHost={isHostMember}
                    onUpdatePermissions={(memberId, perms) =>
                      sync.updateMemberPermissions(memberId, perms)
                    }
                    onKick={(memberId) => sync.kickMember(memberId)}
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Desktop Right Side Rail */}
        <aside
          aria-label="房间成员与连接信息"
          className="hidden min-h-0 w-72 shrink-0 flex-col gap-5 border-l border-surface-border pl-5 lg:flex xl:w-80"
        >
          {primaryShareUrl ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground-muted">局域网地址</span>
              <div className="flex h-8 items-center gap-1 rounded-lg border border-surface-border bg-background-secondary pl-2.5 pr-1">
                <code
                  className="min-w-0 flex-1 truncate font-mono text-xs text-foreground"
                  title={primaryShareUrl}
                >
                  {primaryShareUrl}
                </code>
                <button
                  type="button"
                  aria-label="复制局域网地址"
                  title={copiedKey === "rail-url" ? "已复制" : "复制地址"}
                  onClick={() => void copyValue("rail-url", primaryShareUrl)}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
                >
                  {copiedKey === "rail-url" ? (
                    <Check size={13} aria-hidden="true" />
                  ) : (
                    <Copy size={13} aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  aria-label="显示邀请二维码"
                  title="显示二维码"
                  onClick={() => setInviteOpen(true)}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
                >
                  <QrCode size={13} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}

          <div className="flex min-h-0 flex-1 flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs text-foreground-muted">
              <span className="font-medium">成员</span>
              <span className="tabular-nums">
                {onlineCount}/{snapshot.members.length}
              </span>
            </div>
            <div className="app-scroll min-h-0 flex-1 overflow-y-auto pr-1">
              <SyncRoomMembers
                members={snapshot.members}
                selfMemberId={state.memberId}
                isHost={isHostMember}
                onUpdatePermissions={(memberId, perms) =>
                  sync.updateMemberPermissions(memberId, perms)
                }
                onKick={(memberId) => sync.kickMember(memberId)}
              />
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-surface-border pt-3 text-xs tabular-nums text-foreground-muted">
            <span>
              {state.rttMs !== null ? `延迟 ${Math.round(state.rttMs)} ms` : "连接正常"}
            </span>
            {sync.driftMs !== null ? <span>同步偏差 {sync.driftMs} ms</span> : null}
          </div>
        </aside>
      </div>

      <SyncInviteDialog
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        roomName={snapshot.roomName}
        joinCode={snapshot.joinCode}
        shareUrls={shareUrls}
      />
    </div>
  );
}
