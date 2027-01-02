import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  Check,
  ChevronDown,
  Copy,
  LogOut,
  Plus,
  QrCode,
  Radio,
  RefreshCw,
  User,
  X
} from "lucide-react";
import type { SyncMember, SyncTrack } from "./protocol";
import type { UseSyncRoomResult } from "./react";

export interface SyncRoomPanelProps {
  sync: UseSyncRoomResult;
  nickname: string;
  onNicknameChange?: (nickname: string) => void;
  canHost?: boolean;
  initialTracksProvider?: () => SyncTrack[];
  className?: string;
}

function PanelDialog({
  open,
  title,
  onClose,
  children
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const onNativeClose = () => {
      dialog.returnValue = "";
      onClose();
    };
    dialog.addEventListener("close", onNativeClose);
    return () => dialog.removeEventListener("close", onNativeClose);
  }, [onClose]);

  const isOutside = (clientX: number, clientY: number) => {
    const dialog = ref.current;
    if (!dialog) return false;
    const rect = dialog.getBoundingClientRect();
    return (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    );
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onPointerDown={(e) => {
        if ("closedBy" in HTMLDialogElement.prototype) return;
        pressedOutsideRef.current = isOutside(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if ("closedBy" in HTMLDialogElement.prototype) return;
        if (pressedOutsideRef.current && isOutside(e.clientX, e.clientY)) {
          ref.current?.close();
        }
        pressedOutsideRef.current = false;
      }}
      className="m-auto w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-surface-border bg-background-secondary p-0 text-foreground"
    >
      <div className="flex flex-col gap-4 p-4">
        <div className="flex items-center justify-between gap-2">
          <h1 id={titleId} className="text-sm font-semibold text-foreground">
            {title}
          </h1>
          <button
            type="button"
            aria-label="关闭"
            onClick={() => ref.current?.close()}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function SyncRoomPanel({
  sync,
  nickname,
  onNicknameChange,
  canHost = true,
  initialTracksProvider,
  className = ""
}: SyncRoomPanelProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editingNickname, setEditingNickname] = useState(false);
  const [nicknameDraft, setNicknameDraft] = useState(nickname);
  const [roomNameInput, setRoomNameInput] = useState("");
  const [joinUrlInput, setJoinUrlInput] = useState("");
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [expandedMemberId, setExpandedMemberId] = useState<string | null>(null);

  const roomNameId = useId();
  const joinUrlId = useId();
  const joinCodeId = useId();
  const nicknameId = useId();

  const { state, hostInfo, isHosting, isBusy, discoveredHosts, isDiscovering, syncError } = sync;
  const snapshot = state.snapshot;
  const isConnected = state.connectionState === "connected" && Boolean(snapshot);
  const isHostMember = Boolean(snapshot && state.memberId && snapshot.hostId === state.memberId);

  useEffect(() => {
    setNicknameDraft(nickname);
  }, [nickname]);

  useEffect(() => {
    if (!isConnected) {
      void sync.refreshDiscovery();
    }
  }, [isConnected, sync.refreshDiscovery]);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      // Clipboard may be unavailable on non-HTTPS LAN origins.
    }
  };

  const commitNickname = () => {
    setEditingNickname(false);
    const trimmed = nicknameDraft.trim();
    if (trimmed && trimmed !== nickname) {
      onNicknameChange?.(trimmed);
    } else {
      setNicknameDraft(nickname);
    }
  };

  const handleStartHosting = (e: FormEvent) => {
    e.preventDefault();
    const targetName = roomNameInput.trim() || `${nickname || "我"}的房间`;
    setCreateOpen(false);
    void sync.startHosting(targetName, initialTracksProvider?.());
  };

  const handleManualJoin = (e: FormEvent) => {
    e.preventDefault();
    if (!joinUrlInput.trim()) return;
    setJoinOpen(false);
    sync.joinRoom(joinUrlInput, joinCodeInput || undefined);
  };

  if (isConnected && snapshot) {
    const shareUrls = hostInfo?.lanUrls?.length
      ? hostInfo.lanUrls
      : snapshot.hostUrls.length
        ? snapshot.hostUrls
        : state.serverHttpUrl
          ? [state.serverHttpUrl]
          : [];
    const primaryShareUrl = shareUrls[0] ?? "";
    const onlineCount = snapshot.members.filter((m) => m.online).length;

    return (
      <section className={`flex flex-col gap-4 ${className}`}>
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-border pb-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: "var(--green-9)" }}
            />
            <h1 className="truncate text-lg font-semibold tracking-tight text-foreground">
              {snapshot.roomName}
            </h1>
            <button
              type="button"
              onClick={() => void handleCopy("code", snapshot.joinCode)}
              aria-label={`复制房间码 ${snapshot.joinCode}`}
              className="inline-flex h-6 items-center gap-1 rounded-md border border-surface-border bg-background-secondary px-2 font-mono text-xs text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
            >
              <span>{snapshot.joinCode}</span>
              {copiedKey === "code" ? <Check size={12} /> : <Copy size={11} />}
            </button>
          </div>

          <div className="flex items-center gap-2">
            {primaryShareUrl ? (
              <button
                type="button"
                onClick={() => setInviteOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-surface-border bg-background-secondary px-3 text-xs font-medium text-foreground transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer"
              >
                <QrCode size={14} />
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
              <LogOut size={14} />
              <span>{isHosting ? "关闭房间" : "退出"}</span>
            </button>
          </div>
        </header>

        {sync.autoplayBlocked ? (
          <div
            className="flex items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 text-xs"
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

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs text-foreground-muted">
            <span className="font-medium text-foreground">成员 ({onlineCount}/{snapshot.members.length})</span>
            <div className="flex items-center gap-3 tabular-nums">
              {state.rttMs !== null ? <span>延迟 {Math.round(state.rttMs)} ms</span> : null}
              {sync.driftMs !== null ? <span>偏差 {sync.driftMs} ms</span> : null}
            </div>
          </div>

          <div className="divide-y divide-surface-border/60 rounded-xl border border-surface-border bg-background-secondary/50">
            {snapshot.members.map((member) => (
              <PanelMemberRow
                key={member.id}
                member={member}
                isSelf={member.id === state.memberId}
                canManage={isHostMember && member.role !== "host"}
                expanded={expandedMemberId === member.id}
                onToggleExpand={() =>
                  setExpandedMemberId((cur) => (cur === member.id ? null : member.id))
                }
                onTogglePermission={(perm) =>
                  sync.updateMemberPermissions(member.id, {
                    ...member.permissions,
                    [perm]: !member.permissions[perm]
                  })
                }
                onKick={() => sync.kickMember(member.id)}
              />
            ))}
          </div>
        </div>

        <PanelDialog open={inviteOpen} title="邀请加入房间" onClose={() => setInviteOpen(false)}>
          {primaryShareUrl ? (
            <div className="flex flex-col items-center gap-4">
              <div
                className="rounded-xl p-3"
                style={{ backgroundColor: "#ffffff", border: "0.5px solid var(--surface-border)" }}
              >
                <QRCodeSVG value={primaryShareUrl} size={156} level="M" />
              </div>

              <div className="flex w-full flex-col gap-2">
                <div className="flex items-center justify-between text-xs text-foreground-muted">
                  <span>局域网地址</span>
                  <span className="font-mono text-foreground">{snapshot.joinCode}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <code className="flex-1 truncate rounded-lg border border-surface-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground">
                    {primaryShareUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopy("primary-url", primaryShareUrl)}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-surface-border bg-surface px-2.5 text-xs font-medium text-foreground transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer"
                  >
                    {copiedKey === "primary-url" ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedKey === "primary-url" ? "已复制" : "复制"}</span>
                  </button>
                </div>

                {shareUrls.length > 1 ? (
                  <div className="flex flex-col gap-1 pt-1">
                    <span className="text-xs text-foreground-muted">其他网卡地址</span>
                    <div className="flex flex-wrap gap-1.5">
                      {shareUrls.slice(1).map((altUrl) => (
                        <button
                          key={altUrl}
                          type="button"
                          onClick={() => void handleCopy(altUrl, altUrl)}
                          className="rounded-md border border-surface-border bg-background px-2 py-1 font-mono text-xs text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
                        >
                          {copiedKey === altUrl ? "已复制" : altUrl}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </PanelDialog>
      </section>
    );
  }

  return (
    <section className={`flex flex-col gap-4 ${className}`}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-foreground">一起听</h1>
          {onNicknameChange ? (
            editingNickname ? (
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
                aria-label={`修改昵称，当前 ${nickname}`}
                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-surface-border bg-background-secondary px-2 text-xs text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
              >
                <User size={12} />
                <span className="max-w-28 truncate">{nickname}</span>
              </button>
            )
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {canHost ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setRoomNameInput(`${nickname || "我"}的房间`);
                setCreateOpen(true);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium text-white transition-colors duration-250 ease-out cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: "var(--accent)" }}
            >
              <Plus size={14} />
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
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-surface-border bg-background-secondary text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={14} className={isDiscovering ? "animate-spin" : ""} />
          </button>
        </div>
      </header>

      {state.connectionState === "connecting" || state.connectionState === "reconnecting" ? (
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

      {discoveredHosts.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-surface-border bg-background-secondary/40 px-6 py-16 text-center">
          <Radio size={24} className="mb-3 text-foreground-muted/60" />
          <p className="text-sm font-medium text-foreground">
            {isDiscovering ? "正在搜索局域网房间…" : "当前局域网内暂无房间"}
          </p>
          {!isDiscovering ? (
            <div className="mt-4 flex items-center gap-2">
              {canHost ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setRoomNameInput(`${nickname || "我"}的房间`);
                    setCreateOpen(true);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium text-white cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: "var(--accent)" }}
                >
                  <Plus size={14} />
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
        <div className="divide-y divide-surface-border/60 overflow-hidden rounded-xl border border-surface-border bg-background-secondary/50">
          {discoveredHosts.map((host) => (
            <div
              key={host.id}
              className="flex items-center justify-between gap-3 px-4 py-3 transition-colors duration-250 ease-out hover:bg-surface-hover/60"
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
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-foreground-muted">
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
                className="h-8 shrink-0 rounded-lg border border-surface-border bg-surface px-3.5 text-xs font-medium text-foreground transition-colors duration-250 ease-out hover:border-accent hover:bg-accent hover:text-white cursor-pointer"
              >
                加入
              </button>
            </div>
          ))}
        </div>
      )}

      <PanelDialog open={createOpen} title="开启一起听房间" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleStartHosting} className="flex flex-col gap-3">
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
      </PanelDialog>

      <PanelDialog open={joinOpen} title="手动加入房间" onClose={() => setJoinOpen(false)}>
        <form onSubmit={handleManualJoin} className="flex flex-col gap-3">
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
      </PanelDialog>
    </section>
  );
}

function PanelMemberRow({
  member,
  isSelf,
  canManage,
  expanded,
  onToggleExpand,
  onTogglePermission,
  onKick
}: {
  member: SyncMember;
  isSelf: boolean;
  canManage: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onTogglePermission: (perm: keyof SyncMember["permissions"]) => void;
  onKick: () => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2.5 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-surface-border bg-surface text-xs font-medium text-foreground">
            {member.nickname.slice(0, 1).toUpperCase()}
            <span
              className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-background-secondary"
              style={{
                backgroundColor: member.online ? "var(--green-9)" : "var(--slate-8)"
              }}
            />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="truncate text-sm font-medium text-foreground">
                {member.nickname}
              </span>
              {isSelf ? (
                <span className="shrink-0 text-xs text-foreground-muted">本机</span>
              ) : null}
            </div>
            <div className="text-xs text-foreground-muted">
              {member.role === "host" ? "房主" : member.online ? "在线" : "离线"}
            </div>
          </div>
        </div>

        {canManage ? (
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={`管理 ${member.nickname} 的权限`}
            onClick={onToggleExpand}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
          >
            <ChevronDown
              size={14}
              className={`transition-transform duration-250 ease-out ${expanded ? "rotate-180" : ""}`}
            />
          </button>
        ) : null}
      </div>

      {canManage && expanded ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-surface-border/50 bg-surface/30 px-3.5 py-2">
          <div className="flex items-center gap-1.5">
            {(
              [
                ["playback", "播控"],
                ["queue", "队列"],
                ["library", "曲库"]
              ] as const
            ).map(([key, label]) => {
              const active = member.permissions[key];
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onTogglePermission(key)}
                  className="rounded-md px-2 py-1 text-xs font-medium transition-colors duration-250 ease-out cursor-pointer"
                  style={{
                    border: "0.5px solid var(--surface-border)",
                    backgroundColor: active ? "var(--accent-subtle)" : "transparent",
                    color: active ? "var(--accent-muted)" : "var(--foreground-muted)"
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={onKick}
            className="rounded-md px-2 py-1 text-xs font-medium transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer"
            style={{ color: "var(--red-11)" }}
          >
            移出
          </button>
        </div>
      ) : null}
    </div>
  );
}
