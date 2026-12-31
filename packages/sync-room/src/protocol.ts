import { z } from "zod";

export const SYNC_ROOM_PROTOCOL_VERSION = 1;
export const SYNC_ROOM_MDNS_SERVICE_TYPE = "_soqaro-sync._tcp.local.";

export const syncTrackSourceTypeSchema = z.enum([
  "bilibili",
  "netease",
  "qqmusic",
  "local",
  "custom"
]);
export type SyncTrackSourceType = z.infer<typeof syncTrackSourceTypeSchema>;

export const syncTrackSourceRefSchema = z.object({
  provider: syncTrackSourceTypeSchema,
  trackId: z.string().trim().min(1).max(512)
});
export type SyncTrackSourceRef = z.infer<typeof syncTrackSourceRefSchema>;

export const syncTrackSchema = z.object({
  id: z.string().trim().min(1).max(160),
  title: z.string().trim().min(1).max(240),
  artist: z.string().trim().min(1).max(240),
  album: z.string().trim().max(240).nullable().optional(),
  durationMs: z.number().int().nonnegative(),
  artworkUrl: z.string().max(4096).nullable().optional(),
  sourceType: syncTrackSourceTypeSchema,
  sourceRef: syncTrackSourceRefSchema,
  lyrics: z.string().max(100_000).nullable().optional(),
  translatedLyrics: z.string().max(100_000).nullable().optional(),
  romanizedLyrics: z.string().max(100_000).nullable().optional(),
  addedBy: z.string().max(80).optional()
});
export type SyncTrack = z.infer<typeof syncTrackSchema>;

export const syncPlaybackModeSchema = z.enum(["sequence", "shuffle", "single"]);
export type SyncPlaybackMode = z.infer<typeof syncPlaybackModeSchema>;

export const syncPlaybackStatusSchema = z.enum(["idle", "playing", "paused"]);
export type SyncPlaybackStatus = z.infer<typeof syncPlaybackStatusSchema>;

export const syncMemberPermissionsSchema = z.object({
  playback: z.boolean(),
  queue: z.boolean(),
  library: z.boolean()
});
export type SyncMemberPermissions = z.infer<typeof syncMemberPermissionsSchema>;

export const DEFAULT_MEMBER_PERMISSIONS: SyncMemberPermissions = {
  playback: true,
  queue: true,
  library: true
};

export const syncMemberSchema = z.object({
  id: z.string().min(1),
  nickname: z.string().min(1).max(80),
  role: z.enum(["host", "member"]),
  online: z.boolean(),
  joinedAtMs: z.number().int().nonnegative(),
  permissions: syncMemberPermissionsSchema
});
export type SyncMember = z.infer<typeof syncMemberSchema>;

export const syncQueueItemSchema = z.object({
  id: z.string().min(1),
  trackId: z.string().min(1),
  requestedBy: z.string().max(80),
  requestedById: z.string().min(1),
  createdAtMs: z.number().int().nonnegative()
});
export type SyncQueueItem = z.infer<typeof syncQueueItemSchema>;

export const syncPlaybackClockSchema = z.object({
  status: syncPlaybackStatusSchema,
  trackId: z.string().nullable(),
  queueItemId: z.string().nullable(),
  positionMs: z.number().int().nonnegative(),
  anchorServerMs: z.number().int().nonnegative(),
  mode: syncPlaybackModeSchema,
  revision: z.number().int().nonnegative(),
  mediaEpoch: z.number().int().nonnegative()
});
export type SyncPlaybackClock = z.infer<typeof syncPlaybackClockSchema>;

export const syncRoomSnapshotSchema = z.object({
  protocolVersion: z.number().int().positive(),
  roomId: z.string().min(1),
  roomName: z.string().min(1).max(120),
  joinCode: z.string().min(1).max(16),
  hostId: z.string().min(1),
  hostUrls: z.array(z.string()),
  revision: z.number().int().nonnegative(),
  serverTimeMs: z.number().int().nonnegative(),
  newMemberPermissions: syncMemberPermissionsSchema,
  members: z.array(syncMemberSchema),
  tracks: z.array(syncTrackSchema),
  queue: z.array(syncQueueItemSchema),
  playback: syncPlaybackClockSchema
});
export type SyncRoomSnapshot = z.infer<typeof syncRoomSnapshotSchema>;

export interface DiscoveredSyncHost {
  id: string;
  roomName: string;
  joinCode: string;
  host: string;
  port: number;
  url: string;
  memberCount: number;
  nowPlaying?: string | null;
}

export interface SyncHostInfo {
  roomId: string;
  roomName: string;
  joinCode: string;
  port: number;
  localUrl: string;
  lanUrls: string[];
  wsLocalUrl: string;
}

export type SyncPlaybackAction = "play" | "pause" | "seek" | "next" | "prev" | "set-mode";

export type SyncClientMessage =
  | {
      type: "hello";
      protocolVersion: number;
      clientId: string;
      nickname: string;
      joinCode?: string;
      hostSecret?: string;
    }
  | {
      type: "clock.ping";
      clientSentMs: number;
    }
  | {
      type: "playback.command";
      action: SyncPlaybackAction;
      trackId?: string;
      queueItemId?: string;
      positionMs?: number;
      mode?: SyncPlaybackMode;
      expectedRevision?: number;
    }
  | {
      type: "library.upsert";
      tracks: SyncTrack[];
    }
  | {
      type: "library.remove";
      trackIds: string[];
    }
  | {
      type: "queue.add";
      trackIds: string[];
    }
  | {
      type: "queue.remove";
      queueItemIds: string[];
    }
  | {
      type: "queue.reorder";
      queueItemIds: string[];
    }
  | {
      type: "queue.clear";
    }
  | {
      type: "room.update";
      roomName?: string;
      newMemberPermissions?: SyncMemberPermissions;
    }
  | {
      type: "member.permissions";
      memberId: string;
      permissions: SyncMemberPermissions;
    }
  | {
      type: "member.kick";
      memberId: string;
    };

export type SyncServerMessage =
  | {
      type: "welcome";
      memberId: string;
      snapshot: SyncRoomSnapshot;
    }
  | {
      type: "snapshot";
      snapshot: SyncRoomSnapshot;
    }
  | {
      type: "clock.pong";
      clientSentMs: number;
      serverReceivedMs: number;
      serverSentMs: number;
    }
  | {
      type: "error";
      code: string;
      message: string;
    }
  | {
      type: "kicked";
      reason: string;
    };

export function normalizeRoomHttpUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  const withScheme = /^https?:\/\//i.test(trimmed) || /^wss?:\/\//i.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol === "ws:") url.protocol = "http:";
    if (url.protocol === "wss:") url.protocol = "https:";
    url.pathname = "";
    url.search = "";
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return trimmed.replace(/\/$/, "");
  }
}

export function toRoomWebSocketUrl(httpOrWsUrl: string): string {
  const base = normalizeRoomHttpUrl(httpOrWsUrl);
  if (!base) return "";
  const url = new URL(base);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/ws/sync-room";
  url.search = "";
  url.hash = "";
  return url.toString();
}

export function hasSyncPermission(
  snapshot: SyncRoomSnapshot | null,
  memberId: string | null,
  permission: keyof SyncMemberPermissions
): boolean {
  if (!snapshot || !memberId) return false;
  if (snapshot.hostId === memberId) return true;
  const member = snapshot.members.find((m) => m.id === memberId);
  if (!member) return false;
  if (member.role === "host") return true;
  return Boolean(member.permissions[permission]);
}
