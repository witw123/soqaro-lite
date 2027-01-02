import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { SyncMember, SyncMemberPermissions } from "@soqaro/sync-room";

const PERMISSION_ITEMS: ReadonlyArray<[keyof SyncMemberPermissions, string]> = [
  ["playback", "播控"],
  ["queue", "队列"],
  ["library", "曲库"]
];

export function SyncRoomMembers({
  members,
  selfMemberId,
  isHost,
  onUpdatePermissions,
  onKick
}: {
  members: SyncMember[];
  selfMemberId: string | null;
  isHost: boolean;
  onUpdatePermissions: (memberId: string, permissions: SyncMemberPermissions) => void;
  onKick: (memberId: string) => void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (members.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-foreground-muted">
        暂无房间成员
      </div>
    );
  }

  return (
    <ul className="divide-y divide-surface-border/50">
      {members.map((member) => {
        const isSelf = member.id === selfMemberId;
        const canManage = isHost && member.role !== "host" && !isSelf;
        const expanded = canManage && expandedId === member.id;

        return (
          <li key={member.id}>
            <div className="flex items-center justify-between gap-2.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-surface-border bg-surface text-xs font-medium text-foreground">
                  {member.nickname.slice(0, 1).toUpperCase()}
                  <span
                    className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-background"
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
                  onClick={() => setExpandedId((cur) => (cur === member.id ? null : member.id))}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
                >
                  <ChevronDown
                    size={14}
                    aria-hidden="true"
                    className={`transition-transform duration-250 ease-out ${
                      expanded ? "rotate-180" : ""
                    }`}
                  />
                </button>
              ) : null}
            </div>

            {expanded ? (
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-surface-border bg-surface/40 px-2.5 py-2">
                <div className="flex items-center gap-1">
                  {PERMISSION_ITEMS.map(([key, label]) => {
                    const active = member.permissions[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          onUpdatePermissions(member.id, {
                            ...member.permissions,
                            [key]: !active
                          })
                        }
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
                  onClick={() => onKick(member.id)}
                  className="rounded-md px-2 py-1 text-xs font-medium transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer"
                  style={{ color: "var(--red-11)" }}
                >
                  移出
                </button>
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
