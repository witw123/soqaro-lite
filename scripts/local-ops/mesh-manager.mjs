import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  DEFAULT_MESH_RELAY_URL,
  encodeMeshInviteCode,
  HOST_MESH_SERVICE_IP,
  HOST_MESH_VIRTUAL_IP
} from "./mesh-code.mjs";

const isWindows = process.platform === "win32";
const RPC_PORTAL_ADDR = "127.0.0.1:15888";

function killTree(proc) {
  if (!proc || proc.exitCode !== null || !proc.pid) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    if (isWindows) {
      const killer = spawn("taskkill", ["/PID", String(proc.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true
      });
      killer.on("exit", () => resolve());
      killer.on("error", () => {
        try {
          proc.kill("SIGKILL");
        } catch {}
        resolve();
      });
    } else {
      try {
        proc.kill("SIGTERM");
      } catch {}
      setTimeout(() => {
        if (proc.exitCode === null) {
          try {
            proc.kill("SIGKILL");
          } catch {}
        }
        resolve();
      }, 1200);
    }
  });
}

function resolveEasyTierPaths(rootDir, isPortable) {
  const exeCore = isWindows ? "easytier-core.exe" : "easytier-core";
  const exeCli = isWindows ? "easytier-cli.exe" : "easytier-cli";
  const candidates = isPortable
    ? [
        path.resolve(rootDir, "..", "runtime", "easytier"),
        path.join(rootDir, "runtime", "easytier")
      ]
    : [
        path.join(rootDir, "scripts", "local-ops", "bin"),
        path.join(rootDir, ".cache", "easytier", "v2.6.4", "win-x64")
      ];

  for (const dir of candidates) {
    const corePath = path.join(dir, exeCore);
    if (existsSync(corePath)) {
      const cliPath = path.join(dir, exeCli);
      return {
        corePath,
        cliPath: existsSync(cliPath) ? cliPath : null
      };
    }
  }
  return { corePath: null, cliPath: null };
}

export class EasyTierMeshManager {
  constructor({ rootDir, isPortable, emitLog, onStatusChange }) {
    this.rootDir = rootDir;
    this.isPortable = isPortable;
    this.emitLog = emitLog;
    this.onStatusChange = onStatusChange;

    this.state = "stopped"; // stopped | starting | running | error
    this.lastError = null;
    this.proc = null;
    this.pollTimer = null;
    this.activeConfig = null;
    this.peers = [];
    this.startedAt = null;
    this.stopping = false;
  }

  getStatus() {
    const { corePath } = resolveEasyTierPaths(this.rootDir, this.isPortable);
    const inviteCode =
      this.activeConfig && this.activeConfig.networkName && this.activeConfig.networkSecret
        ? encodeMeshInviteCode({
            networkName: this.activeConfig.networkName,
            networkSecret: this.activeConfig.networkSecret,
            hostPort: this.activeConfig.hostPort ?? 3000,
            relayUrl: this.activeConfig.relayUrl ?? DEFAULT_MESH_RELAY_URL,
            hostIp: HOST_MESH_SERVICE_IP
          })
        : null;

    return {
      available: Boolean(corePath),
      state: this.state,
      lastError: this.lastError,
      virtualIp: HOST_MESH_VIRTUAL_IP,
      relayUrl: this.activeConfig?.relayUrl ?? DEFAULT_MESH_RELAY_URL,
      networkName: this.activeConfig?.networkName ?? null,
      inviteCode,
      peers: this.peers,
      startedAt: this.startedAt
    };
  }

  setState(nextState, errorMessage = null) {
    this.state = nextState;
    this.lastError = errorMessage;
    this.onStatusChange?.();
  }

