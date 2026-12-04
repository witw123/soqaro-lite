import http from "node:http";
import net from "node:net";

function isBackendPath(urlPath) {
  return (
    urlPath === "/health" ||
    urlPath.startsWith("/health/") ||
    urlPath.startsWith("/v1/") ||
    urlPath === "/v1" ||
    urlPath.startsWith("/ws/") ||
    urlPath === "/ws" ||
    urlPath === "/metrics"
  );
}

function normalizeClientIp(rawIp) {
  if (!rawIp) return "unknown";
  if (rawIp === "::1") return "127.0.0.1";
  if (rawIp.startsWith("::ffff:")) return rawIp.slice(7);
  return rawIp;
}

function parseDeviceLabel(uaRaw) {
  const ua = String(uaRaw || "");
  if (!ua) return "未知设备";

  let os = "其他设备";
  if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone/i.test(ua)) os = "iPhone";
  else if (/iPad/i.test(ua)) os = "iPad";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Macintosh|Mac OS X/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  let app = "";
  if (/; wv\)/i.test(ua) || /Soqaro/i.test(ua)) app = "App";
  else if (/Edg\//i.test(ua)) app = "Edge";
  else if (/Chrome\//i.test(ua)) app = "Chrome";
  else if (/Firefox\//i.test(ua)) app = "Firefox";
  else if (/Safari\//i.test(ua)) app = "Safari";

  return app ? `${os} ${app}` : os;
}

export function startReverseProxy({ listenPort, apiPort, webPort }) {
  const activeSockets = new Set();
  const clients = new Map();
  const clientRetentionMs = 5 * 60 * 1000;

  const touchClient = (ip, userAgent, { isWs = false } = {}) => {
    const now = Date.now();
    let info = clients.get(ip);
    if (!info) {
      info = {
        ip,
        isLocal: ip === "127.0.0.1",
        device: parseDeviceLabel(userAgent),
        activeSockets: 0,
        wsSockets: 0,
        lastSeenAt: now
      };
      clients.set(ip, info);
    } else {
      info.lastSeenAt = now;
      if (userAgent) {
        const parsed = parseDeviceLabel(userAgent);
        if (parsed !== "未知设备") {
          info.device = parsed;
        }
      }
    }
    if (isWs) {
      info.wsSockets += 1;
    }
    return info;
  };

  const trackSocket = (socket, ip, isWs = false) => {
    activeSockets.add(socket);
    const info = ip ? touchClient(ip, "", { isWs }) : null;
    if (info) {
      info.activeSockets += 1;
    }
    socket.once("close", () => {
      activeSockets.delete(socket);
      if (info) {
        info.activeSockets = Math.max(0, info.activeSockets - 1);
        if (isWs) {
          info.wsSockets = Math.max(0, info.wsSockets - 1);
        }
        info.lastSeenAt = Date.now();
      }
    });
  };

  const server = http.createServer((req, res) => {
    const reqUrl = req.url ?? "/";
    const clientIp = normalizeClientIp(req.socket.remoteAddress);
    touchClient(clientIp, req.headers["user-agent"]);

    const targetPort = isBackendPath(reqUrl) ? apiPort : webPort;
    const headers = {
      ...req.headers,
      "x-forwarded-host": req.headers.host ?? `localhost:${listenPort}`,
      "x-forwarded-proto": "http",
      "x-forwarded-for": clientIp
    };

    const proxyReq = http.request(
      {
        hostname: "127.0.0.1",
        port: targetPort,
        path: reqUrl,
        method: req.method,
        headers
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
        proxyRes.pipe(res);
      }
    );

    proxyReq.on("error", (err) => {
      if (!res.headersSent) {
        res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
        res.end(
          JSON.stringify({
            code: "BAD_GATEWAY",
            message: `服务正在启动或已停止: ${err.message}`
          })
        );
      } else {
        res.end();
      }
    });

    req.pipe(proxyReq);
  });

  server.on("connection", (socket) => {
    const clientIp = normalizeClientIp(socket.remoteAddress);
    trackSocket(socket, clientIp, false);
  });

  server.on("upgrade", (req, clientSocket, head) => {
    const clientIp = normalizeClientIp(req.socket.remoteAddress);
    touchClient(clientIp, req.headers["user-agent"], { isWs: false });
    trackSocket(clientSocket, clientIp, true);
    const reqUrl = req.url ?? "/";
    const targetPort = isBackendPath(reqUrl) ? apiPort : webPort;

    const upstreamSocket = net.connect(targetPort, "127.0.0.1", () => {
      const headerLines = [`${req.method} ${reqUrl} HTTP/${req.httpVersion}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        headerLines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
      }
      headerLines.push("X-Forwarded-Proto: http");
      headerLines.push(`X-Forwarded-For: ${clientIp}`);
      upstreamSocket.write(`${headerLines.join("\r\n")}\r\n\r\n`);
      if (head && head.length > 0) {
        upstreamSocket.write(head);
      }
      upstreamSocket.pipe(clientSocket);
      clientSocket.pipe(upstreamSocket);
    });
    activeSockets.add(upstreamSocket);
    upstreamSocket.once("close", () => activeSockets.delete(upstreamSocket));

    upstreamSocket.on("error", () => clientSocket.destroy());
    clientSocket.on("error", () => upstreamSocket.destroy());
  });

  server._activeSockets = activeSockets;
  server.getConnectedClients = () => {
    const now = Date.now();
    const list = [];
    for (const [ip, info] of clients.entries()) {
      if (info.activeSockets === 0 && now - info.lastSeenAt > clientRetentionMs) {
        clients.delete(ip);
        continue;
      }
      list.push({
        ip: info.ip,
        isLocal: info.isLocal,
        device: info.device,
        online: info.activeSockets > 0,
        connections: info.activeSockets,
        wsConnections: info.wsSockets,
        lastSeenAt: info.lastSeenAt
      });
    }
    return list.sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      if (a.isLocal !== b.isLocal) return a.isLocal ? -1 : 1;
      return b.lastSeenAt - a.lastSeenAt;
    });
  };

  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(listenPort, "0.0.0.0", () => resolve(server));
  });
}

export function closeHttpServer(server) {
  if (!server) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = setTimeout(finish, 1500);
    timer.unref?.();

    server.close(() => {
      clearTimeout(timer);
      finish();
    });

    if (server._activeSockets) {
      for (const socket of server._activeSockets) {
        try {
          socket.destroy();
        } catch {}
      }
      server._activeSockets.clear();
    }
    server.closeAllConnections?.();
  });
}
