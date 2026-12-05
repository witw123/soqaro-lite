import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import {
  ensureEnvFile,
  ensureMeshCredentials,
  ensurePortableSqliteDb,
  getLanIpv4Addresses,
  getSqliteDbInfo,
  loadEnvFile,
  resolveRuntimePaths,
  updateEnvValues
} from "./env-store.mjs";
import { DEFAULT_MESH_RELAY_URL, generateDefaultMeshCredentials } from "./mesh-code.mjs";
import { EasyTierMeshManager } from "./mesh-manager.mjs";
import { closeHttpServer, startReverseProxy } from "./proxy-server.mjs";

const isWindows = process.platform === "win32";
const pnpmCmd = isWindows ? "pnpm.cmd" : "pnpm";
const maxLogLines = 600;

function killProcessTree(proc) {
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
      }, 1500);
    }
  });
}

async function waitForHttp(url, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

export class LocalServiceManager {
  constructor({ rootDir, isDevMode = false }) {
    this.rootDir = rootDir;
    this.isPortable = resolveRuntimePaths(rootDir).isPortable;
    this.serverDir = this.isPortable
      ? path.join(rootDir, "server")
      : path.join(rootDir, "apps", "server");
    this.webDir = this.isPortable
      ? path.join(rootDir, "web")
      : path.join(rootDir, "apps", "web");
    this.isDevMode = this.isPortable ? false : isDevMode;

    this.state = "stopped"; // stopped | building | starting | running | error
    this.lastError = null;
    this.startedAt = null;
    this.listenPort = 3000;
    this.apiPort = 3001;
    this.webPort = 3002;

    this.serverProc = null;
    this.webProc = null;
    this.proxyServer = null;
    this.stopping = false;
    this.opLock = Promise.resolve();

    this.logs = [];
    this.nextLogId = 1;
    this.logListeners = new Set();
    this.statusListeners = new Set();

    this.meshManager = new EasyTierMeshManager({
      rootDir: this.rootDir,
      isPortable: this.isPortable,
      emitLog: (source, level, text) => this.emitLog(source, level, text),
      onStatusChange: () => this.broadcastStatus()
    });
  }

  emitLog(source, level, text) {
    const lines = String(text)
      .replace(/\r\n/g, "\n")
      .split("\n")
      .filter((line) => line.length > 0);
    for (const line of lines) {
      const entry = {
        id: this.nextLogId++,
        ts: new Date().toISOString(),
        source,
        level,
        message: line
      };
      this.logs.push(entry);
      if (this.logs.length > maxLogLines) {
        this.logs.shift();
      }
      for (const listener of this.logListeners) {
        listener(entry);
      }
      const prefix = `[${source}]`;
      if (level === "error") {
        process.stderr.write(`${prefix} ${line}\n`);
      } else {
        process.stdout.write(`${prefix} ${line}\n`);
      }
    }
  }

  broadcastStatus() {
    const snapshot = this.getStatus();
    for (const listener of this.statusListeners) {
      listener(snapshot);
    }
  }

  setState(nextState, errorMessage = null) {
    this.state = nextState;
    this.lastError = errorMessage;
    this.broadcastStatus();
  }

  subscribeLogs(listener) {
    this.logListeners.add(listener);
    return () => this.logListeners.delete(listener);
  }

  subscribeStatus(listener) {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  clearLogs() {
    this.logs = [];
  }

  getLogs() {
    return this.logs;
  }

  getStatus() {
    const lanIps = getLanIpv4Addresses();
    const db = getSqliteDbInfo(this.rootDir);
    const uptimeSec =
      this.state === "running" && this.startedAt
        ? Math.floor((Date.now() - this.startedAt) / 1000)
        : 0;
    return {
      state: this.state,
      portable: this.isPortable,
      mode: this.isDevMode ? "dev" : "production",
      lastError: this.lastError,
      uptimeSec,
      ports: {
        listen: this.listenPort,
        api: this.apiPort,
        web: this.webPort
      },
      urls: {
        local: `http://localhost:${this.listenPort}`,
        lan: lanIps.map((ip) => `http://${ip}:${this.listenPort}`),
        admin: `http://localhost:${this.listenPort}/admin`
      },
      db,
      clients: this.proxyServer?.getConnectedClients?.() ?? [],
      mesh: this.meshManager.getStatus(),
      memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024)
    };
  }

  buildMergedEnv() {
    if (ensureEnvFile(this.rootDir)) {
      this.emitLog("ops", "info", "已自动生成 .env 并填充随机密钥。");
    }
    const fileEnv = loadEnvFile(this.rootDir);
    let databaseUrl = process.env.DATABASE_URL || fileEnv.DATABASE_URL || "file:../data/soqaro.db";
    if (this.isPortable) {
      const portableDbPath = ensurePortableSqliteDb(this.rootDir);
      databaseUrl = `file:${portableDbPath.replace(/\\/g, "/")}`;
    }
    return {
      ...fileEnv,
      ...process.env,
      NODE_ENV: this.isDevMode ? "development" : fileEnv.NODE_ENV || "production",
      DATABASE_URL: databaseUrl,
      TURNSTILE_ENABLED: "false",
      TURN_ENABLED: "false",
      NEXT_PUBLIC_API_BASE_URL: "",
      NEXT_PUBLIC_WS_URL: ""
    };
  }

  runLoggedCommand(cmd, args, { cwd, env, source }) {
    return new Promise((resolve, reject) => {
      const child = spawn(cmd, args, {
        cwd,
        env,
        shell: isWindows,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"]
      });
      child.stdout?.on("data", (chunk) => this.emitLog(source, "info", chunk.toString("utf8")));
      child.stderr?.on("data", (chunk) => this.emitLog(source, "warn", chunk.toString("utf8")));
      child.on("error", reject);
      child.on("exit", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`${cmd} ${args.join(" ")} 退出码 ${code}`));
      });
    });
  }

  enqueue(fn) {
    const next = this.opLock.then(fn, fn);
    this.opLock = next.catch(() => undefined);
    return next;
  }

  async bootSequence({ forceBuild = false } = {}) {
    this.stopping = false;
    const mergedEnv = this.buildMergedEnv();
    this.listenPort = Number(mergedEnv.LOCAL_PORT || mergedEnv.WEB_PORT || 3000);
    this.apiPort = Number(mergedEnv.PORT || 3001);
    this.webPort = Number(mergedEnv.INTERNAL_WEB_PORT || 3002);

    try {
      if (!this.isPortable && !this.isDevMode) {
        const serverBuilt = existsSync(path.join(this.serverDir, "dist", "main.js"));
        const webBuilt = existsSync(path.join(this.webDir, ".next", "BUILD_ID"));
        if (forceBuild || !serverBuilt || !webBuilt) {
          this.setState("building");
          this.emitLog("ops", "info", "正在构建服务端与前端（首次构建约需 1-2 分钟）...");
          await this.runLoggedCommand(pnpmCmd, ["build:local"], {
            cwd: this.rootDir,
            env: mergedEnv,
            source: "build"
          });
        }
      }

      this.setState("starting");
      if (!this.isPortable) {
        this.emitLog("ops", "info", "正在同步本地 SQLite 数据库结构...");
        await this.runLoggedCommand(pnpmCmd, ["--filter", "@soqaro/server", "db:push"], {
          cwd: this.rootDir,
          env: mergedEnv,
          source: "db"
        });
      }

      this.serverProc = this.isDevMode
        ? spawn(pnpmCmd, ["--filter", "@soqaro/server", "dev"], {
            cwd: this.rootDir,
            env: { ...mergedEnv, PORT: String(this.apiPort) },
            shell: isWindows,
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"]
          })
        : spawn(process.execPath, [path.join(this.serverDir, "dist", "main.js")], {
            cwd: this.serverDir,
            env: { ...mergedEnv, PORT: String(this.apiPort) },
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"]
          });

      this.serverProc.stdout?.on("data", (c) => this.emitLog("server", "info", c.toString("utf8")));
      this.serverProc.stderr?.on("data", (c) => this.emitLog("server", "error", c.toString("utf8")));
      this.serverProc.on("exit", (code) => {
        if (!this.stopping && code !== 0) {
          this.emitLog("ops", "error", `后端服务异常退出 (code=${code})`);
          this.setState("error", `后端服务异常退出 (code=${code})`);
        }
      });

      if (this.isPortable) {
        const standaloneServer = path.join(this.webDir, "apps", "web", "server.js");
        this.webProc = spawn(process.execPath, [standaloneServer], {
          cwd: path.join(this.webDir, "apps", "web"),
          env: { ...mergedEnv, HOSTNAME: "127.0.0.1", PORT: String(this.webPort) },
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"]
        });
      } else if (this.isDevMode) {
        this.webProc = spawn(
          pnpmCmd,
          ["--filter", "@soqaro/web", "exec", "next", "dev", "-H", "127.0.0.1", "-p", String(this.webPort)],
          { cwd: this.rootDir, env: mergedEnv, shell: isWindows, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }
        );
      } else {
        this.webProc = spawn(
          pnpmCmd,
          ["--filter", "@soqaro/web", "exec", "next", "start", "-H", "127.0.0.1", "-p", String(this.webPort)],
          { cwd: this.rootDir, env: mergedEnv, shell: isWindows, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }
        );
      }

      this.webProc.stdout?.on("data", (c) => this.emitLog("web", "info", c.toString("utf8")));
      this.webProc.stderr?.on("data", (c) => this.emitLog("web", "warn", c.toString("utf8")));
      this.webProc.on("exit", (code) => {
        if (!this.stopping && code !== 0) {
          this.emitLog("ops", "error", `前端服务异常退出 (code=${code})`);
          this.setState("error", `前端服务异常退出 (code=${code})`);
        }
      });

      this.proxyServer = await startReverseProxy({
        listenPort: this.listenPort,
        apiPort: this.apiPort,
        webPort: this.webPort
      });

      const [apiOk, webOk] = await Promise.all([
        waitForHttp(`http://127.0.0.1:${this.apiPort}/health`),
        waitForHttp(`http://127.0.0.1:${this.webPort}/app`)
      ]);

      if (!apiOk || !webOk) {
        throw new Error(`服务启动超时 (API=${apiOk}, Web=${webOk})`);
      }

      this.startedAt = Date.now();
      this.setState("running");
      this.emitLog("ops", "info", `服务已就绪: http://localhost:${this.listenPort}`);

      const meshCfg = ensureMeshCredentials(this.rootDir);
      if (meshCfg.enabled) {
        void this.meshManager.start({
          networkName: meshCfg.networkName,
          networkSecret: meshCfg.networkSecret,
          hostPort: this.listenPort,
          relayUrl: meshCfg.relayUrl
        });
      }
      return this.getStatus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.emitLog("ops", "error", `启动失败: ${msg}`);
      await this.cleanupChildren();
      this.setState("error", msg);
      throw err;
    }
  }

  start({ forceBuild = false } = {}) {
    return this.enqueue(async () => {
      if (this.state === "running" || this.state === "starting" || this.state === "building") {
        return this.getStatus();
      }
      return this.bootSequence({ forceBuild });
    });
  }

  async startMesh({ relayUrl } = {}) {
    const meshCfg = ensureMeshCredentials(this.rootDir);
    const nextRelay =
      typeof relayUrl === "string" && relayUrl.trim()
        ? relayUrl.trim()
        : meshCfg.relayUrl || DEFAULT_MESH_RELAY_URL;
    updateEnvValues(this.rootDir, {
      MESH_ENABLED: "true",
      MESH_RELAY_URL: nextRelay
    });
    await this.meshManager.start({
      networkName: meshCfg.networkName,
      networkSecret: meshCfg.networkSecret,
      hostPort: this.listenPort,
      relayUrl: nextRelay
    });
    return this.getStatus();
  }

  async stopMesh() {
    updateEnvValues(this.rootDir, { MESH_ENABLED: "false" });
    await this.meshManager.stop();
    this.emitLog("mesh", "info", "已关闭虚拟局域网联机。");
    return this.getStatus();
  }

  async resetMeshInviteCode() {
    const generated = generateDefaultMeshCredentials();
    const prev = ensureMeshCredentials(this.rootDir);
    updateEnvValues(this.rootDir, {
      MESH_NETWORK_NAME: generated.networkName,
      MESH_NETWORK_SECRET: generated.networkSecret
    });
    this.emitLog("mesh", "info", "已重置虚拟局域网联机码。");
    if (this.meshManager.state === "running" || this.meshManager.state === "starting") {
      await this.meshManager.start({
        networkName: generated.networkName,
        networkSecret: generated.networkSecret,
        hostPort: this.listenPort,
        relayUrl: prev.relayUrl
      });
    } else {
      this.broadcastStatus();
    }
    return this.getStatus();
  }

  async cleanupChildren() {
    this.stopping = true;
    await this.meshManager.stop();
    await closeHttpServer(this.proxyServer);
    this.proxyServer = null;
    await Promise.all([killProcessTree(this.serverProc), killProcessTree(this.webProc)]);
    this.serverProc = null;
    this.webProc = null;
    this.startedAt = null;
  }

  stop() {
    return this.enqueue(async () => {
      if (this.state === "stopped") {
        return this.getStatus();
      }
      this.emitLog("ops", "info", "正在停止本地服务...");
      await this.cleanupChildren();
      this.setState("stopped");
      this.emitLog("ops", "info", "服务已停止。");
      return this.getStatus();
    });
  }

  restart({ forceBuild = false } = {}) {
    return this.enqueue(async () => {
      this.emitLog("ops", "info", forceBuild ? "正在重新构建并重启服务..." : "正在重启服务...");
      await this.cleanupChildren();
      this.setState("stopped");
      return this.bootSequence({ forceBuild: this.isPortable ? false : forceBuild });
    });
  }
}