  async start({ networkName, networkSecret, hostPort = 3000, relayUrl = DEFAULT_MESH_RELAY_URL }) {
    await this.stop();

    const { corePath, cliPath } = resolveEasyTierPaths(this.rootDir, this.isPortable);
    if (!corePath) {
      const msg = "未找到内置 easytier-core 程序，请先执行构建或运行 scripts/fetch-easytier.mjs";
      this.setState("error", msg);
      this.emitLog("mesh", "error", msg);
      return false;
    }

    this.stopping = false;
    this.peers = [];
    this.activeConfig = {
      networkName,
      networkSecret,
      hostPort,
      relayUrl: relayUrl || DEFAULT_MESH_RELAY_URL
    };
    this.setState("starting", null);

    const hostname = `soqaro-host-${os.hostname().replace(/[^a-zA-Z0-9-]/g, "").slice(0, 16) || "pc"}`;
    const args = [
      "--no-tun",
      "--use-smoltcp",
      "true",
      "--ipv4",
      HOST_MESH_VIRTUAL_IP,
      "--hostname",
      hostname,
      "--network-name",
      networkName,
      "--network-secret",
      networkSecret,
      "-n",
      `127.0.0.1/32->${HOST_MESH_SERVICE_IP}/32`,
      "-p",
      this.activeConfig.relayUrl,
      "--rpc-portal",
      RPC_PORTAL_ADDR
    ];

    this.emitLog("mesh", "info", `正在启动 EasyTier 用户态组网 (${HOST_MESH_VIRTUAL_IP}, 节点: ${this.activeConfig.relayUrl})...`);

    const child = spawn(corePath, args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    this.proc = child;

    child.stdout?.on("data", (chunk) => {
      const text = chunk.toString("utf8").trim();
      if (text) {
        this.emitLog("mesh", "info", text);
      }
    });
    child.stderr?.on("data", (chunk) => {
      const text = chunk.toString("utf8").trim();
      if (text) {
        this.emitLog("mesh", "warn", text);
      }
    });
    child.on("error", (err) => {
      if (this.proc !== child) return;
      this.setState("error", `EasyTier 启动失败: ${err.message}`);
      this.emitLog("mesh", "error", `EasyTier 启动失败: ${err.message}`);
    });
    child.on("exit", (code) => {
      if (this.proc !== child) return;
      this.proc = null;
      this.stopPolling();
      this.peers = [];
      if (!this.stopping) {
        this.setState("error", `EasyTier 进程意外退出 (code=${code})`);
        this.emitLog("mesh", "error", `EasyTier 进程意外退出 (code=${code})`);
      }
    });

    // Give easytier-core a brief moment to bind its userspace stack & RPC portal.
    await new Promise((r) => setTimeout(r, 900));
    if (this.proc !== child || child.exitCode !== null) {
      return false;
    }

    this.startedAt = Date.now();
    this.setState("running", null);
    this.emitLog("mesh", "info", "EasyTier 原生虚拟局域网已就绪，可复制联机码邀请成员。");

    if (cliPath) {
      this.startPolling(cliPath);
    }
    return true;
  }

  startPolling(cliPath) {
    this.stopPolling();
    const poll = () => {
      if (this.state !== "running" || !this.proc) return;
      execFile(
        cliPath,
        ["-p", RPC_PORTAL_ADDR, "-o", "json", "peer"],
        { timeout: 3000, windowsHide: true },
        (err, stdout) => {
          if (err || !stdout || this.state !== "running") return;
          try {
            const parsed = JSON.parse(stdout);
            if (!Array.isArray(parsed)) return;
            const nextPeers = parsed
              .filter((p) => p && p.ipv4 && p.ipv4 !== HOST_MESH_VIRTUAL_IP && !String(p.hostname || "").startsWith("PublicServer"))
              .map((p) => {
                const cost = String(p.cost ?? "");
                const isDirect = cost === "p2p" || cost === "1" || String(p.tunnel_proto ?? "").includes("udp");
                const latency = Number.parseFloat(String(p.lat_ms ?? ""));
                return {
                  hostname: String(p.hostname || p.ipv4),
                  ipv4: String(p.ipv4),
                  mode: isDirect ? "P2P 直连" : "中继",
                  tunnelProto: String(p.tunnel_proto || "-"),
                  latencyMs: Number.isFinite(latency) ? Math.round(latency) : null
                };
              });
            this.peers = nextPeers;
            this.onStatusChange?.();
          } catch {
            // Ignore malformed transient RPC output.
          }
        }
      );
    };
    poll();
    this.pollTimer = setInterval(poll, 5000);
  }

  stopPolling() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async stop() {
    this.stopping = true;
    this.stopPolling();
    const current = this.proc;
    this.proc = null;
    if (current) {
      await killTree(current);
    }
    this.peers = [];
    this.startedAt = null;
    if (this.state !== "stopped") {
      this.setState("stopped", null);
    }
  }
}
