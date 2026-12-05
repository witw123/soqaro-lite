import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_MESH_RELAY_URL, generateDefaultMeshCredentials } from "./mesh-code.mjs";

export const EDITABLE_PROVIDERS = [
  { key: "NETEASE", label: "网易云音乐" },
  { key: "QQMUSIC", label: "QQ 音乐" },
  { key: "TAIHE", label: "太合音乐" },
  { key: "MIGU", label: "咪咕音乐" },
  { key: "KUGOU", label: "酷狗音乐" },
  { key: "KUWO", label: "酷我音乐" }
];

export function resolveRuntimePaths(rootDir) {
  const isPortable = process.env.SOQARO_PORTABLE === "1";
  const dataDir = process.env.SOQARO_DATA_DIR
    ? path.resolve(process.env.SOQARO_DATA_DIR)
    : isPortable
      ? path.resolve(rootDir, "..", "data")
      : rootDir;
  const envPath = path.join(dataDir, ".env");
  const examplePath = path.join(rootDir, ".env.example");
  const templateDbPath = path.join(rootDir, "template.db");
  return { isPortable, dataDir, envPath, examplePath, templateDbPath };
}

export function ensureEnvFile(rootDir) {
  const { dataDir, envPath, examplePath } = resolveRuntimePaths(rootDir);
  mkdirSync(dataDir, { recursive: true });
  if (!existsSync(envPath) && existsSync(examplePath)) {
    let content = readFileSync(examplePath, "utf8");
    content = content
      .replace(/replace-with-random-jwt-secret/g, randomBytes(32).toString("hex"))
      .replace(/replace-with-random-audit-secret/g, randomBytes(32).toString("hex"))
      .replace(/replace-with-random-netease-key/g, randomBytes(32).toString("hex"))
      .replace(/replace-with-random-qqmusic-key/g, randomBytes(32).toString("hex"));
    writeFileSync(envPath, content, "utf8");
    return true;
  }
  return false;
}

export function loadEnvFile(rootDir) {
  const { envPath } = resolveRuntimePaths(rootDir);
  const parsed = {};
  if (!existsSync(envPath)) {
    return parsed;
  }
  const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    parsed[key] = value;
  }
  return parsed;
}

export function updateEnvValues(rootDir, updates) {
  ensureEnvFile(rootDir);
  const { envPath } = resolveRuntimePaths(rootDir);
  const raw = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
  const lines = raw.split(/\r?\n/);
  const remaining = new Map(Object.entries(updates));

  const nextLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return line;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) return line;
    const key = line.slice(0, eqIdx).trim();
    if (!remaining.has(key)) return line;
    const value = String(remaining.get(key));
    remaining.delete(key);
    return `${key}=${value}`;
  });

  for (const [key, value] of remaining.entries()) {
    nextLines.push(`${key}=${String(value)}`);
  }

  writeFileSync(envPath, `${nextLines.join("\n").replace(/\n+$/, "")}\n`, "utf8");
}

export function readEditableConfig(rootDir) {
  ensureEnvFile(rootDir);
  const env = loadEnvFile(rootDir);
  const providers = {};
  for (const p of EDITABLE_PROVIDERS) {
    providers[p.key] = env[`${p.key}_ENABLED`] === "true";
  }
  return {
    localPort: Number(env.LOCAL_PORT || env.WEB_PORT || 3000),
    cookieSecure: env.COOKIE_SECURE === "true",
    adminPanelEnabled: env.ADMIN_PANEL_ENABLED !== "false",
    meshEnabled: env.MESH_ENABLED === "true",
    meshRelayUrl: env.MESH_RELAY_URL || DEFAULT_MESH_RELAY_URL,
    providers
  };
}

export function ensureMeshCredentials(rootDir) {
  ensureEnvFile(rootDir);
  const env = loadEnvFile(rootDir);
  let networkName = env.MESH_NETWORK_NAME?.trim() || "";
  let networkSecret = env.MESH_NETWORK_SECRET?.trim() || "";
  const relayUrl = env.MESH_RELAY_URL?.trim() || DEFAULT_MESH_RELAY_URL;
  const updates = {};

  if (!networkName || !networkSecret) {
    const generated = generateDefaultMeshCredentials();
    networkName = networkName || generated.networkName;
    networkSecret = networkSecret || generated.networkSecret;
    updates.MESH_NETWORK_NAME = networkName;
    updates.MESH_NETWORK_SECRET = networkSecret;
  }
  if (!env.MESH_RELAY_URL) {
    updates.MESH_RELAY_URL = relayUrl;
  }
  if (Object.keys(updates).length > 0) {
    updateEnvValues(rootDir, updates);
  }
  return {
    enabled: env.MESH_ENABLED === "true",
    networkName,
    networkSecret,
    relayUrl
  };
}

