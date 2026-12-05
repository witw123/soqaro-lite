import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureEasyTierBinaries } from "./fetch-easytier.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const releaseDir = path.join(rootDir, "release");
const iconPath = path.join(rootDir, "apps", "desktop", "src-tauri", "icons", "icon.ico");
const cscPath = "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe";

function formatMb(filePath) {
  return `${(statSync(filePath).size / 1024 / 1024).toFixed(1)} MB`;
}

async function main() {
  if (process.platform !== "win32") {
    throw new Error("build:join-exe 仅支持在 Windows 环境下生成 .exe 产物。");
  }
  if (!existsSync(cscPath)) {
    throw new Error(`未找到 Windows 内置 C# 编译器: ${cscPath}`);
  }

  mkdirSync(releaseDir, { recursive: true });
  const bins = await ensureEasyTierBinaries("win-x64");
  const coreExe = bins["easytier-core.exe"];
  if (!coreExe || !existsSync(coreExe)) {
    throw new Error("未找到 easytier-core.exe");
  }

  const outExe = path.join(releaseDir, "Soqaro-Join.exe");
  rmSync(outExe, { force: true });

  const iconArgs = existsSync(iconPath) ? [`/win32icon:${iconPath}`] : [];
  console.log("[build:join-exe] 编译轻量访客客户端 release/Soqaro-Join.exe...");
  execFileSync(
    cscPath,
    [
      "/nologo",
      "/target:winexe",
      "/optimize+",
      ...iconArgs,
      "/r:System.Windows.Forms.dll",
      "/r:System.Drawing.dll",
      "/r:System.Web.Extensions.dll",
      `/resource:${coreExe},easytier-core.exe`,
      `/out:${outExe}`,
      path.join(rootDir, "scripts", "local-ops", "join-launcher.cs")
    ],
    { stdio: "inherit" }
  );

  console.log("==================================================");
  console.log("  Soqaro Join 轻量客户端构建完成");
  console.log(`  产物路径: ${outExe} (${formatMb(outExe)})`);
  console.log("==================================================");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
