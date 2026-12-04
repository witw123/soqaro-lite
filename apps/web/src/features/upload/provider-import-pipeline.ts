import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import {
  isSafeArtworkUrl,
  type AuthSession,
  type ProviderTrackCandidate,
  type RegisterTrackRequest,
  type RoomSnapshot,
  type TrackMeta,
  type TrackSourceType
} from "@soqaro/shared";
import { soqaroApi } from "@/lib/network/soqaro-api";
import type { UploadedTrack } from "@/features/library/audio-utils";
import { hasRoomPermission } from "@/features/room/room-permissions";
import {
  buildProviderSourceRef,
  sourceTypeLabel,
  toProviderImportErrorMessage
} from "./upload-import-helpers";

export type { ProviderTrackCandidate };

export async function prefetchProviderAudio(
  _candidate: ProviderTrackCandidate,
  _sourceType: Exclude<TrackSourceType, "local_upload">
) {
  return null;
}

/**
 * Soqaro Lite registers online tracks into the room immediately with metadata
 * only (zero audio download, zero transcoding). Audio is streamed directly from
 * the upstream CDN on demand when playback starts.
 */
export async function importProviderTracks(input: {
  activeSession: AuthSession | null;
  candidates: ProviderTrackCandidate[];
  inFlightUploadHashesRef: MutableRefObject<Set<string>>;
  origin: UploadedTrack["origin"];
  persistTrackIntoLibrary: (input: {
    track: TrackMeta;
    roomId: string;
    file: File;
    lyrics?: string | null;
    refreshCache?: boolean;
  }) => Promise<void>;
  roomSnapshot: RoomSnapshot | null;
  setStatusMessage: (message: string) => void;
  setUploadedTracks: Dispatch<SetStateAction<Record<string, UploadedTrack>>>;
  sourceType: Exclude<TrackSourceType, "local_upload">;
  syncRoomSnapshot: (roomId: string) => Promise<void>;
  refreshCacheLibrary: () => Promise<void>;
  deleteTrack?: (roomId: string, trackId: string) => Promise<unknown>;
  deleteLocalTrackData?: (trackIds: readonly string[]) => Promise<void>;
}) {
  const { activeSession, candidates, roomSnapshot, sourceType, inFlightUploadHashesRef } = input;
  if (!activeSession || !roomSnapshot) {
    throw new Error(`请先进入一个房间后再导入${sourceTypeLabel(sourceType)}歌曲。`);
  }
  if (!hasRoomPermission(roomSnapshot, activeSession.userId, "library")) {
    throw new Error("你没有修改房间曲库的权限。请联系房主。");
  }

  const pendingCandidateKeys = new Set<string>();
  const pendingCandidates = candidates.filter((candidate) => {
    const key = `${activeSession.userId}:${candidate.provider}:${candidate.providerTrackId}`;
    if (inFlightUploadHashesRef.current.has(key) || pendingCandidateKeys.has(key)) return false;
    const sourceRef = buildProviderSourceRef(sourceType, candidate.providerTrackId);
    const alreadyExists = roomSnapshot.tracks.some((track) =>
      track.sourceType === sourceType &&
      track.sourceRef?.provider === sourceRef.provider &&
      track.sourceRef.trackId === sourceRef.trackId
    );
    if (!alreadyExists) {
      pendingCandidateKeys.add(key);
    }
    return !alreadyExists;
  });

  if (pendingCandidates.length === 0) {
    input.setStatusMessage("选中的曲目已在当前房间曲库中。");
    return;
  }

  for (const key of pendingCandidateKeys) {
    inFlightUploadHashesRef.current.add(key);
  }

  try {
    const payloads: RegisterTrackRequest[] = pendingCandidates.map((candidate) => {
      const sourceRef = buildProviderSourceRef(sourceType, candidate.providerTrackId);
      const maxDurationMs = 3 * 60 * 60 * 1000;
      const durationMs =
        typeof candidate.durationMs === "number" && Number.isFinite(candidate.durationMs) && candidate.durationMs >= 0
          ? Math.min(maxDurationMs, Math.round(candidate.durationMs))
          : 0;
      const rawArtwork = candidate.artworkUrl?.trim() ?? "";
      const normalizedArtwork = rawArtwork.startsWith("//")
        ? `https:${rawArtwork}`
        : rawArtwork;
      const safeArtworkUrl =
        normalizedArtwork && normalizedArtwork.length <= 4096 && isSafeArtworkUrl(normalizedArtwork)
          ? normalizedArtwork
          : null;
      return {
        title: (candidate.title?.trim() || "未命名曲目").slice(0, 240),
        artist: (candidate.artist?.trim() || "未知歌手").slice(0, 240),
        album: candidate.album?.trim() ? candidate.album.trim().slice(0, 240) : null,
        durationMs,
        bitrate: null,
        sizeBytes: null,
        codec: null,
        mimeType: sourceType === "bilibili" ? "audio/mp4" : "audio/mpeg",
        fileHash: `upstream:${sourceType}:${candidate.providerTrackId}`.slice(0, 256),
        artworkUrl: safeArtworkUrl,
        ownerSessionId: activeSession.userId,
        ownerNickname: activeSession.nickname,
        sourceType,
        sourceRef
      };
    });

    const chunkSize = 100;
    for (let offset = 0; offset < payloads.length; offset += chunkSize) {
      const batch = payloads.slice(offset, offset + chunkSize);
      await soqaroApi.registerTracks(roomSnapshot.room.id, { tracks: batch });
    }

    await input.syncRoomSnapshot(roomSnapshot.room.id);
    if (pendingCandidates.length === 1) {
      input.setStatusMessage(`已导入《${pendingCandidates[0]!.title}》到房间曲库。`);
    } else {
      input.setStatusMessage(`已导入 ${pendingCandidates.length} 首曲目到房间曲库。`);
    }
  } catch (error) {
    const message = toProviderImportErrorMessage(error);
    input.setStatusMessage(message);
    throw new Error(message);
  } finally {
    for (const key of pendingCandidateKeys) {
      inFlightUploadHashesRef.current.delete(key);
    }
  }
}
