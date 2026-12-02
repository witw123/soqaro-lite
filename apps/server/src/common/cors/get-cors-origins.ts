const defaultCorsOrigins = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:3001",
  "http://127.0.0.1:3001",
  "capacitor://localhost",
  "http://localhost",
  "https://localhost",
  "tauri://localhost",
  "https://tauri.localhost"
];

function normalizeOriginVariant(origin: string) {
  try {
    const parsed = new URL(origin);
    parsed.pathname = "";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return origin.trim().replace(/\/$/, "");
  }
}

export function isLocalOrLanOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host.endsWith(".local") ||
      host.endsWith(".lan") ||
      host.endsWith(".ts.net") ||
      parsed.protocol === "tauri:" ||
      parsed.protocol === "capacitor:"
    ) {
      return true;
    }
    // RFC1918 private LAN IPv4 ranges + Tailscale CGNAT (100.64.0.0/10)
    const parts = host.split(".").map(Number);
    if (parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      const [a, b] = parts;
      if (a === 10) return true;
      if (a === 192 && b === 168) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 100 && b >= 64 && b <= 127) return true;
    }
    return false;
  } catch {
    return false;
  }
}

type OriginRequest = {
  protocol?: string;
  headers?: {
    host?: string | string[];
    "x-forwarded-proto"?: string | string[];
  };
  get?: (header: string) => string | undefined;
};

export function getCorsOrigins() {
  const configuredOrigins = process.env.CORS_ORIGINS?.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (configuredOrigins?.length) {
    return [...new Set(configuredOrigins.map(normalizeOriginVariant))];
  }

  return [...new Set(defaultCorsOrigins.map(normalizeOriginVariant))];
}

export function createCorsOriginChecker(allowedOrigins = getCorsOrigins()) {
  const allowAll = allowedOrigins.includes("*");
  return (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
    if (!origin || allowAll) {
      callback(null, true);
      return;
    }
    const normalized = normalizeOriginVariant(origin);
    if (allowedOrigins.includes(normalized) || isLocalOrLanOrigin(normalized)) {
      callback(null, true);
      return;
    }
    callback(null, false);
  };
}

export function getRequestOrigin(request: OriginRequest) {
  const rawProtocol = request.protocol?.trim().toLowerCase();
  const protocol = rawProtocol === "http" || rawProtocol === "https" ? rawProtocol : null;
  const rawHost = request.get?.("host") ?? request.headers?.host;
  const host = Array.isArray(rawHost) ? rawHost[0]?.trim() : rawHost?.trim();
  if (!protocol || !host) return null;
  return normalizeOriginVariant(`${protocol}://${host}`);
}

export function isAllowedOrigin(
  origin: string | undefined,
  requestOrigin: string | null,
  allowedOrigins = getCorsOrigins()
) {
  if (!origin) return false;
  if (allowedOrigins.includes("*")) return true;
  const normalizedOrigin = normalizeOriginVariant(origin);
  return (
    allowedOrigins.includes(normalizedOrigin) ||
    isLocalOrLanOrigin(normalizedOrigin) ||
    (requestOrigin !== null && normalizedOrigin === normalizeOriginVariant(requestOrigin))
  );
}
