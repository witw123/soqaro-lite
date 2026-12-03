import { apiBaseUrl } from "./api-client";

const uploadedKeys = new Set<string>();
const inFlightUploads = new Map<string, Promise<boolean>>();
const downloadedMediaCache = new Map<string, Blob>();
const inFlightDownloads = new Map<string, Promise<Blob | null>>();
const maxCachedBlobs = 8;

function mediaUrl(roomId: string, trackId: string, suffix: "media" | "stream") {
  return `${apiBaseUrl}/v1/rooms/${encodeURIComponent(roomId)}/tracks/${encodeURIComponent(trackId)}/${suffix}`;
}

function rememberDownloadedBlob(key: string, blob: Blob) {
  downloadedMediaCache.delete(key);
  downloadedMediaCache.set(key, blob);
  while (downloadedMediaCache.size > maxCachedBlobs) {
    const oldestKey = downloadedMediaCache.keys().next().value;
    if (oldestKey !== undefined) {
      downloadedMediaCache.delete(oldestKey);
    } else {
      break;
    }
  }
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

export function fetchRoomTrackMediaWithRetry(
  roomId: string,
  trackId: string
): Promise<Blob | null> {
  const key = `${roomId}:${trackId}`;
  const cached = downloadedMediaCache.get(key);
  if (cached) {
    return Promise.resolve(cached);
  }
  const existing = inFlightDownloads.get(key);
  if (existing) {
    return existing;
  }

  const task = (async () => {
    const maxAttempts = 15;
    const retryDelayMs = 800;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const res = await fetch(mediaUrl(roomId, trackId, "stream"), {
          method: "GET",
          credentials: "include"
        });
        if (res.ok) {
          const blob = await res.blob();
          if (blob.size > 0) {
            rememberDownloadedBlob(key, blob);
            return blob;
          }
        } else if (res.status !== 404) {
          return null;
        }
      } catch {
        // Retry on transient mobile/VPN network blips.
      }

      if (attempt < maxAttempts - 1) {
        await new Promise<void>((resolve) => setTimeout(resolve, retryDelayMs));
      }
    }

    return null;
  })().finally(() => {
    inFlightDownloads.delete(key);
  });

  inFlightDownloads.set(key, task);
  return task;
}
