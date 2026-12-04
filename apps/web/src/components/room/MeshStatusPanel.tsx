"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import type {
  PeerDiagnosticsSnapshot,
  PeerRecentEvent,
  RoomMember,
  RoomSnapshot
} from "@soqaro/shared";
import { Button } from "@/components/ui/button";
import {
  fetchLiteRoomDiagnostics,
  type LiteMemberDiagnosticReport,
  type LiteRoomDiagnosticsResponse
} from "@/lib/network/room-media-http";
import { dedupeRoomMembers } from "./member-data";
import {
  isMemberCurrentSource,
  type LocalMemberPanelState
} from "./MembersPanel";

type MeshStatusPanelProps = {
  roomId: string;
  currentTrackId: string | null;
  members: RoomMember[];
  activeSessionId: string | null;
  peerDiagnostics: PeerDiagnosticsSnapshot[];
  localMemberState: LocalMemberPanelState | null;
  playbackStatus: RoomSnapshot["room"]["playback"]["status"];
  sourceSessionId: string | null;
  sourcePeerId: string | null;
  recentEvents: PeerRecentEvent[];
  iceConfigSource: string;
  iceConfigStatus: string;
  onVisibilityChange?: (open: boolean) => void;
};

type Tone = "neutral" | "accent" | "success" | "warning" | "danger";

function formatTimestamp(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleString("zh-CN", { hour12: false });
}

