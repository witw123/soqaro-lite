import { Body, Controller, Delete, Get, Headers, Ip, Logger, NotFoundException, Optional, Query, Patch, Param, Post, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import {
  batchDeleteTracksRequestSchema,
  createRoomRequestSchema,
  createRoomSongRequestSchema,
  joinRoomRequestSchema,
  joinRoomByCodeRequestSchema,
  insertRadioAutopilotNextTrackRequestSchema,
  registerTrackRequestSchema,
  registerTracksRequestSchema,
  reorderTracksRequestSchema,
  updateRoomMemberPermissionsRequestSchema,
  updateRadioAutopilotRequestSchema,
  updateRoomRequestSchema,
  type BatchDeleteTracksRequest,
  type Playlist,
  type RegisterTrackRequest,
  type RegisterTracksRequest,
  type RoomJoinResponse,
  type RoomMemberPermissions
} from "@soqaro/shared";
import { parseRequestBody } from "../../common/validation/zod-validation";
import { AbuseProtectionService } from "../../common/security/abuse-protection.service";
import { AuthService } from "../auth/auth.service";
import { PlaylistService } from "../playlist/playlist.service";
import { RoomService } from "./room.service";
import { RoomRealtimePublisher } from "./services/room-realtime.publisher";
import { RoomChatService } from "./services/room-chat.service";
import { RoomMediaCacheService, type ResolvedUpstreamTrack } from "./services/room-media-cache.service";
import { BilibiliService } from "../providers/bilibili/bilibili.service";
import type { BilibiliRequestedQuality } from "../providers/bilibili/bilibili-api.client";
import { NeteaseService } from "../providers/netease/netease.service";
import { neteaseQualitySchema, type NeteaseQuality } from "../providers/netease/netease.schemas";
import { QqMusicService } from "../providers/qqmusic/qqmusic.service";
import { qqMusicQualitySchema, type QqMusicQuality } from "../providers/qqmusic/qqmusic.schemas";

const VALID_BILIBILI_QUALITIES = new Set<BilibiliRequestedQuality>([
  "standard",
  "high",
  "exhigh",
  "lossless",
  "hires"
]);

@Controller("v1/rooms")
export class RoomController {
  private readonly logger = new Logger(RoomController.name);

  constructor(
    private readonly roomService: RoomService,
    private readonly roomRealtimePublisher: RoomRealtimePublisher,
    private readonly authService: AuthService,
    private readonly playlistService: PlaylistService,
    private readonly abuseProtection: AbuseProtectionService,
    private readonly roomChatService: RoomChatService,
    @Optional() private readonly roomMediaCache: RoomMediaCacheService = new RoomMediaCacheService(),
    @Optional() private readonly bilibiliService?: BilibiliService,
    @Optional() private readonly neteaseService?: NeteaseService,
    @Optional() private readonly qqMusicService?: QqMusicService
  ) {}

  private async getPlaylistsForRoom(roomId: string): Promise<Playlist[]> {
    try {
      return await this.playlistService.listPlaylistsForRoom(roomId);
    } catch {
      return [];
    }
  }

  private async getCurrentUserId(sessionToken?: string) {
    try {
      const session = await this.authService.getAuthSessionByTokenOrThrow(sessionToken);
      return session.userId;
    } catch (error) {
      throw new UnauthorizedException(error instanceof Error ? error.message : "Unauthorized.");
    }
  }

  @Post()
  async createRoom(
    @Headers("x-session-token") sessionToken: string | undefined,
    @Body()
    body: {
      visibility?: "private" | "public";
      roomType: import("@soqaro/shared").RoomType;
      name?: string;
      description?: string | null;
      password?: string;
      newMemberPermissions?: RoomMemberPermissions;
    },
    @Ip() ipAddress?: string
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    await this.abuseProtection?.enforce("room:create", [
      { name: "ip", value: ipAddress },
      { name: "user", value: userId }
    ], { limit: 10, windowMs: 60 * 60 * 1000 });
    const payload = parseRequestBody(createRoomRequestSchema, body);
    const metadata = {
      ...(payload.name !== undefined ? { name: payload.name } : {}),
      ...(payload.description !== undefined ? { description: payload.description } : {}),
      ...(payload.password !== undefined ? { password: payload.password } : {}),
      ...(payload.newMemberPermissions !== undefined
        ? { newMemberPermissions: payload.newMemberPermissions }
        : {}),
      roomType: payload.roomType
    };
    const snapshot = await this.roomService.createRoom(userId, payload.visibility ?? "public", metadata);
    const playlists = await this.getPlaylistsForRoom(snapshot.room.id);
    await this.roomRealtimePublisher.emitSnapshot(snapshot.room.id, playlists);
    return snapshot;
  }

  @Get()
  async listRooms(
    @Headers("x-session-token") sessionToken: string | undefined,
    @Ip() ipAddress?: string
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    await this.abuseProtection?.enforce("room:list", [
      { name: "ip", value: ipAddress },
      { name: "user", value: userId }
    ], { limit: 120, windowMs: 60 * 1000 });
    return this.roomService.listRoomDirectoryForSession(userId);
  }

  @Get("recent/active")
  async getRecentRoom(@Headers("x-session-token") sessionToken: string | undefined) {
    const userId = await this.getCurrentUserId(sessionToken);
    return this.roomService.getRecentRoomSnapshotForSession(userId);
  }

  @Get("recent")
  async listRecentRooms(@Headers("x-session-token") sessionToken: string | undefined) {
    const userId = await this.getCurrentUserId(sessionToken);
    return this.roomService.listRecentRoomSnapshotsForSession(userId);
  }

  @Get("activity")
  async listRoomActivity(@Headers("x-session-token") sessionToken: string | undefined) {
    const userId = await this.getCurrentUserId(sessionToken);
    return this.roomService.listRoomActivitiesForSession(userId);
  }

  @Get("owned")
  async listOwnedRooms(@Headers("x-session-token") sessionToken: string | undefined) {
    const userId = await this.getCurrentUserId(sessionToken);
    return this.roomService.listOwnedRoomSnapshotsForSession(userId);
  }

  @Get("stats")
  async getRoomStats(@Headers("x-session-token") sessionToken: string | undefined) {
    const userId = await this.getCurrentUserId(sessionToken);
    return this.roomService.getRoomStatsForSession(userId);
  }

  @Get(":roomId/chat")
  async listRadioChatHistory(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined,
    @Query("before") before?: string
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    if (!this.roomChatService) {
      throw new ServiceUnavailableException("聊天记录服务暂不可用。");
    }
    return this.roomChatService.listHistory(roomId, userId, before?.trim() || undefined);
  }

  @Delete(":roomId/chat/:messageId")
  async deleteRadioChatMessage(
    @Param("roomId") roomId: string,
    @Param("messageId") messageId: string,
    @Headers("x-session-token") sessionToken: string | undefined
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    if (!this.roomChatService) {
      throw new ServiceUnavailableException("聊天记录服务暂不可用。");
    }
    const result = await this.roomChatService.deleteMessage(roomId, userId, messageId);
    this.roomRealtimePublisher.emitChatDeleted(roomId, messageId);
    return result;
  }

  @Get(":roomId/recover")
  async recoverRoom(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    return this.roomService.getRecoverableRoomSnapshot(roomId, userId);
  }

  @Get(":roomId/sync")
  async syncRoom(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined,
    @Headers("x-room-revision") roomRevisionHeader?: string,
    @Query("since") sinceQuery?: string
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    const sinceRevision = Number.parseInt(roomRevisionHeader ?? sinceQuery ?? "0", 10);
    const playlists = await this.getPlaylistsForRoom(roomId);
    return this.roomService.syncRoom(
      roomId,
      userId,
      Number.isFinite(sinceRevision) ? sinceRevision : 0,
      playlists
    );
  }

  @Get(":roomId")
  async getRoom(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    const playlists = await this.getPlaylistsForRoom(roomId);
    return this.roomService.getAccessibleRoomSnapshot(roomId, playlists, userId);
  }

  @Post("join-by-code")
  async joinRoomByCode(
    @Headers("x-session-token") sessionToken: string | undefined,
    @Body() body: { joinCode: string; password?: string },
    @Ip() ipAddress?: string
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    await this.abuseProtection?.enforce("room:join", [
      { name: "ip", value: ipAddress },
      { name: "user", value: userId }
    ], { limit: 30, windowMs: 10 * 60 * 1000 });
    const payload = parseRequestBody(joinRoomByCodeRequestSchema, body);
    const room = await this.roomService.findRoomByJoinCode(payload.joinCode);
    const joinedRoom = payload.password !== undefined
      ? await this.roomService.joinRoom(room.id, userId, payload.password)
      : await this.roomService.joinRoom(room.id, userId);

    // Existing members still need the topology update, but generating the
    // full snapshot must not keep the joining client's HTTP request open.
    void Promise.resolve()
      .then(() => this.roomRealtimePublisher.emitTopologySnapshot(joinedRoom.id))
      .catch(() => undefined);

    return {
      roomId: joinedRoom.id,
      roomRevision: joinedRoom.roomRevision ?? 0,
      room: joinedRoom
    } satisfies RoomJoinResponse;
  }

  @Post(":roomId/join")
  async joinRoom(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined,
    @Body() body?: { password?: string },
    @Ip() ipAddress?: string
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    await this.abuseProtection?.enforce("room:join", [
      { name: "ip", value: ipAddress },
      { name: "user", value: userId }
    ], { limit: 30, windowMs: 10 * 60 * 1000 });
    const payload = parseRequestBody(joinRoomRequestSchema, body ?? {});
    if (payload.password !== undefined) {
      await this.roomService.joinRoom(roomId, userId, payload.password);
    } else {
      await this.roomService.joinRoom(roomId, userId);
    }
    return this.roomRealtimePublisher.emitTopologySnapshot(roomId);
  }

  @Patch(":roomId")
  async updateRoom(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined,
    @Body()
    body: {
      visibility: "private" | "public";
      name: string;
      description?: string | null;
      password?: string;
      newMemberPermissions?: RoomMemberPermissions;
    },
    @Ip() ipAddress?: string
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    await this.abuseProtection?.enforce("room:update", [
      { name: "ip", value: ipAddress },
      { name: "user", value: userId }
    ], { limit: 10, windowMs: 60 * 60 * 1000 });
    const payload = parseRequestBody(updateRoomRequestSchema, body);
    await this.roomService.updateRoom(roomId, userId, payload);
    const playlists = await this.getPlaylistsForRoom(roomId);
    return this.roomRealtimePublisher.emitSnapshot(roomId, playlists);
  }

  @Patch(":roomId/members/:memberId/permissions")
  async updateMemberPermissions(
    @Param("roomId") roomId: string,
    @Param("memberId") memberId: string,
    @Headers("x-session-token") sessionToken: string | undefined,
    @Body() body: unknown
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    const payload = parseRequestBody(updateRoomMemberPermissionsRequestSchema, body);
    await this.roomService.updateMemberPermissions(roomId, userId, memberId, payload.permissions);
    return this.roomRealtimePublisher.emitTopologySnapshot(roomId);
  }

  @Delete(":roomId/members/:memberId")
  async removeMember(
    @Param("roomId") roomId: string,
    @Param("memberId") memberId: string,
    @Headers("x-session-token") sessionToken: string | undefined
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    await this.roomService.removeMember(roomId, userId, memberId);
    const snapshot = await this.roomRealtimePublisher.emitTopologySnapshot(roomId);
    this.roomRealtimePublisher.emitMemberRemoved(roomId, memberId);
    return snapshot;
  }

  @Post(":roomId/leave")
  async leaveRoom(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    const room = await this.roomService.leaveRoom(roomId, userId);
    await this.roomRealtimePublisher.emitTopologySnapshot(roomId);
    this.roomRealtimePublisher.evictMemberSession?.(roomId, userId);
    return room;
  }

  @Delete(":roomId")
  async deleteRoom(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    await this.roomService.assertCanDeleteRoom(roomId, userId);
    let snapshot;
    try {
      snapshot = await this.roomService.getRoomSnapshot(
        roomId,
        await this.playlistService.listPlaylistsForRoom(roomId)
      );
    } catch {
      // Playlist data is auxiliary to room termination. Continue with the
      // authoritative room snapshot if playlist storage is unavailable.
      snapshot = await this.roomService.getRoomSnapshot(roomId, []);
    }
    const trackIds = snapshot.tracks.map((track) => track.id);
    const result = await this.roomService.deleteRoom(roomId, userId);
    await this.playlistService.deletePlaylistsForRoom(roomId).catch(() => undefined);
    this.roomRealtimePublisher.emitRoomDeleted(roomId, trackIds);
    this.roomRealtimePublisher.emitRoomMissing(roomId);
    return result;
  }

  @Post(":roomId/tracks")
  async registerTrack(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined,
    @Body()
    body: RegisterTrackRequest,
    @Ip() ipAddress?: string
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    await this.abuseProtection?.enforce("room:track-write", [
      { name: "ip", value: ipAddress },
      { name: "user", value: userId }
    ], { limit: 1200, windowMs: 10 * 60 * 1000 });
    const payload = parseRequestBody(registerTrackRequestSchema, body);
    const track = await this.roomService.registerTrack(roomId, userId, {
      ...payload,
      ownerSessionId: payload.ownerSessionId ?? userId,
      ownerNickname: payload.ownerNickname ?? ""
    });
    await this.roomRealtimePublisher.emitLibrarySnapshot(roomId);
    return track;
  }

  @Get(":roomId/requests")
  async listRoomRequests(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    return this.roomService.listRoomRequests(roomId, userId);
  }

  @Post(":roomId/requests")
  async createRoomRequest(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined,
    @Body() body: unknown,
    @Ip() ipAddress?: string
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    await this.abuseProtection?.enforce("room:request-song", [
      { name: "ip", value: ipAddress },
      { name: "user", value: userId },
      { name: "room", value: roomId }
    ], { limit: 20, windowMs: 10 * 60 * 1000 });
    const payload = parseRequestBody(createRoomSongRequestSchema, body);
    const request = await this.roomService.createRoomRequest(roomId, userId, {
      ...payload,
      album: payload.album ?? null,
      artworkUrl: payload.artworkUrl ?? null
    });
    const playlists = await this.getPlaylistsForRoom(roomId);
    await this.roomRealtimePublisher.emitSnapshot(roomId, playlists);
    return request;
  }

  @Post(":roomId/requests/:requestId/approve")
  async approveRoomRequest(
    @Param("roomId") roomId: string,
    @Param("requestId") requestId: string,
    @Headers("x-session-token") sessionToken: string | undefined
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    const request = await this.roomService.decideRoomRequest(roomId, userId, requestId, "approved");
    const playlists = await this.getPlaylistsForRoom(roomId);
    await this.roomRealtimePublisher.emitSnapshot(roomId, playlists);
    return request;
  }

  @Post(":roomId/requests/:requestId/reject")
  async rejectRoomRequest(
    @Param("roomId") roomId: string,
    @Param("requestId") requestId: string,
    @Headers("x-session-token") sessionToken: string | undefined
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    const request = await this.roomService.decideRoomRequest(roomId, userId, requestId, "rejected");
    const playlists = await this.getPlaylistsForRoom(roomId);
    await this.roomRealtimePublisher.emitSnapshot(roomId, playlists);
    return request;
  }

  @Patch(":roomId/radio-autopilot")
  async updateRadioAutopilot(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined,
    @Body() body: unknown
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    const payload = parseRequestBody(updateRadioAutopilotRequestSchema, body);
    await this.roomService.updateRadioAutopilot(roomId, userId, payload);
    const playlists = await this.getPlaylistsForRoom(roomId);
    return this.roomRealtimePublisher.emitSnapshot(roomId, playlists);
  }

  @Post(":roomId/radio-autopilot/next")
  async insertRadioAutopilotNextTrack(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined,
    @Body() body: unknown
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    const payload = parseRequestBody(insertRadioAutopilotNextTrackRequestSchema, body);
    const inserted = await this.roomService.insertRadioAutopilotNextTrack(roomId, userId, payload.trackId);
    const snapshot = await this.roomRealtimePublisher.emitQueueSnapshot(roomId);
    return {
      queue: snapshot.queue,
      playback: snapshot.room.playback,
      insertedQueueItemId: inserted.id
    };
  }

  @Get(":roomId/reactions")
  async getRoomReactions(
    @Param("roomId") roomId: string,
    @Query("trackId") trackId: string | undefined,
    @Headers("x-session-token") sessionToken: string | undefined
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    return this.roomService.getRoomReactionCounts(roomId, trackId || null, userId);
  }

  @Post(":roomId/tracks/batch")
  async registerTracks(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined,
    @Body() body: RegisterTracksRequest,
    @Ip() ipAddress?: string
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    await this.abuseProtection?.enforce("room:track-write", [
      { name: "ip", value: ipAddress },
      { name: "user", value: userId }
    ], { limit: 1200, windowMs: 10 * 60 * 1000 });
    const payload = parseRequestBody(registerTracksRequestSchema, body);
    const tracks = await this.roomService.registerTracks(roomId, userId, payload.tracks.map((track) => ({
      ...track,
      ownerSessionId: track.ownerSessionId ?? userId,
      ownerNickname: track.ownerNickname ?? ""
    })));
    await this.roomRealtimePublisher.emitLibrarySnapshot(roomId);
    return tracks;
  }

  @Delete(":roomId/tracks/:trackId")
  async deleteTrack(
    @Param("roomId") roomId: string,
    @Param("trackId") trackId: string,
    @Headers("x-session-token") sessionToken: string | undefined
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    const result = await this.roomService.removeTrack(roomId, userId, trackId);
    await this.playlistService.removeTrackFromPlaylists(trackId);
    await this.roomRealtimePublisher.emitLibrarySnapshot(roomId);
    return result;
  }

  @Post(":roomId/tracks/batch-delete")
  async deleteTracks(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined,
    @Body() body: BatchDeleteTracksRequest,
    @Ip() ipAddress?: string
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    await this.abuseProtection?.enforce("room:track-write", [
      { name: "ip", value: ipAddress },
      { name: "user", value: userId }
    ], { limit: 1200, windowMs: 10 * 60 * 1000 });
    const payload = parseRequestBody(batchDeleteTracksRequestSchema, body);
    const result = await this.roomService.removeTracks(roomId, userId, payload.trackIds);
    await Promise.all(
      result.deletedTrackIds.map((trackId) =>
        this.playlistService.removeTrackFromPlaylists(trackId).catch(() => undefined)
      )
    );
    await this.roomRealtimePublisher.emitLibrarySnapshot(roomId);
    return { ok: true, deletedTrackIds: result.deletedTrackIds };
  }

  @Patch(":roomId/tracks/reorder")
  async reorderTracks(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined,
    @Body() body: unknown
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    const payload = parseRequestBody(reorderTracksRequestSchema, body);
    const tracks = await this.roomService.reorderTracks(roomId, userId, payload.trackIds);
    await this.roomRealtimePublisher.emitLibrarySnapshot(roomId);
    return tracks;
  }

  @Get(":roomId/tracks/:trackId/upstream")
  async resolveTrackUpstream(
    @Param("roomId") roomId: string,
    @Param("trackId") trackId: string,
    @Headers("x-session-token") sessionToken: string | undefined,
    @Query("quality") rawQuality?: string,
    @Query("refresh") refresh?: string
  ): Promise<ResolvedUpstreamTrack> {
    const userId = await this.getCurrentUserId(sessionToken);
    const normalizedQuality = rawQuality?.trim() || "default";
    const forceRefresh = refresh === "1";

    if (forceRefresh) {
      this.roomMediaCache.invalidateCachedUpstream(roomId, trackId);
    } else {
      const cached = this.roomMediaCache.getCachedUpstream(roomId, trackId, normalizedQuality);
      if (cached) {
        return cached;
      }
    }

    const snapshot = await this.roomService.getRoomSnapshot(roomId, []);
    const track = snapshot.tracks.find((item) => item.id === trackId);
    if (!track) {
      throw new NotFoundException("房间内未找到该曲目。");
    }
    const sourceRef = track.sourceRef;
    if (!sourceRef?.trackId?.trim()) {
      throw new NotFoundException("该曲目缺少在线音源标识。");
    }

    const provider = sourceRef.provider;
    const providerTrackId = sourceRef.trackId.trim();
    const accountUserIds = [...new Set([track.ownerSessionId, snapshot.room.hostId, userId].filter(Boolean))];
    let resolved: ResolvedUpstreamTrack | null = null;

    if (provider === "bilibili") {
      if (!this.bilibiliService) {
        throw new ServiceUnavailableException("Bilibili 音源服务未启用。");
      }
      const [bvid, rawCid] = providerTrackId.split(":");
      const parsedCid = rawCid ? Number.parseInt(rawCid, 10) : undefined;
      const cid = typeof parsedCid === "number" && Number.isFinite(parsedCid) ? parsedCid : undefined;
      const biliQuality = VALID_BILIBILI_QUALITIES.has(normalizedQuality as BilibiliRequestedQuality)
        ? (normalizedQuality as BilibiliRequestedQuality)
        : undefined;
      const audio = await this.bilibiliService.resolveAudio(
        bvid!,
        cid,
        biliQuality,
        forceRefresh ? { forceRefresh: true } : undefined
      );
      const streamParams = new URLSearchParams();
      if (biliQuality) streamParams.set("quality", biliQuality);
      if (forceRefresh) streamParams.set("refresh", "1");
      const streamQuery = streamParams.toString();
      resolved = {
        provider: "bilibili",
        providerTrackId,
        url: audio.url,
        mimeType: audio.mimeType || "audio/mp4",
        requiresReferer: true,
        proxyStreamUrl: `/v1/providers/bilibili/tracks/${encodeURIComponent(providerTrackId)}/audio${streamQuery ? `?${streamQuery}` : ""}`,
        resolvedAt: new Date().toISOString()
      };
    } else if (provider === "netease") {
      if (!this.neteaseService) {
        throw new ServiceUnavailableException("网易云音源服务未启用。");
      }
      const neteaseQuality: NeteaseQuality = neteaseQualitySchema.safeParse(normalizedQuality).success
        ? (normalizedQuality as NeteaseQuality)
        : "exhigh";
      let lastError: unknown = null;
      for (const candidateUserId of accountUserIds) {
        try {
          const audio = await this.neteaseService.resolveAudio(candidateUserId, providerTrackId, neteaseQuality);
          resolved = {
            provider: "netease",
            providerTrackId,
            url: audio.url,
            mimeType: audio.mimeType || "audio/mpeg",
            requiresReferer: false,
            proxyStreamUrl: null,
            resolvedAt: new Date().toISOString()
          };
          break;
        } catch (error) {
          lastError = error;
        }
      }
      if (!resolved) {
        throw lastError instanceof Error ? lastError : new NotFoundException("未能解析网易云音乐直链。");
      }
    } else if (provider === "qqmusic") {
      if (!this.qqMusicService) {
        throw new ServiceUnavailableException("QQ 音乐音源服务未启用。");
      }
      const qqQuality: QqMusicQuality = qqMusicQualitySchema.safeParse(normalizedQuality).success
        ? (normalizedQuality as QqMusicQuality)
        : "exhigh";
      let lastError: unknown = null;
      for (const candidateUserId of accountUserIds) {
        try {
          const audio = await this.qqMusicService.resolveAudio(candidateUserId, providerTrackId, qqQuality);
          resolved = {
            provider: "qqmusic",
            providerTrackId,
            url: audio.url,
            mimeType: audio.mimeType || "audio/mpeg",
            requiresReferer: false,
            proxyStreamUrl: null,
            resolvedAt: new Date().toISOString()
          };
          break;
        } catch (error) {
          lastError = error;
        }
      }
      if (!resolved) {
        throw lastError instanceof Error ? lastError : new NotFoundException("未能解析 QQ 音乐直链。");
      }
    }

    if (!resolved) {
      throw new NotFoundException("不支持的在线音源类型。");
    }

    this.roomMediaCache.setCachedUpstream(roomId, trackId, resolved, normalizedQuality);
    this.logger.log(`upstream.resolved room=${roomId} track=${trackId} provider=${resolved.provider} user=${userId}`);
    return resolved;
  }

  @Post(":roomId/diagnostics/report")
  async reportRoomDiagnostics(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined,
    @Body()
    body: {
      trackId?: string | null;
      playbackState?: string;
      audioPath?: string;
      driftMs?: number | null;
      playbackRate?: number | null;
      bufferedSec?: number | null;
      lastError?: string | null;
    }
  ) {
    const userId = await this.getCurrentUserId(sessionToken);
    this.roomMediaCache.recordMemberReport(roomId, {
      userId,
      trackId: typeof body?.trackId === "string" ? body.trackId : null,
      playbackState: typeof body?.playbackState === "string" ? body.playbackState : "idle",
      audioPath: typeof body?.audioPath === "string" ? body.audioPath : "unknown",
      driftMs: typeof body?.driftMs === "number" && Number.isFinite(body.driftMs) ? body.driftMs : null,
      playbackRate: typeof body?.playbackRate === "number" && Number.isFinite(body.playbackRate) ? body.playbackRate : null,
      bufferedSec: typeof body?.bufferedSec === "number" && Number.isFinite(body.bufferedSec) ? body.bufferedSec : null,
      lastError: typeof body?.lastError === "string" && body.lastError.trim() ? body.lastError.trim() : null
    });
    return { ok: true };
  }

  @Get(":roomId/diagnostics")
  async getRoomDiagnostics(
    @Param("roomId") roomId: string,
    @Headers("x-session-token") sessionToken: string | undefined,
    @Query("trackId") trackId?: string
  ) {
    await this.getCurrentUserId(sessionToken);
    return this.roomMediaCache.getRoomDiagnostics(
      roomId,
      typeof trackId === "string" && trackId.trim() ? trackId.trim() : null
    );
  }
}
