import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { closeHttpServer } from "./local-ops/proxy-server.mjs";
import { startOpsServer } from "./local-ops/ops-server.mjs";
import { LocalServiceManager } from "./local-ops/service-manager.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const args = new Set(process.argv.slice(2));
const isDevMode = args.has("--dev");
const forceBuild = args.has("--build");
const autoOpen = args.has("--open");
const opsOnly = args.has("--ops-only");

function openBrowser(url) {
  if (process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", url], { stdio: "ignore", detached: true }).unref();
  } else if (process.platform === "darwin") {
    spawn("open", [url], { stdio: "ignore", detached: true }).unref();
  } else {
    spawn("xdg-open", [url], { stdio: "ignore", detached: true }).unref();
  }
}

async function main() {
  const opsPort = Number(process.env.OPS_PORT || 3099);
  const manager = new LocalServiceManager({ rootDir, isDevMode });

  const opsServer = await startOpsServer({ manager, rootDir, opsPort });
  const opsUrl = `http://127.0.0.1:${opsPort}`;
  manager.emitLog("ops", "info", `本地运维控制台已就绪: ${opsUrl}`);

  if (autoOpen) {
    openBrowser(opsUrl);
  }

  let exiting = false;
  const shutdown = async () => {
    if (exiting) return;
    exiting = true;
    await manager.stop().catch(() => undefined);
    await closeHttpServer(opsServer);
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());

  if (!opsOnly) {
    try {
      const status = await manager.start({ forceBuild });
      console.log("");
      console.log("==================================================");
      console.log("  Soqaro Lite 本地 / 局域网服务已启动");
      console.log(`  运维控制台: ${opsUrl}  (仅本机可访问)`);
      console.log(`  本机访问:   ${status.urls.local}`);
      for (const lanUrl of status.urls.lan) {
        console.log(`  局域网访问: ${lanUrl}`);
      }
      console.log("==================================================");
      console.log("");
    } catch {
      console.error(`[soqaro-lite] 服务启动失败，请在运维控制台查看日志: ${opsUrl}`);
    }
  }
}

main().catch((err) => {
  console.error("[soqaro-lite] 启动器异常:", err);
  process.exit(1);
});
