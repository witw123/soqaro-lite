import { useEffect, useId, useState, type FormEvent } from "react";
import { Plus, Radio, RefreshCw, User } from "lucide-react";
import { Switch } from "glisse";
import type { SyncTrack, UseSyncRoomResult } from "@soqaro/sync-room";
import { isLightTheme, resolveTheme } from "@/lib/theme-profiles";
import { useSettingsStore } from "@/stores/settings-store";
import { NativeDialog } from "./NativeDialog";

export function SyncRoomLobby({
  sync,
  nickname,
  onNicknameChange,
  canHost,
  localQueueCount,
  getInitialTracks
}: {
  sync: UseSyncRoomResult;
  nickname: string;
  onNicknameChange: (name: string) => void;
  canHost: boolean;
  localQueueCount: number;
  getInitialTracks: () => SyncTrack[];
}) {
  const theme = useSettingsStore((s) => s.theme);
  const switchThemeMode = isLightTheme(resolveTheme(theme)) ? "light" : "dark";

  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [editingNickname, setEditingNickname] = useState(false);
  const [nicknameDraft, setNicknameDraft] = useState(nickname);
  const [roomNameInput, setRoomNameInput] = useState("");
  const [includeLocalQueue, setIncludeLocalQueue] = useState(true);
  const [joinUrlInput, setJoinUrlInput] = useState("");
  const [joinCodeInput, setJoinCodeInput] = useState("");

  const nicknameId = useId();
  const roomNameId = useId();
  const joinUrlId = useId();
  const joinCodeId = useId();

  const { state, isBusy, discoveredHosts, isDiscovering, syncError } = sync;

  useEffect(() => {
    setNicknameDraft(nickname);
  }, [nickname]);

  useEffect(() => {
    void sync.refreshDiscovery();
  }, [sync.refreshDiscovery]);

  const openCreateDialog = () => {
    setRoomNameInput(`${nickname || "我"}的房间`);
    setIncludeLocalQueue(localQueueCount > 0);
    setCreateOpen(true);
  };

  const commitNickname = () => {
    setEditingNickname(false);
    const trimmed = nicknameDraft.trim();
    if (trimmed && trimmed !== nickname) {
      onNicknameChange(trimmed);
    } else {
      setNicknameDraft(nickname);
    }
  };

  const handleStartHosting = (e: FormEvent) => {
    e.preventDefault();
    const targetName = roomNameInput.trim() || `${nickname || "我"}的房间`;
    const initialTracks = includeLocalQueue && localQueueCount > 0 ? getInitialTracks() : [];
    setCreateOpen(false);
    void sync.startHosting(targetName, initialTracks);
  };

  const handleManualJoin = (e: FormEvent) => {
    e.preventDefault();
    if (!joinUrlInput.trim()) return;
    setJoinOpen(false);
    sync.joinRoom(joinUrlInput, joinCodeInput || undefined);
  };

  const isConnecting =
    state.connectionState === "connecting" || state.connectionState === "reconnecting";

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="text-lg font-semibold tracking-tight text-foreground">一起听</h1>
          {editingNickname ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitNickname();
              }}
            >
              <label htmlFor={nicknameId} className="sr-only">
                我的昵称
              </label>
              <input
                id={nicknameId}
                autoFocus
                value={nicknameDraft}
                maxLength={24}
                onChange={(e) => setNicknameDraft(e.target.value)}
                onBlur={commitNickname}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setNicknameDraft(nickname);
                    setEditingNickname(false);
                  }
                }}
                className="h-7 w-32 rounded-md border border-accent bg-background px-2 text-xs text-foreground outline-none"
              />
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setEditingNickname(true)}
              aria-label={`修改昵称，当前为 ${nickname}`}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-surface-border bg-background-secondary px-2 text-xs text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
            >
              <User size={12} aria-hidden="true" />
              <span className="max-w-28 truncate">{nickname}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {canHost ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={openCreateDialog}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium text-white transition-colors duration-250 ease-out cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: "var(--accent)" }}
            >
              <Plus size={14} aria-hidden="true" />
              <span>{isBusy ? "启动中…" : "开启房间"}</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setJoinOpen(true)}
            className="inline-flex h-8 items-center rounded-lg border border-surface-border bg-background-secondary px-3 text-xs font-medium text-foreground transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer"
          >
            手动加入
          </button>
          <button
            type="button"
            disabled={isDiscovering}
            onClick={() => void sync.refreshDiscovery()}
            aria-label="刷新局域网房间"
            title="刷新局域网房间"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-surface-border bg-background-secondary text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={14} aria-hidden="true" className={isDiscovering ? "animate-spin" : ""} />
          </button>
        </div>
      </header>

      {isConnecting ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-surface-border bg-background-secondary px-3.5 py-2 text-xs text-foreground-muted">
          <span>
            {state.connectionState === "reconnecting" ? "正在重新连接房间…" : "正在连接房间…"}
          </span>
          <button
            type="button"
            onClick={sync.leaveRoom}
            className="text-xs font-medium text-foreground hover:underline cursor-pointer"
          >
            取消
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

      <div className="app-scroll flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pb-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-medium text-foreground-muted">局域网房间</h2>
            {discoveredHosts.length > 0 ? (
              <span className="text-xs tabular-nums text-foreground-muted">
                {discoveredHosts.length}
              </span>
            ) : null}
          </div>
          {isDiscovering ? (
            <span className="text-xs text-foreground-muted">扫描中…</span>
          ) : null}
        </div>

        {discoveredHosts.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-surface-border bg-surface/25 px-6 py-16 text-center">
            <Radio size={24} aria-hidden="true" className="mb-3 text-foreground-muted/50" />
            <p className="text-sm font-medium text-foreground">
              {isDiscovering ? "正在搜索局域网房间…" : "当前局域网内暂无房间"}
            </p>
            {!isDiscovering ? (
              <div className="mt-4 flex items-center gap-2">
                {canHost ? (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={openCreateDialog}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium text-white transition-colors duration-250 ease-out cursor-pointer disabled:opacity-50"
                    style={{ backgroundColor: "var(--accent)" }}
                  >
                    <Plus size={14} aria-hidden="true" />
                    <span>开启房间</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setJoinOpen(true)}
                  className="inline-flex h-8 items-center rounded-lg border border-surface-border bg-background-secondary px-3 text-xs font-medium text-foreground transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer"
                >
                  输入地址加入
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <ul className="divide-y divide-surface-border/60 overflow-hidden rounded-xl border border-surface-border bg-surface/35">
            {discoveredHosts.map((host) => (
              <li
                key={host.id}
                className="flex items-center justify-between gap-4 px-4 py-3 transition-colors duration-250 ease-out hover:bg-surface-hover/60"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: "var(--green-9)" }}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-foreground">
                      {host.roomName}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-foreground-muted">
                      <span className="font-mono tabular-nums">
                        {host.host}:{host.port}
                      </span>
                      <span className="tabular-nums">{host.memberCount} 人在线</span>
                      {host.nowPlaying ? (
                        <span className="truncate">正在播放 {host.nowPlaying}</span>
                      ) : null}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => sync.joinRoom(host.url, host.joinCode)}
                  className="h-8 shrink-0 rounded-lg border border-surface-border bg-background-secondary px-3.5 text-xs font-medium text-foreground transition-colors duration-250 ease-out hover:border-accent hover:bg-accent hover:text-white cursor-pointer"
                >
                  加入
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <NativeDialog open={createOpen} title="开启一起听房间" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleStartHosting} className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={roomNameId} className="text-xs font-medium text-foreground-muted">
              房间名称
            </label>
            <input
              id={roomNameId}
              autoFocus
              value={roomNameInput}
              maxLength={60}
              onChange={(e) => setRoomNameInput(e.target.value)}
              placeholder="输入房间名称"
              className="h-9 rounded-lg border border-surface-border bg-background px-3 text-sm text-foreground outline-none focus:border-accent"
            />
          </div>

          {localQueueCount > 0 ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-surface-border bg-background px-3 py-2">
              <span className="text-xs text-foreground">
                同步当前本地队列（{localQueueCount} 首）
              </span>
              <div data-theme={switchThemeMode}>
                <Switch
                  aria-label="同步当前本地队列"
                  checked={includeLocalQueue}
                  onCheckedChange={setIncludeLocalQueue}
                />
              </div>
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="h-8 rounded-lg border border-surface-border px-3 text-xs text-foreground-muted transition-colors duration-250 ease-out hover:text-foreground cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={isBusy}
              className="h-8 rounded-lg px-4 text-xs font-medium text-white cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: "var(--accent)" }}
            >
              开启房间
            </button>
          </div>
        </form>
      </NativeDialog>

      <NativeDialog open={joinOpen} title="手动加入房间" onClose={() => setJoinOpen(false)}>
        <form onSubmit={handleManualJoin} className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={joinUrlId} className="text-xs font-medium text-foreground-muted">
              房主地址
            </label>
            <input
              id={joinUrlId}
              autoFocus
              required
              value={joinUrlInput}
              onChange={(e) => setJoinUrlInput(e.target.value)}
              placeholder="192.168.1.10:17890"
              className="h-9 rounded-lg border border-surface-border bg-background px-3 font-mono text-sm text-foreground outline-none focus:border-accent"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={joinCodeId} className="text-xs font-medium text-foreground-muted">
              房间码（可选）
            </label>
            <input
              id={joinCodeId}
              value={joinCodeInput}
              maxLength={12}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              placeholder="输入房间码"
              className="h-9 rounded-lg border border-surface-border bg-background px-3 font-mono text-sm text-foreground outline-none focus:border-accent"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setJoinOpen(false)}
              className="h-8 rounded-lg border border-surface-border px-3 text-xs text-foreground-muted transition-colors duration-250 ease-out hover:text-foreground cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!joinUrlInput.trim() || state.connectionState === "connecting"}
              className="h-8 rounded-lg px-4 text-xs font-medium text-white cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: "var(--accent)" }}
            >
              加入房间
            </button>
          </div>
        </form>
      </NativeDialog>
    </div>
  );
}
