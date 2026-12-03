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

export function startReverseProxy({ listenPort, apiPort, webPort }) {
  const activeSockets = new Set();
  const trackSocket = (socket) => {
    activeSockets.add(socket);
    socket.once("close", () => activeSockets.delete(socket));
  };

  const server = http.createServer((req, res) => {
    const reqUrl = req.url ?? "/";
    const targetPort = isBackendPath(reqUrl) ? apiPort : webPort;
    const headers = {
      ...req.headers,
      "x-forwarded-host": req.headers.host ?? `localhost:${listenPort}`,
      "x-forwarded-proto": "http",
      "x-forwarded-for": req.socket.remoteAddress ?? "127.0.0.1"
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

  server.on("connection", trackSocket);

  server.on("upgrade", (req, clientSocket, head) => {
    trackSocket(clientSocket);
    const reqUrl = req.url ?? "/";
    const targetPort = isBackendPath(reqUrl) ? apiPort : webPort;

    const upstreamSocket = net.connect(targetPort, "127.0.0.1", () => {
      const headerLines = [`${req.method} ${reqUrl} HTTP/${req.httpVersion}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        headerLines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
      }
      headerLines.push("X-Forwarded-Proto: http");
      headerLines.push(`X-Forwarded-For: ${req.socket.remoteAddress ?? "127.0.0.1"}`);
      upstreamSocket.write(`${headerLines.join("\r\n")}\r\n\r\n`);
      if (head && head.length > 0) {
        upstreamSocket.write(head);
      }
      upstreamSocket.pipe(clientSocket);
      clientSocket.pipe(upstreamSocket);
    });
    trackSocket(upstreamSocket);

    upstreamSocket.on("error", () => clientSocket.destroy());
    clientSocket.on("error", () => upstreamSocket.destroy());
  });

  server._activeSockets = activeSockets;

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
