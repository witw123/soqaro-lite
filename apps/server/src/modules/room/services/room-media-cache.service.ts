import { Injectable } from "@nestjs/common";

export type ResolvedUpstreamTrack = {
  provider: "bilibili" | "netease" | "qqmusic";
  providerTrackId: string;
  url: string;
  mimeType: string;
  requiresReferer: boolean;
  proxyStreamUrl: string | null;
  resolvedAt: string;
};

export type LiteMemberReport = {
  userId: string;
  trackId: string | null;
  playbackState: string;
  audioPath: string;
  driftMs: number | null;
  playbackRate: number | null;
  bufferedSec: number | null;
  lastError: string | null;
  updatedAt: string;
};

export type LiteDiagnosticEvent = {
  id: string;
  timestamp: string;
  level: "info" | "warning" | "error";
  summary: string;
};

type CachedUpstreamEntry = {
  data: ResolvedUpstreamTrack;
  expiresAtMs: number;
};

type RoomDiagnosticsState = {
  reports: Map<string, LiteMemberReport>;
  events: LiteDiagnosticEvent[];
};

const upstreamCacheTtlMs = 2 * 60 * 1000;
const maxDiagnosticEventsPerRoom = 20;

const providerNames: Record<ResolvedUpstreamTrack["provider"], string> = {
  bilibili: "哔哩哔哩",
  netease: "网易云音乐",
  qqmusic: "QQ 音乐"
};

@Injectable()
export class RoomMediaCacheService {
  private readonly upstreamCache = new Map<string, CachedUpstreamEntry>();
  private readonly roomDiagnostics = new Map<string, RoomDiagnosticsState>();
  private eventSeq = 1;

  private getOrCreateRoomState(roomId: string): RoomDiagnosticsState {
    let state = this.roomDiagnostics.get(roomId);
    if (!state) {
      state = {
        reports: new Map(),
        events: []
      };
      this.roomDiagnostics.set(roomId, state);
    }
    return state;
  }

  private pushEvent(
    roomId: string,
    level: LiteDiagnosticEvent["level"],
    summary: string
  ) {
    const state = this.getOrCreateRoomState(roomId);
    state.events.unshift({
      id: `lite-evt-${Date.now()}-${this.eventSeq++}`,
      timestamp: new Date().toISOString(),
      level,
      summary
    });
    if (state.events.length > maxDiagnosticEventsPerRoom) {
      state.events.length = maxDiagnosticEventsPerRoom;
    }
  }

  getCachedUpstream(roomId: string, trackId: string, quality = "default"): ResolvedUpstreamTrack | null {
    const key = `${roomId}:${trackId}:${quality}`;
    const entry = this.upstreamCache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAtMs) {
      this.upstreamCache.delete(key);
      return null;
    }
    return entry.data;
  }

  setCachedUpstream(
    roomId: string,
    trackId: string,
    data: ResolvedUpstreamTrack,
    quality = "default"
  ) {
    const key = `${roomId}:${trackId}:${quality}`;
    this.upstreamCache.set(key, {
      data,
      expiresAtMs: Date.now() + upstreamCacheTtlMs
    });
    const label = providerNames[data.provider] ?? data.provider;
    this.pushEvent(roomId, "info", `已解析上游直链（${label} / ${data.mimeType}）`);
  }

  invalidateCachedUpstream(roomId: string, trackId: string) {
    const prefix = `${roomId}:${trackId}:`;
    for (const key of this.upstreamCache.keys()) {
      if (key.startsWith(prefix)) {
        this.upstreamCache.delete(key);
      }
    }
  }

  recordMemberReport(roomId: string, report: Omit<LiteMemberReport, "updatedAt">) {
    const state = this.getOrCreateRoomState(roomId);
    const previous = state.reports.get(report.userId);
    state.reports.set(report.userId, {
      ...report,
      updatedAt: new Date().toISOString()
    });
    if (report.lastError && report.lastError !== previous?.lastError) {
      this.pushEvent(roomId, "warning", `成员播放提示：${report.lastError}`);
    }
  }

  getRoomDiagnostics(roomId: string, trackId: string | null) {
    const state = this.roomDiagnostics.get(roomId);
    const upstream = trackId ? this.getCachedUpstream(roomId, trackId) : null;
    const members = state ? [...state.reports.values()] : [];

    return {
      mode: "upstream-direct" as const,
      serverTime: new Date().toISOString(),
      roomId,
      currentTrackId: trackId,
      currentTrackUpstream: {
        resolved: Boolean(upstream),
        provider: upstream?.provider ?? null,
        mimeType: upstream?.mimeType ?? null,
        requiresReferer: upstream?.requiresReferer ?? false,
        resolvedAt: upstream?.resolvedAt ?? null
      },
      members,
      recentEvents: state?.events.slice(0, 12) ?? []
    };
  }
}
