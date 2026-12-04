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

function isCapacitorNativeApp(): boolean {
  if (typeof window === "undefined") return false;
  const cap = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
  }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

/**
 * Resolves the upstream audio URL for a room track via the local server's
 * lightweight JSON endpoint. Android APK plays ALL providers (including
 * Bilibili via native Referer interception) directly over 5G/Wi-Fi; PC
 * browser plays NetEase/QQ directly and uses localhost proxy for Bilibili.
 */
export function resolveRoomTrackUpstream(
  roomId: string,
  trackId: string,
  signal?: AbortSignal,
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
    try {
      const res = await fetch(endpoint, {
        method: "GET",
        credentials: "include",
        signal
      });
      if (!res.ok) {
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
      const nativeApp = isCapacitorNativeApp();
      const useLocalProxy = Boolean(raw.requiresReferer && !nativeApp && raw.proxyStreamUrl);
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
      return null;
    }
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
