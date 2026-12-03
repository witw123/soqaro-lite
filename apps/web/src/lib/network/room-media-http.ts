import { apiBaseUrl } from "./api-client";

const uploadedKeys = new Set<string>();
const inFlightUploads = new Map<string, Promise<boolean>>();

function mediaUrl(roomId: string, trackId: string, suffix: "media" | "stream") {
  return `${apiBaseUrl}/v1/rooms/${encodeURIComponent(roomId)}/tracks/${encodeURIComponent(trackId)}/${suffix}`;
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

export async function fetchRoomTrackMediaWithRetry(
  roomId: string,
  trackId: string,
  signal?: AbortSignal
): Promise<Blob | null> {
  const maxAttempts = 12;
  const retryDelayMs = 800;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (signal?.aborted) {
      return null;
    }
    try {
      const res = await fetch(mediaUrl(roomId, trackId, "stream"), {
        method: "GET",
        credentials: "include",
        signal
      });
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 0) {
          return blob;
        }
      } else if (res.status !== 404) {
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
}
