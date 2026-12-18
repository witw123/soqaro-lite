import {
  isValidNeteaseEncryptionKey,
  isValidQqMusicEncryptionKey,
  validateRuntimeConfig
} from "./runtime-config";

const validHexKey = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

describe("validateRuntimeConfig (soqaro-lite)", () => {
  it("allows placeholder secrets outside production", () => {
    expect(() =>
      validateRuntimeConfig({
        NODE_ENV: "development",
        JWT_SECRET: "replace-this-with-a-long-random-secret"
      })
    ).not.toThrow();
  });

  it("allows LAN production startup without Turnstile or CORS_ORIGINS", () => {
    expect(() =>
      validateRuntimeConfig({
        NODE_ENV: "production",
        JWT_SECRET: "super-secret-jwt-token",
        AUDIT_HASH_SECRET: "super-secret-audit-hash-key"
      })
    ).not.toThrow();
  });

  it("rejects AUTH_FAKE_PERSISTENCE=true in production", () => {
    expect(() =>
      validateRuntimeConfig({
        NODE_ENV: "production",
        AUTH_FAKE_PERSISTENCE: "true",
        JWT_SECRET: "super-secret-jwt-token",
        AUDIT_HASH_SECRET: "super-secret-audit-hash-key"
      })
    ).toThrow("AUTH_FAKE_PERSISTENCE must be false in production startup.");
  });

  it("rejects placeholder or short JWT_SECRET and AUDIT_HASH_SECRET in production", () => {
    expect(() =>
      validateRuntimeConfig({
        NODE_ENV: "production",
        JWT_SECRET: "replace-this-with-a-long-random-secret",
        AUDIT_HASH_SECRET: "super-secret-audit-hash-key"
      })
    ).toThrow("Invalid JWT_SECRET for production startup.");

    expect(() =>
      validateRuntimeConfig({
        NODE_ENV: "production",
        JWT_SECRET: "super-secret-jwt-token",
        AUDIT_HASH_SECRET: "short"
      })
    ).toThrow("AUDIT_HASH_SECRET must be at least 16 characters in production startup.");
  });

  it("validates 32-byte encryption keys when NetEase or QQ Music is enabled", () => {
    expect(() =>
      validateRuntimeConfig({
        NODE_ENV: "production",
        JWT_SECRET: "super-secret-jwt-token",
        AUDIT_HASH_SECRET: "super-secret-audit-hash-key",
        NETEASE_ENABLED: "true",
        NETEASE_COOKIE_ENCRYPTION_KEY: "invalid"
      })
    ).toThrow("NETEASE_COOKIE_ENCRYPTION_KEY");

    expect(() =>
      validateRuntimeConfig({
        NODE_ENV: "production",
        JWT_SECRET: "super-secret-jwt-token",
        AUDIT_HASH_SECRET: "super-secret-audit-hash-key",
        QQMUSIC_ENABLED: "true",
        QQMUSIC_COOKIE_ENCRYPTION_KEY: "invalid"
      })
    ).toThrow("QQMUSIC_COOKIE_ENCRYPTION_KEY");

    expect(isValidNeteaseEncryptionKey(validHexKey)).toBe(true);
    expect(isValidQqMusicEncryptionKey(Buffer.alloc(32, 1).toString("base64"))).toBe(true);
  });
});
