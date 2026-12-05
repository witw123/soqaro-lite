import { createReadStream, readFileSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createSqliteBackup,
  EDITABLE_PROVIDERS,
  readEditableConfig,
  writeEditableConfig
} from "./env-store.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const htmlPath = path.join(__dirname, "ops-ui.html");

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 256 * 1024) {
        reject(new Error("请求体过大"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8").trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error("无效的 JSON 格式"));
      }
    });
    req.on("error", reject);
  });
}

export function startOpsServer({ manager, rootDir, opsPort = 3099 }) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${opsPort}`);
    const pathname = url.pathname;

    try {
      if (req.method === "GET" && pathname === "/") {
        const html = readFileSync(htmlPath, "utf8");
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store"
        });
        res.end(html);
        return;
      }

      if (req.method === "GET" && pathname === "/api/status") {
        sendJson(res, 200, manager.getStatus());
        return;
      }

      if (req.method === "GET" && pathname === "/api/config") {
        sendJson(res, 200, {
          config: readEditableConfig(rootDir),
          providersMeta: EDITABLE_PROVIDERS
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/config") {
        const body = await readJsonBody(req);
        const result = writeEditableConfig(rootDir, body);
        manager.emitLog("ops", "info", "已保存 .env 配置。");
        if (body.applyAction === "restart") {
          void manager.restart({ forceBuild: result.needsWebRebuild }).catch(() => undefined);
        }
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/control/start") {
        void manager.start().catch(() => undefined);
        sendJson(res, 202, { ok: true, status: manager.getStatus() });
        return;
      }

      if (req.method === "POST" && pathname === "/api/control/stop") {
        await manager.stop();
        sendJson(res, 200, { ok: true, status: manager.getStatus() });
        return;
      }

      if (req.method === "POST" && pathname === "/api/control/restart") {
        void manager.restart({ forceBuild: false }).catch(() => undefined);
        sendJson(res, 202, { ok: true, status: manager.getStatus() });
        return;
      }

      if (req.method === "POST" && pathname === "/api/control/rebuild") {
        void manager.restart({ forceBuild: true }).catch(() => undefined);
        sendJson(res, 202, { ok: true, status: manager.getStatus() });
        return;
      }

      if (req.method === "POST" && pathname === "/api/mesh/start") {
        const body = await readJsonBody(req);
        const status = await manager.startMesh({ relayUrl: body.relayUrl });
        sendJson(res, 200, { ok: true, status });
        return;
      }

      if (req.method === "POST" && pathname === "/api/mesh/stop") {
        const status = await manager.stopMesh();
        sendJson(res, 200, { ok: true, status });
        return;
      }

      if (req.method === "POST" && pathname === "/api/mesh/reset") {
        const status = await manager.resetMeshInviteCode();
        sendJson(res, 200, { ok: true, status });
        return;
      }

      if (req.method === "POST" && pathname === "/api/logs/clear") {
        manager.clearLogs();
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === "GET" && pathname === "/api/backup") {
        const { fileName, targetPath } = createSqliteBackup(rootDir);
        const stat = statSync(targetPath);
        manager.emitLog("ops", "info", `已创建数据库备份: ${fileName}`);
        res.writeHead(200, {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": `attachment; filename="${fileName}"`,
          "Content-Length": String(stat.size),
          "Cache-Control": "no-store"
        });
        createReadStream(targetPath).pipe(res);
        return;
      }

      if (req.method === "GET" && pathname === "/api/logs/stream") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          Connection: "keep-alive"
        });
        res.write(`event: status\ndata: ${JSON.stringify(manager.getStatus())}\n\n`);
        for (const entry of manager.getLogs()) {
          res.write(`event: log\ndata: ${JSON.stringify(entry)}\n\n`);
        }

        const unsubLog = manager.subscribeLogs((entry) => {
          res.write(`event: log\ndata: ${JSON.stringify(entry)}\n\n`);
        });
        const unsubStatus = manager.subscribeStatus((status) => {
          res.write(`event: status\ndata: ${JSON.stringify(status)}\n\n`);
        });
        const heartbeat = setInterval(() => {
          res.write(`event: status\ndata: ${JSON.stringify(manager.getStatus())}\n\n`);
        }, 3000);

        req.on("close", () => {
          clearInterval(heartbeat);
          unsubLog();
          unsubStatus();
        });
        return;
      }

      sendJson(res, 404, { error: "未找到接口" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sendJson(res, 400, { error: msg });
    }
  });

  return new Promise((resolve, reject) => {
    server.on("error", reject);
    // Bind strictly to 127.0.0.1 so LAN guests cannot access the host ops console.
    server.listen(opsPort, "127.0.0.1", () => resolve(server));
  });
}
