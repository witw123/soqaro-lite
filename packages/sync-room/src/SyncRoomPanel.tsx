import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  Check,
  Copy,
  LogOut,
  Radio,
  RefreshCw,
  Shield,
  Users,
  Wifi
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

export function SyncRoomPanel({
  sync,
  nickname,
  onNicknameChange,
  canHost = true,
  initialTracksProvider,
  className = ""
}: SyncRoomPanelProps) {
  const [roomNameInput, setRoomNameInput] = useState("一起听房间");
  const [joinUrlInput, setJoinUrlInput] = useState("");
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);

  const { state, hostInfo, isHosting, isBusy, discoveredHosts, isDiscovering, syncError } = sync;
  const snapshot = state.snapshot;
  const isConnected = state.connectionState === "connected" && Boolean(snapshot);
  const isHostMember = Boolean(snapshot && state.memberId && snapshot.hostId === state.memberId);

  useEffect(() => {
    if (!isConnected) {
      void sync.refreshDiscovery();
    }
  }, [isConnected, sync.refreshDiscovery]);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedTarget(key);
      window.setTimeout(() => setCopiedTarget((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      // Clipboard may be unavailable in non-secure origins.
    }
  };

  if (isConnected && snapshot) {
    const primaryShareUrl =
      hostInfo?.lanUrls[0] ??
      snapshot.hostUrls[0] ??
      state.serverHttpUrl ??
      "";
    const onlineMembers = snapshot.members.filter((m) => m.online);

    return (
      <section className={`flex flex-col gap-4 ${className}`}>
        <div
          className="rounded-xl p-4 flex flex-col gap-3"
          style={{
            border: "0.5px solid var(--surface-border, var(--slate-6))",
            backgroundColor: "var(--surface, var(--slate-2))"
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: "var(--green-9, #30a46c)" }}
              />
              <h2 className="text-base font-semibold truncate">{snapshot.roomName}</h2>
              <span
                className="rounded-md px-2 py-0.5 text-xs font-mono"
                style={{
                  border: "0.5px solid var(--surface-border, var(--slate-6))",
                  color: "var(--foreground-muted, var(--slate-11))"
                }}
              >
                {snapshot.joinCode}
              </span>
            </div>
            <button
              type="button"
              disabled={isBusy}
              onClick={sync.leaveRoom}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors duration-[250ms] ease-out"
              style={{
                border: "0.5px solid var(--red-7, #eb8e90)",
                color: "var(--red-11, #ce2c31)"
              }}
            >
              <LogOut size={14} />
              <span>{isHosting ? "关闭一起听" : "退出一起听"}</span>
            </button>
          </div>

          <div
            className="flex flex-wrap items-center gap-3 text-xs"
            style={{ color: "var(--foreground-muted, var(--slate-11))" }}
          >
            <span>在线 {onlineMembers.length} 人</span>
            <span>共享曲库 {snapshot.tracks.length} 首</span>
            <span>队列 {snapshot.queue.length} 首</span>
            {state.rttMs !== null ? <span>延迟 {Math.round(state.rttMs)} ms</span> : null}
            {sync.driftMs !== null ? <span>同步偏差 {sync.driftMs} ms</span> : null}
          </div>

          {primaryShareUrl ? (
            <div
              className="grid gap-3 pt-3 sm:grid-cols-[1fr_auto] items-center"
              style={{ borderTop: "0.5px solid var(--surface-border, var(--slate-6))" }}
            >
              <div className="flex flex-col gap-2 min-w-0">
                <div className="text-xs font-medium">局域网加入地址</div>
                <div className="flex items-center gap-2 min-w-0">
                  <code
                    className="flex-1 truncate rounded-lg px-2.5 py-1.5 text-xs font-mono"
                    style={{
                      border: "0.5px solid var(--surface-border, var(--slate-6))",
                      backgroundColor: "var(--background, var(--slate-1))"
                    }}
                  >
                    {primaryShareUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopy("url", primaryShareUrl)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium cursor-pointer transition-colors duration-[250ms] ease-out shrink-0"
                    style={{
                      border: "0.5px solid var(--surface-border, var(--slate-6))"
                    }}
                  >
                    {copiedTarget === "url" ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copiedTarget === "url" ? "已复制" : "复制"}</span>
                  </button>
                </div>
                {hostInfo && hostInfo.lanUrls.length > 1 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {hostInfo.lanUrls.slice(1).map((altUrl) => (
                      <button
                        key={altUrl}
                        type="button"
                        onClick={() => void handleCopy(altUrl, altUrl)}
                        className="rounded-md px-2 py-0.5 text-xs font-mono cursor-pointer"
                        style={{
                          border: "0.5px solid var(--surface-border, var(--slate-6))",
                          color: "var(--foreground-muted, var(--slate-11))"
                        }}
                      >
                        {copiedTarget === altUrl ? "已复制" : altUrl}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
              <div
                className="flex flex-col items-center gap-1.5 rounded-lg p-2 shrink-0 justify-self-start sm:justify-self-end"
                style={{
                  backgroundColor: "#ffffff",
                  border: "0.5px solid var(--surface-border, var(--slate-6))"
                }}
                title="手机扫码直接加入一起听"
              >
                <QRCodeSVG value={primaryShareUrl} size={96} level="M" />
              </div>
            </div>
          ) : null}
        </div>

        <div
          className="rounded-xl p-4 flex flex-col gap-3"
          style={{
            border: "0.5px solid var(--surface-border, var(--slate-6))",
            backgroundColor: "var(--surface, var(--slate-2))"
          }}
        >
          <div className="flex items-center gap-2 text-sm font-medium">
            <Users size={15} />
            <span>房间成员</span>
          </div>
          <div className="flex flex-col divide-y" style={{ borderColor: "var(--surface-border, var(--slate-6))" }}>
            {snapshot.members.map((member) => (
              <MemberRow
                key={member.id}
                member={member}
                isSelf={member.id === state.memberId}
                canManage={isHostMember && member.role !== "host"}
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

        {sync.autoplayBlocked ? (
          <div
            className="flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs"
            style={{
              border: "0.5px solid var(--amber-7, #ab6400)",
              backgroundColor: "var(--amber-3, rgba(245, 158, 11, 0.12))"
            }}
          >
            <span>浏览器限制了自动播放，请点击恢复同步声音。</span>
            <button
              type="button"
              onClick={() => void sync.unlockAudio()}
              className="rounded-lg px-3 py-1.5 font-medium cursor-pointer"
              style={{
                backgroundColor: "var(--accent, var(--blue-9))",
                color: "#ffffff"
              }}
            >
              开始同步播放
            </button>
          </div>
        ) : null}

        {syncError ? (
          <p className="text-xs" style={{ color: "var(--red-11, #ce2c31)" }} role="alert">
            {syncError}
          </p>
        ) : null}
      </section>
    );
  }

  return (
    <section className={`flex flex-col gap-4 ${className}`}>
      {onNicknameChange ? (
        <div
          className="rounded-xl p-4 flex items-center justify-between gap-3"
          style={{
            border: "0.5px solid var(--surface-border, var(--slate-6))",
            backgroundColor: "var(--surface, var(--slate-2))"
          }}
        >
          <label htmlFor="sync-room-nickname" className="text-sm font-medium shrink-0">
            我的昵称
          </label>
          <input
            id="sync-room-nickname"
            value={nickname}
            maxLength={32}
            onChange={(e) => onNicknameChange(e.target.value)}
            placeholder="输入昵称"
            className="h-8 w-48 rounded-lg px-2.5 text-xs outline-none"
            style={{
              border: "0.5px solid var(--surface-border, var(--slate-6))",
              backgroundColor: "var(--background, var(--slate-1))"
            }}
          />
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        {canHost ? (
          <div
            className="rounded-xl p-4 flex flex-col gap-3"
            style={{
              border: "0.5px solid var(--surface-border, var(--slate-6))",
              backgroundColor: "var(--surface, var(--slate-2))"
            }}
          >
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Radio size={15} />
              <span>发起一起听</span>
            </div>
            <input
              value={roomNameInput}
              maxLength={60}
              onChange={(e) => setRoomNameInput(e.target.value)}
              placeholder="房间名称"
              className="h-9 rounded-lg px-3 text-xs outline-none"
              style={{
                border: "0.5px solid var(--surface-border, var(--slate-6))",
                backgroundColor: "var(--background, var(--slate-1))"
              }}
            />
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void sync.startHosting(roomNameInput, initialTracksProvider?.())}
              className="h-9 rounded-lg px-4 text-xs font-medium cursor-pointer transition-colors duration-[250ms] ease-out disabled:opacity-50"
              style={{
                backgroundColor: "var(--accent, var(--blue-9))",
                color: "#ffffff"
              }}
            >
              {isBusy ? "正在启动…" : "开启局域网一起听"}
            </button>
          </div>
        ) : null}

        <div
          className="rounded-xl p-4 flex flex-col gap-3"
          style={{
            border: "0.5px solid var(--surface-border, var(--slate-6))",
            backgroundColor: "var(--surface, var(--slate-2))"
          }}
        >
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Wifi size={15} />
            <span>加入局域网房间</span>
          </div>
          <input
            value={joinUrlInput}
            onChange={(e) => setJoinUrlInput(e.target.value)}
            placeholder="输入房主地址，例如 192.168.1.10:17890"
            className="h-9 rounded-lg px-3 text-xs outline-none"
            style={{
              border: "0.5px solid var(--surface-border, var(--slate-6))",
              backgroundColor: "var(--background, var(--slate-1))"
            }}
          />
          <div className="flex items-center gap-2">
            <input
              value={joinCodeInput}
              maxLength={12}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              placeholder="房间码（可选）"
              className="h-9 flex-1 rounded-lg px-3 text-xs font-mono outline-none"
              style={{
                border: "0.5px solid var(--surface-border, var(--slate-6))",
                backgroundColor: "var(--background, var(--slate-1))"
              }}
            />
            <button
              type="button"
              disabled={!joinUrlInput.trim() || state.connectionState === "connecting"}
              onClick={() => sync.joinRoom(joinUrlInput, joinCodeInput || undefined)}
              className="h-9 rounded-lg px-4 text-xs font-medium cursor-pointer transition-colors duration-[250ms] ease-out disabled:opacity-50"
              style={{
                backgroundColor: "var(--accent, var(--blue-9))",
                color: "#ffffff"
              }}
            >
              {state.connectionState === "connecting" ? "连接中…" : "加入"}
            </button>
          </div>
        </div>
      </div>

      <div
        className="rounded-xl p-4 flex flex-col gap-3"
        style={{
          border: "0.5px solid var(--surface-border, var(--slate-6))",
          backgroundColor: "var(--surface, var(--slate-2))"
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium">局域网自动发现</span>
          <button
            type="button"
            disabled={isDiscovering}
            onClick={() => void sync.refreshDiscovery()}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs cursor-pointer transition-colors duration-[250ms] ease-out"
            style={{
              border: "0.5px solid var(--surface-border, var(--slate-6))",
              color: "var(--foreground-muted, var(--slate-11))"
            }}
          >
            <RefreshCw size={12} className={isDiscovering ? "animate-spin" : ""} />
            <span>{isDiscovering ? "扫描中" : "刷新"}</span>
          </button>
        </div>

        {discoveredHosts.length === 0 ? (
          <div className="py-4 text-center text-xs" style={{ color: "var(--foreground-muted, var(--slate-11))" }}>
            {isDiscovering ? "正在搜索局域网内的房间…" : "暂未发现附近的一起听房间"}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {discoveredHosts.map((host) => (
              <div
                key={host.id}
                className="flex items-center justify-between gap-3 rounded-lg px-3 py-2"
                style={{
                  border: "0.5px solid var(--surface-border, var(--slate-6))",
                  backgroundColor: "var(--background, var(--slate-1))"
                }}
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium">{host.roomName}</div>
                  <div
                    className="truncate text-xs font-mono"
                    style={{ color: "var(--foreground-muted, var(--slate-11))" }}
                  >
                    {host.host}:{host.port} ({host.memberCount} 人在线)
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => sync.joinRoom(host.url, host.joinCode)}
                  className="shrink-0 rounded-lg px-3 py-1 text-xs font-medium cursor-pointer"
                  style={{
                    backgroundColor: "var(--accent, var(--blue-9))",
                    color: "#ffffff"
                  }}
                >
                  加入
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {syncError ? (
        <p className="text-xs" style={{ color: "var(--red-11, #ce2c31)" }} role="alert">
          {syncError}
        </p>
      ) : null}
    </section>
  );
}

function MemberRow({
  member,
  isSelf,
  canManage,
  onTogglePermission,
  onKick
}: {
  member: SyncMember;
  isSelf: boolean;
  canManage: boolean;
  onTogglePermission: (perm: keyof SyncMember["permissions"]) => void;
  onKick: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
      <div className="flex items-center gap-2 min-w-0">
        <span
          className="h-1.5 w-1.5 rounded-full shrink-0"
          style={{
            backgroundColor: member.online
              ? "var(--green-9, #30a46c)"
              : "var(--slate-8, #889096)"
          }}
        />
        <span className="truncate font-medium">
          {member.nickname}
          {isSelf ? "（我）" : ""}
        </span>
        {member.role === "host" ? (
          <span
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs"
            style={{
              backgroundColor: "var(--blue-3, rgba(0, 112, 243, 0.14))",
              color: "var(--blue-11, #3b82f6)"
            }}
          >
            <Shield size={11} />
            房主
          </span>
        ) : null}
      </div>

      {canManage ? (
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
                onClick={() => onTogglePermission(key)}
                className="rounded px-2 py-0.5 text-xs cursor-pointer transition-colors duration-[250ms] ease-out"
                style={{
                  border: "0.5px solid var(--surface-border, var(--slate-6))",
                  backgroundColor: active ? "var(--blue-3, rgba(0, 112, 243, 0.14))" : "transparent",
                  color: active ? "var(--blue-11, #3b82f6)" : "var(--foreground-muted, var(--slate-11))"
                }}
              >
                {label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={onKick}
            className="rounded px-2 py-0.5 text-xs cursor-pointer"
            style={{ color: "var(--red-11, #ce2c31)" }}
          >
            移出
          </button>
        </div>
      ) : null}
    </div>
  );
}
