import { apiBaseUrl } from "./api-client";

export type ResolvedRoomUpstream = {
  provider: "bilibili" | "netease" | "qqmusic";
  providerTrackId: string;
  url: string;
  playbackUrl: string;
  mimeType: string;
  requiresReferer: boolean;
  isDirect: boolean;
  resolvedAt: string;
};

export type LiteMemberDiagnosticReport = {
  userId: string;
  playbackState: string;
  audioPath: string;
  driftMs: number | null;
  playbackRate: number | null;
  bufferedSec: number | null;
  lastError: string | null;
  updatedAt: string;
};

export type LiteRoomDiagnosticEvent = {
  id: string;
  timestamp: string;
  level: "info" | "warning" | "error";
  summary: string;
};

export type LiteRoomDiagnosticsResponse = {
  mode: "upstream-direct";
  serverTime: string;
  roomId: string;
  currentTrackId: string | null;
  currentTrackUpstream: {
    resolved: boolean;
    provider: "bilibili" | "netease" | "qqmusic" | null;
    mimeType: string | null;
    requiresReferer: boolean;
    resolvedAt: string | null;
  };
  members: LiteMemberDiagnosticReport[];
  recentEvents: LiteRoomDiagnosticEvent[];
};

type CachedUpstream = {
  data: ResolvedRoomUpstream;
  expiresAtMs: number;
};

const upstreamCache = new Map<string, CachedUpstream>();
const inFlightResolutions = new Map<string, Promise<ResolvedRoomUpstream | null>>();
const upstreamClientCacheTtlMs = 90_000;

function supportsNativeBilibiliDirect(): boolean {
  if (typeof navigator === "undefined") return false;
  return navigator.userAgent.includes("SoqaroLiteNative/");
}

/**
 * Resolves the upstream audio URL for a room track via the local server's
 * lightweight JSON endpoint. Android APK (v2.1.1+) plays ALL providers
 * (including Bilibili via native Referer interception) directly over 5G/Wi-Fi;
 * browsers play NetEase/QQ directly and use the server proxy for Bilibili.
 *
 * NOTE: Never bind a caller's React effect AbortSignal to the shared in-flight
 * fetch, otherwise a fast snapshot re-render aborts the shared request for the
 * next effect run and leaves late-joining listeners silent.
 */
export function resolveRoomTrackUpstream(
  roomId: string,
  trackId: string,
  _signal?: AbortSignal,
  options?: { forceRefresh?: boolean }
): Promise<ResolvedRoomUpstream | null> {
  const key = `${roomId}:${trackId}`;
  if (!options?.forceRefresh) {
    const cached = upstreamCache.get(key);
    if (cached && Date.now() < cached.expiresAtMs) {
      return Promise.resolve(cached.data);
    }
  } else {
    upstreamCache.delete(key);
  }

  const existing = inFlightResolutions.get(key);
  if (existing && !options?.forceRefresh) {
    return existing;
  }

  const query = options?.forceRefresh ? "?refresh=1" : "";
  const endpoint = `${apiBaseUrl}/v1/rooms/${encodeURIComponent(roomId)}/tracks/${encodeURIComponent(trackId)}/upstream${query}`;

  const task = (async () => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await fetch(endpoint, {
          method: "GET",
          credentials: "include"
        });
        if (!res.ok) {
          if (res.status >= 500 && attempt === 0) {
            await new Promise((r) => setTimeout(r, 400));
            continue;
          }
          return null;
        }
        const raw = (await res.json()) as {
          provider: "bilibili" | "netease" | "qqmusic";
          providerTrackId: string;
          url: string;
          mimeType: string;
          requiresReferer: boolean;
          proxyStreamUrl: string | null;
          resolvedAt: string;
        };
        if (!raw?.url) {
          return null;
        }
        const nativeDirect = supportsNativeBilibiliDirect();
        const useLocalProxy = Boolean(raw.requiresReferer && !nativeDirect && raw.proxyStreamUrl);
        const playbackUrl = useLocalProxy
          ? `${apiBaseUrl}${raw.proxyStreamUrl}`
          : raw.url;

        const resolved: ResolvedRoomUpstream = {
          provider: raw.provider,
          providerTrackId: raw.providerTrackId,
          url: raw.url,
          playbackUrl,
          mimeType: raw.mimeType,
          requiresReferer: raw.requiresReferer,
          isDirect: !useLocalProxy,
          resolvedAt: raw.resolvedAt
        };
        upstreamCache.set(key, {
          data: resolved,
          expiresAtMs: Date.now() + upstreamClientCacheTtlMs
        });
        return resolved;
      } catch {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        return null;
      }
    }
    return null;
  })().finally(() => {
    if (inFlightResolutions.get(key) === task) {
      inFlightResolutions.delete(key);
    }
  });

  inFlightResolutions.set(key, task);
  return task;
}

export async function reportLitePlaybackDiagnostic(
  roomId: string,
  payload: {
    trackId: string | null;
    playbackState: string;
    audioPath: string;
    driftMs: number | null;
    playbackRate: number | null;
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