function formatBytes(bytes: number | null | undefined) {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) {
    return "暂无";
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.round(bytes / 1024)} KB`;
}

function formatPresence(member: RoomMember) {
  if (member.presenceState === "online") return "在线";
  if (member.presenceState === "reconnecting") return "重连中";
  return "离线";
}

function formatAudioPath(path: string | null | undefined) {
  switch (path) {
    case "http-stream":
      return "HTTP 音频流";
    case "local-file":
      return "本机文件";
    case "local-segmented":
      return "本机分段";
    case "broadcast-segmented":
      return "本机播放源";
    case "remote-stream":
      return "等待音频流";
    default:
      return "待机";
  }
}

function resolveMemberPlaybackLabel(input: {
  member: RoomMember;
  isLocal: boolean;
  playbackStatus: RoomSnapshot["room"]["playback"]["status"];
  localMemberState: LocalMemberPanelState | null;
  report: LiteMemberDiagnosticReport | undefined;
}): { label: string; tone: Tone; badge: string } {
  if (input.member.presenceState === "offline") {
    return { label: "离线", tone: "neutral", badge: "离线" };
  }
  if (input.member.presenceState === "reconnecting") {
    return { label: "连接重连中", tone: "warning", badge: "重连中" };
  }
  if (input.playbackStatus !== "playing") {
    return { label: "待机", tone: "neutral", badge: "待机" };
  }

  const state = input.report?.playbackState;
  if (state === "live" || (input.isLocal && input.localMemberState?.audible === true)) {
    return { label: "正常出声", tone: "success", badge: "正常" };
  }
  if (state === "awaiting-unlock") {
    return { label: "等待点击解锁声音", tone: "warning", badge: "待解锁" };
  }
  if (state === "buffering") {
    return { label: "缓冲中", tone: "accent", badge: "缓冲中" };
  }
  if (state === "paused") {
    return { label: "已暂停", tone: "neutral", badge: "已暂停" };
  }
  if (state === "unavailable") {
    return { label: "音频不可用", tone: "danger", badge: "异常" };
  }
  if (input.isLocal && input.localMemberState?.playbackStatus.label) {
    return {
      label: input.localMemberState.playbackStatus.label,
      tone: input.localMemberState.playbackStatus.tone,
      badge: input.localMemberState.audible ? "正常" : "同步中"
    };
  }
  return { label: "等待状态上报", tone: "neutral", badge: "同步中" };
}

function getToneTextClass(tone: Tone) {
  if (tone === "success") return "text-emerald-300";
  if (tone === "danger") return "text-red-300";
  if (tone === "warning") return "text-amber-300";
  if (tone === "accent") return "text-accent";
  return "text-foreground-muted";
}

function getToneBadgeClass(tone: Tone) {
  if (tone === "success") return "border-emerald-500/25 bg-emerald-500/10 text-emerald-300";
  if (tone === "danger") return "border-red-500/25 bg-red-500/10 text-red-300";
  if (tone === "warning") return "border-amber-500/25 bg-amber-500/10 text-amber-300";
  if (tone === "accent") return "border-accent/25 bg-accent/10 text-accent";
  return "border-surface-border bg-background/60 text-foreground-muted";
}

function getEventClass(level: "info" | "warning" | "error") {
  if (level === "error") return "border-red-500/20 bg-red-500/10";
  if (level === "warning") return "border-amber-500/20 bg-amber-500/10";
  return "border-surface-border bg-black/20";
}

function DiagnosticMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-h-[2.75rem] min-w-0 flex-col justify-center px-3 py-1.5 first:border-r-[0.5px] first:border-surface-border sm:px-3.5">
      <span className="text-xs text-foreground-muted">{label}</span>
      <strong className="mt-1 truncate text-xs font-semibold text-foreground">{value}</strong>
    </div>
  );
}

function MemberDiagnosticCard({
  member,
  activeSessionId,
  localMemberState,
  playbackStatus,
  sourceSessionId,
  sourcePeerId,
  report
}: {
  member: RoomMember;
  activeSessionId: string | null;
  localMemberState: LocalMemberPanelState | null;
  playbackStatus: RoomSnapshot["room"]["playback"]["status"];
  sourceSessionId: string | null;
  sourcePeerId: string | null;
  report: LiteMemberDiagnosticReport | undefined;
}) {
  const isLocal = member.id === activeSessionId;
  const isCurrentSource = isMemberCurrentSource({
    member,
    sourceSessionId,
    sourcePeerId
  });
  const playback = resolveMemberPlaybackLabel({
    member,
    isLocal,
    playbackStatus,
    localMemberState,
    report
  });
  const memberLabel = `${member.nickname} (${member.role === "host" ? "房主" : "成员"})`;
  const audioPathLabel = formatAudioPath(
    report?.audioPath ?? (isLocal ? localMemberState?.playbackPath : null)
  );
  const driftValue = isCurrentSource
    ? "本机基准"
    : typeof report?.driftMs === "number"
      ? `${report.driftMs >= 0 ? "+" : ""}${report.driftMs} ms`
      : "暂无";
  const bufferOrStreamValue = typeof report?.bufferedSec === "number"
    ? `已缓冲 ${report.bufferedSec.toFixed(1)} s`
    : report && report.rangeRequests > 0
      ? `HTTP Range ${report.rangeRequests} 次`
      : isCurrentSource
        ? "本机直出"
        : "暂无";

  return (
    <div className="rounded-lg border-[0.5px] border-surface-border bg-background/25 px-3 py-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <strong className="block truncate text-xs text-foreground">{memberLabel}</strong>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
            <span className={getToneTextClass(playback.tone)}>播放：{playback.label}</span>
            <span className="text-foreground-muted">在线：{formatPresence(member)}</span>
            <span className="text-foreground-muted">通路：{audioPathLabel}</span>
          </p>
        </div>
        <span className={`min-w-[3.5rem] shrink-0 rounded-full border-[0.5px] px-2 py-0.5 text-center text-xs ${getToneBadgeClass(playback.tone)}`}>
          {playback.badge}
        </span>
      </div>

      <div className="mt-2 grid grid-cols-2 border-y-[0.5px] border-surface-border">
        <DiagnosticMetric label="同步偏差" value={driftValue} />
        <DiagnosticMetric label="缓冲与拉流" value={bufferOrStreamValue} />
      </div>

      {report?.lastError ? (
        <p className="mt-1.5 text-xs text-red-300">{report.lastError}</p>
      ) : null}
    </div>
  );
}

function MeshStatusPanelBase({
  roomId,
  currentTrackId,
  members,
  activeSessionId,
  localMemberState,
  playbackStatus,
  sourceSessionId,
  sourcePeerId,
  onVisibilityChange
}: MeshStatusPanelProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [diagnostics, setDiagnostics] = useState<LiteRoomDiagnosticsResponse | null>(null);

  useEffect(() => onVisibilityChange?.(isOpen), [isOpen, onVisibilityChange]);
  useEffect(() => () => onVisibilityChange?.(false), [onVisibilityChange]);

  useEffect(() => {
    if (!isOpen || !roomId) {
      return;
    }
    let cancelled = false;
    const load = async () => {
      const next = await fetchLiteRoomDiagnostics(roomId, currentTrackId);
      if (!cancelled && next) {
        setDiagnostics(next);
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 2_500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [currentTrackId, isOpen, roomId]);

  const memberOrderRef = useRef(new Map<string, number>());
  const normalizedMembers = useMemo(() => {
    const nextMembers = dedupeRoomMembers(members);
    let nextOrder = memberOrderRef.current.size;
    for (const member of nextMembers) {
      if (!memberOrderRef.current.has(member.id)) {
        memberOrderRef.current.set(member.id, nextOrder);
        nextOrder += 1;
      }
    }
    return [...nextMembers].sort(
      (left, right) =>
        (memberOrderRef.current.get(left.id) ?? Number.MAX_SAFE_INTEGER) -
        (memberOrderRef.current.get(right.id) ?? Number.MAX_SAFE_INTEGER)
    );
  }, [members]);

  const reportByUserId = useMemo(
    () => new Map((diagnostics?.members ?? []).map((item) => [item.userId, item] as const)),
    [diagnostics?.members]
  );

  const mediaCacheStatus = !currentTrackId
    ? "无播放曲目"
    : diagnostics?.currentTrackMedia.cached
      ? `已缓存 (${formatBytes(diagnostics.currentTrackMedia.sizeBytes)}, ${diagnostics.currentTrackMedia.contentType ?? "audio"})`
      : "等待房主上传";

  const recentEvents = diagnostics?.recentEvents ?? [];

  return (
    <section className="flex w-full flex-col gap-3 border-t-[0.5px] border-surface-border pt-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-foreground">连接诊断</h2>
          <p className="mt-1 text-xs text-foreground-muted">
            {normalizedMembers.length} 位成员 / 本地 HTTP 音频流
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="min-h-11 px-3 py-2 text-xs"
          onClick={() => setIsOpen((value) => !value)}
          aria-expanded={isOpen}
        >
          {isOpen ? "收起" : "查看详情"}
        </Button>
      </div>

      {isOpen ? (
        <div className="flex flex-col gap-3">
          <section className="border-t-[0.5px] border-surface-border pt-2">
            <h3 className="mb-1 text-xs font-semibold text-foreground-muted">本地服务传输</h3>
            <div className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs leading-4 text-foreground-muted sm:grid-cols-2">
              <span>音频通道：本地 HTTP Range 音频流</span>
              <span>同步通道：Socket.IO 实时同步</span>
              <span className="sm:col-span-2">当前曲目缓存：{mediaCacheStatus}</span>
            </div>
          </section>

          {normalizedMembers.length > 0 ? (
            <div className="flex flex-col gap-2">
              {normalizedMembers.map((member) => (
                <MemberDiagnosticCard
                  key={member.id}
                  member={member}
                  activeSessionId={activeSessionId}
                  localMemberState={localMemberState}
                  playbackStatus={playbackStatus}
                  sourceSessionId={sourceSessionId}
                  sourcePeerId={sourcePeerId}
                  report={reportByUserId.get(member.id)}
                />
              ))}
            </div>
          ) : (
            <p className="border-y-[0.5px] border-dashed border-surface-border px-4 py-6 text-center text-xs text-foreground-muted">
              当前没有可展示的成员状态。
            </p>
          )}

          {recentEvents.length > 0 ? (
            <details className="rounded-lg border-[0.5px] border-surface-border bg-background/25 px-3 py-2">
              <summary className="cursor-pointer list-none text-xs font-semibold text-foreground">
                最近事件 ({recentEvents.length})
              </summary>
              <div className="mt-2.5 flex flex-col gap-2">
                {recentEvents.map((event) => (
                  <div key={event.id} className={`rounded-lg border-[0.5px] px-3 py-2 text-xs ${getEventClass(event.level)}`}>
                    <span className="text-foreground-muted">{formatTimestamp(event.timestamp)}</span>
                    <p className="mt-1 text-foreground">{event.summary}</p>
                  </div>
                ))}
              </div>
            </details>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export const MeshStatusPanel = memo(MeshStatusPanelBase);
