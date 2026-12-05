import { randomBytes } from "node:crypto";

export const DEFAULT_MESH_RELAY_URL = "tcp://public.easytier.cn:11010";
export const HOST_MESH_VIRTUAL_IP = "10.144.144.1";
export const HOST_MESH_SERVICE_IP = "10.144.145.1";
const INVITE_PREFIX = "soqaro-mesh://v1/";

export function generateDefaultMeshCredentials() {
  const networkName = `soqaro-${randomBytes(4).toString("hex")}`;
  const networkSecret = randomBytes(12).toString("base64url");
  return { networkName, networkSecret };
}

export function encodeMeshInviteCode({
  networkName,
  networkSecret,
  hostPort = 3000,
  relayUrl = DEFAULT_MESH_RELAY_URL,
  hostIp = HOST_MESH_SERVICE_IP
}) {
  const name = String(networkName ?? "").trim();
  const secret = String(networkSecret ?? "").trim();
  const port = Number(hostPort);
  const relay = String(relayUrl ?? DEFAULT_MESH_RELAY_URL).trim() || DEFAULT_MESH_RELAY_URL;
  const ip = String(hostIp ?? HOST_MESH_SERVICE_IP).trim() || HOST_MESH_SERVICE_IP;

  if (!name || !secret) {
    throw new Error("缺少组网名称或密钥");
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("宿主机端口无效");
  }

  const payload = { n: name, s: secret, p: port, r: relay, h: ip };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${INVITE_PREFIX}${encoded}`;
}

export function decodeMeshInviteCode(rawCode) {
  const trimmed = String(rawCode ?? "").trim();
  if (!trimmed.startsWith(INVITE_PREFIX)) {
    throw new Error("无效的联机码格式（应以 soqaro-mesh://v1/ 开头）");
  }
  const encoded = trimmed.slice(INVITE_PREFIX.length).trim();
  if (!encoded) {
    throw new Error("联机码内容为空");
  }

  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    throw new Error("联机码解码失败，请确认复制完整");
  }

  const networkName = typeof parsed?.n === "string" ? parsed.n.trim() : "";
  const networkSecret = typeof parsed?.s === "string" ? parsed.s.trim() : "";
  const hostPort = Number(parsed?.p ?? 3000);
  const relayUrl =
    typeof parsed?.r === "string" && parsed.r.trim()
      ? parsed.r.trim()
      : DEFAULT_MESH_RELAY_URL;
  const hostIp =
    typeof parsed?.h === "string" && parsed.h.trim()
      ? parsed.h.trim()
      : HOST_MESH_SERVICE_IP;

  if (!networkName || !networkSecret) {
    throw new Error("联机码缺少网络名或密钥");
  }
  if (!Number.isInteger(hostPort) || hostPort < 1 || hostPort > 65535) {
    throw new Error("联机码端口无效");
  }

  return {
    networkName,
    networkSecret,
    hostPort,
    relayUrl,
    hostIp
  };
}
