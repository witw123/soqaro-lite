import { apiBaseUrl } from "./api-client";

const uploadedKeys = new Set<string>();
const inFlightUploads = new Map<string, Promise<boolean>>();
const readyStreamKeys = new Set<string>();
const inFlightReadyChecks = new Map<string, Promise<string | null>>();

export type LiteMemberDiagnosticReport = {
  userId: string;
  playbackState: string;
  audioPath: string;
  driftMs: number | null;
  bufferedSec: number | null;
  lastError: string | null;
  updatedAt: string;
  rangeRequests: number;
  lastStreamAt: string | null;
};

export type LiteRoomDiagnosticEvent = {
  id: string;
  timestamp: string;
  level: "info" | "warning" | "error";
  summary: string;
};

export type LiteRoomDiagnosticsResponse = {
  mode: "local-http";
  serverTime: string;
  roomId: string;
  currentTrackId: string | null;
  currentTrackMedia: {
    cached: boolean;
    trackId: string | null;
    sizeBytes: number | null;
    contentType: string | null;
    uploadedAt: string | null;
    uploadedByUserId: string | null;
  };
  members: LiteMemberDiagnosticReport[];
  recentEvents: LiteRoomDiagnosticEvent[];
};

function mediaUrl(roomId: string, trackId: string, suffix: "media" | "stream") {
  return `${apiBaseUrl}/v1/rooms/${encodeURIComponent(roomId)}/tracks/${encodeURIComponent(trackId)}/${suffix}`;
}

export function getRoomTrackStreamUrl(roomId: string, trackId: string) {
  return mediaUrl(roomId, trackId, "stream");
}

export function uploadRoomTrackMedia(
  roomId: string,
  trackId: string,
  blob: Blob
): Promise<boolean> {
  const key = `${roomId}:${trackId}`;
  if (uploadedKeys.has(key)) {
    return Promise.resolve(true);
  }
  const existing = inFlightUploads.get(key);
  if (existing) {
    return existing;
  }

  const task = fetch(mediaUrl(roomId, trackId, "media"), {
    method: "PUT",
    credentials: "include",
    headers: {
      "Content-Type": blob.type || "application/octet-stream"
    },
    body: blob
  })
    .then((res) => {
      if (res.ok) {
        uploadedKeys.add(key);
        readyStreamKeys.add(key);
        return true;
      }
      return false;
    })
    .catch(() => false)
    .finally(() => {
      inFlightUploads.delete(key);
    });

  inFlightUploads.set(key, task);
  return task;
}

/**
 * Probes the local server's HTTP Range stream endpoint with a 1-byte Range
 * request until the host finishes uploading the track, then returns the direct
 * stream URL so `<audio>` can start progressive playback immediately without
 * waiting to download the full file into memory.
 */
export function waitForRoomTrackMediaReady(
  roomId: string,
  trackId: string,
  signal?: AbortSignal
): Promise<string | null> {
  const key = `${roomId}:${trackId}`;
  const streamUrl = getRoomTrackStreamUrl(roomId, trackId);
  if (readyStreamKeys.has(key)) {
    return Promise.resolve(streamUrl);
  }
  const existing = inFlightReadyChecks.get(key);
  if (existing) {
    return existing;
  }

  const task = (async () => {
    const maxAttempts = 45;
    const retryDelayMs = 350;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (signal?.aborted) {
        return null;
      }
      try {
        const res = await fetch(streamUrl, {
          method: "GET",
          credentials: "include",
          headers: {
            Range: "bytes=0-0"
          },
          signal
        });
        if (res.status === 206 || res.ok) {
          // Consume/cancel the tiny 1-byte body so the connection is freed cleanly.
          try {
            await res.body?.cancel();
          } catch {
            // Ignore cancellation errors.
          }
          readyStreamKeys.add(key);
          return streamUrl;
        }
        if (res.status !== 404) {
          return null;
        }
      } catch {
        if (signal?.aborted) {
          return null;
        }
      }

      if (attempt < maxAttempts - 1) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, retryDelayMs);
          signal?.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true }
          );
        });
      }
    }

    return null;
  })().finally(() => {
    inFlightReadyChecks.delete(key);
  });

  inFlightReadyChecks.set(key, task);
  return task;
}

export async function reportLitePlaybackDiagnostic(
  roomId: string,
  payload: {
    trackId: string | null;
    playbackState: string;
    audioPath: string;
    driftMs: number | null;
    bufferedSec: number | null;
    lastError: string | null;
  }
): Promise<void> {
  try {
    await fetch(
      `${apiBaseUrl}/v1/rooms/${encodeURIComponent(roomId)}/diagnostics/report`,
      {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }
    );
  } catch {
    // Diagnostics reporting is best-effort.
  }
}

export async function fetchLiteRoomDiagnostics(
  roomId: string,
  trackId?: string | null
): Promise<LiteRoomDiagnosticsResponse | null> {
  try {
    const query = trackId ? `?trackId=${encodeURIComponent(trackId)}` : "";
    const res = await fetch(
      `${apiBaseUrl}/v1/rooms/${encodeURIComponent(roomId)}/diagnostics${query}`,
      {
        method: "GET",
        credentials: "include"
      }
    );
    if (!res.ok) {
      return null;
    }
    return (await res.json()) as LiteRoomDiagnosticsResponse;
  } catch {
    return null;
  }
}