export function writeEditableConfig(rootDir, payload) {
  const prev = readEditableConfig(rootDir);
  const updates = {};

  if (payload.localPort !== undefined) {
    const port = Number(payload.localPort);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      throw new Error("端口需在 1024 到 65535 之间");
    }
    updates.LOCAL_PORT = String(port);
  }

  if (typeof payload.cookieSecure === "boolean") {
    updates.COOKIE_SECURE = payload.cookieSecure ? "true" : "false";
  }

  if (typeof payload.adminPanelEnabled === "boolean") {
    updates.ADMIN_PANEL_ENABLED = payload.adminPanelEnabled ? "true" : "false";
  }

  if (typeof payload.meshEnabled === "boolean") {
    updates.MESH_ENABLED = payload.meshEnabled ? "true" : "false";
  }

  if (typeof payload.meshRelayUrl === "string") {
    updates.MESH_RELAY_URL = payload.meshRelayUrl.trim() || DEFAULT_MESH_RELAY_URL;
  }

  let needsWebRebuild = false;
  if (payload.providers && typeof payload.providers === "object") {
    for (const p of EDITABLE_PROVIDERS) {
      if (typeof payload.providers[p.key] === "boolean") {
        const nextVal = payload.providers[p.key];
        updates[`${p.key}_ENABLED`] = nextVal ? "true" : "false";
        updates[`NEXT_PUBLIC_${p.key}_ENABLED`] = nextVal ? "true" : "false";
        if (prev.providers[p.key] !== nextVal) {
          needsWebRebuild = true;
        }
      }
    }
  }

  updateEnvValues(rootDir, updates);
  return { config: readEditableConfig(rootDir), needsWebRebuild };
}

export function getLanIpv4Addresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === "IPv4" && !entry.internal) {
        addresses.push(entry.address);
      }
    }
  }
  return addresses;
}

export function getSqliteDbInfo(rootDir) {
  const { isPortable, dataDir } = resolveRuntimePaths(rootDir);
  const env = loadEnvFile(rootDir);
  let dbPath;
  if (isPortable) {
    dbPath = path.join(dataDir, "soqaro.db");
  } else {
    const url = env.DATABASE_URL || "file:../data/soqaro.db";
    const rawPath = url.startsWith("file:") ? url.slice("file:".length).split("?")[0] : "../data/soqaro.db";
    dbPath = path.isAbsolute(rawPath)
      ? rawPath
      : path.resolve(rootDir, "apps", "server", "prisma", rawPath);
  }
  const exists = existsSync(dbPath);
  let sizeBytes = 0;
  let updatedAt = null;
  if (exists) {
    const stat = statSync(dbPath);
    sizeBytes = stat.size;
    updatedAt = stat.mtime.toISOString();
  }
  return { dbPath, exists, sizeBytes, updatedAt };
}

export function ensurePortableSqliteDb(rootDir) {
  const { isPortable, dataDir, templateDbPath } = resolveRuntimePaths(rootDir);
  if (!isPortable) return null;
  mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "soqaro.db");
  if (!existsSync(dbPath)) {
    if (!existsSync(templateDbPath)) {
      throw new Error(`缺少内置数据库模板: ${templateDbPath}`);
    }
    copyFileSync(templateDbPath, dbPath);
  }
  return dbPath;
}

export function createSqliteBackup(rootDir) {
  const info = getSqliteDbInfo(rootDir);
  if (!info.exists) {
    throw new Error("数据库文件尚未生成，请先启动一次服务。");
  }
  const backupDir = path.join(path.dirname(info.dbPath), "backups");
  mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const fileName = `soqaro-backup-${stamp}.db`;
  const targetPath = path.join(backupDir, fileName);
  copyFileSync(info.dbPath, targetPath);
  return { fileName, targetPath };
}
