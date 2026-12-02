const insecureJwtSecrets = new Set([
  "",
  "replace-this-with-a-long-random-secret",
  "changeme",
  "your-jwt-secret"
]);

const minProductionSecretLength = 16;

export function validateRuntimeConfig(env: NodeJS.ProcessEnv = process.env) {
  if (env.NODE_ENV !== "production") {
    return;
  }

  if (env.AUTH_FAKE_PERSISTENCE?.trim().toLowerCase() === "true") {
    throw new Error("AUTH_FAKE_PERSISTENCE must be false in production startup.");
  }

  if (env.NETEASE_ENABLED === "true" && !isValidEncryptionKey(env.NETEASE_COOKIE_ENCRYPTION_KEY)) {
    throw new Error(
      "NETEASE_COOKIE_ENCRYPTION_KEY must be a 32-byte hex or base64 key when NetEase is enabled."
    );
  }

  if (env.QQMUSIC_ENABLED === "true" && !isValidEncryptionKey(env.QQMUSIC_COOKIE_ENCRYPTION_KEY)) {
    throw new Error(
      "QQMUSIC_COOKIE_ENCRYPTION_KEY must be a 32-byte hex or base64 key when QQ Music is enabled."
    );
  }

  const jwtSecret = env.JWT_SECRET?.trim() ?? "";
  if (insecureJwtSecrets.has(jwtSecret.toLowerCase()) || jwtSecret.length < minProductionSecretLength) {
    throw new Error("Invalid JWT_SECRET for production startup.");
  }

  const auditHashSecret = env.AUDIT_HASH_SECRET?.trim() ?? "";
  if (auditHashSecret.length < minProductionSecretLength) {
    throw new Error("AUDIT_HASH_SECRET must be at least 16 characters in production startup.");
  }
}

export function isValidNeteaseEncryptionKey(rawKey: string | undefined) {
  return isValidEncryptionKey(rawKey);
}

export function isValidQqMusicEncryptionKey(rawKey: string | undefined) {
  return isValidEncryptionKey(rawKey);
}

function isValidEncryptionKey(rawKey: string | undefined) {
  const key = rawKey?.trim() ?? "";
  if (!key) {
    return false;
  }
  if (/^[0-9a-fA-F]{64}$/.test(key)) {
    return true;
  }
  try {
    return Buffer.from(key, "base64").length === 32;
  } catch {
    return false;
  }
}
