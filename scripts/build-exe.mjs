import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureEasyTierBinaries } from "./fetch-easytier.mjs";
import { patchNextStandaloneSymlinkFallback } from "./patch-next-standalone-symlink-fallback.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const releaseDir = path.join(rootDir, "release");
const portableDir = path.join(releaseDir, "soqaro-lite-win-x64");
const appDir = path.join(portableDir, "app");
const runtimeDir = path.join(portableDir, "runtime");
const iconPath = path.join(rootDir, "apps", "desktop", "src-tauri", "icons", "icon.ico");
const cscPath = "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe";

const isWindows = process.platform === "win32";
const pnpmCmd = isWindows ? "pnpm.cmd" : "pnpm";

function run(cmd, args, options = {}) {
  console.log(`[build:exe] > ${cmd} ${args.join(" ")}`);
  const res = spawnSync(cmd, args, {
    stdio: "inherit",
    shell: isWindows && cmd.endsWith(".cmd"),
    ...options
  });
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(" ")}`);
  }
}

function formatMb(filePath) {
  const bytes = statSync(filePath).size;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function main() {
  if (!isWindows) {
    throw new Error("build:exe 仅支持在 Windows 环境下生成 .exe 产物。");
  }
  if (!existsSync(cscPath)) {
    throw new Error(`未找到 Windows 内置 C# 编译器: ${cscPath}`);
  }
  await patchNextStandaloneSymlinkFallback();

  const pkg = JSON.parse(readFileSync(path.join(rootDir, "package.json"), "utf8"));
  const buildEnv = {
    ...process.env,
    NODE_ENV: "production",
    SOQARO_BUILD_PORTABLE: "1",
    NEXT_PUBLIC_API_BASE_URL: "",
    NEXT_PUBLIC_WS_URL: "",
    NEXT_PUBLIC_SOCKET_PATH: "/ws/socket.io",
    NEXT_PUBLIC_STUN_URL: "stun:stun.miwifi.com:3478",
    NEXT_PUBLIC_NETEASE_ENABLED: "true",
    NEXT_PUBLIC_QQMUSIC_ENABLED: "true",
    NEXT_PUBLIC_TAIHE_ENABLED: "true",
    NEXT_PUBLIC_MIGU_ENABLED: "true",
    NEXT_PUBLIC_KUGOU_ENABLED: "false",
    NEXT_PUBLIC_KUWO_ENABLED: "false",
    NEXT_PUBLIC_BAIDU_ENABLED: "false",
    NEXT_PUBLIC_CLIENT_TELEMETRY_ENABLED: "false"
  };

  const skipBuild = process.argv.includes("--skip-build");
  if (!skipBuild) {
    console.log("[build:exe] 1/6 构建 shared、server 与 web (standalone)...");
    run(pnpmCmd, ["--filter", "@soqaro/shared", "build"], { cwd: rootDir, env: buildEnv });
    run(pnpmCmd, ["--filter", "@soqaro/server", "build"], { cwd: rootDir, env: buildEnv });
    run(pnpmCmd, ["--filter", "@soqaro/web", "build"], { cwd: rootDir, env: buildEnv });
  } else {
    console.log("[build:exe] 1/6 跳过构建，复用已有产物...");
  }

  console.log("[build:exe] 2/6 准备便携运行时目录...");
  const existingDataDir = path.join(portableDir, "data");
  const backupDataDir = path.join(releaseDir, ".tmp-preserved-data");
  const hasExistingData = existsSync(existingDataDir);
  if (hasExistingData) {
    rmSync(backupDataDir, { recursive: true, force: true });
    cpSync(existingDataDir, backupDataDir, { recursive: true });
  }
  rmSync(portableDir, { recursive: true, force: true });
  mkdirSync(appDir, { recursive: true });
  mkdirSync(runtimeDir, { recursive: true });

  // Copy portable node.exe and EasyTier binaries
  copyFileSync(process.execPath, path.join(runtimeDir, "node.exe"));
  await ensureEasyTierBinaries("win-x64", path.join(runtimeDir, "easytier"));

  // Stage server prod dependencies (hoisted, symlink-free, without prisma CLI) + compiled dist
  const stageServerDir = path.join(appDir, "server");
  const vendorSharedDir = path.join(stageServerDir, "vendor", "shared");
  mkdirSync(vendorSharedDir, { recursive: true });
  copyFileSync(
    path.join(rootDir, "packages", "shared", "package.json"),
    path.join(vendorSharedDir, "package.json")
  );
  cpSync(
    path.join(rootDir, "packages", "shared", "dist"),
    path.join(vendorSharedDir, "dist"),
    { recursive: true }
  );

  const serverPkg = JSON.parse(
    readFileSync(path.join(rootDir, "apps", "server", "package.json"), "utf8")
  );
  const prodDeps = { ...(serverPkg.dependencies || {}) };
  delete prodDeps.prisma;
  prodDeps["@soqaro/shared"] = "file:./vendor/shared";
  writeFileSync(
    path.join(stageServerDir, "package.json"),
    JSON.stringify(
      {
        name: serverPkg.name,
        version: serverPkg.version,
        private: true,
        dependencies: prodDeps
      },
      null,
      2
    ),
    "utf8"
  );

  run(
    pnpmCmd,
    [
      "install",
      "--prod",
      "--no-lockfile",
      "--ignore-scripts",
      "--ignore-workspace",
      "--config.node-linker=hoisted"
    ],
    {
      cwd: stageServerDir,
      env: buildEnv
    }
  );
  cpSync(path.join(rootDir, "apps", "server", "dist"), path.join(stageServerDir, "dist"), {
    recursive: true
  });
  rmSync(path.join(stageServerDir, "node_modules", "@prisma", "engines"), {
    recursive: true,
    force: true
  });

  // Copy web standalone + static + public
  console.log("[build:exe] 3/6 组装 Next.js standalone 前端...");
  const stageWebDir = path.join(appDir, "web");
  const webStandaloneSrc = path.join(rootDir, "apps", "web", ".next", "standalone");
  if (!existsSync(path.join(webStandaloneSrc, "apps", "web", "server.js"))) {
    throw new Error("未找到 Next.js standalone 产物，请检查 apps/web/next.config.ts。");
  }
  cpSync(webStandaloneSrc, stageWebDir, { recursive: true, dereference: true });
  // Hoist nested .pnpm runtime packages (styled-jsx, @swc/helpers, @next/env, etc.) so
  // dereferenced Next.js standalone resolves all peer/transitive modules cleanly on Windows.
  const webNodeModulesDir = path.join(stageWebDir, "node_modules");
  const webPnpmDir = path.join(webNodeModulesDir, ".pnpm");
  if (existsSync(webPnpmDir)) {
    for (const storeEntry of readdirSync(webPnpmDir)) {
      const innerNm = path.join(webPnpmDir, storeEntry, "node_modules");
      if (!existsSync(innerNm)) continue;
      for (const pkgName of readdirSync(innerNm)) {
        const srcPkg = path.join(innerNm, pkgName);
        if (pkgName.startsWith("@")) {
          const scopeTarget = path.join(webNodeModulesDir, pkgName);
          mkdirSync(scopeTarget, { recursive: true });
          for (const scopedPkg of readdirSync(srcPkg)) {
            const dest = path.join(scopeTarget, scopedPkg);
            if (!existsSync(dest)) {
              cpSync(path.join(srcPkg, scopedPkg), dest, { recursive: true, dereference: true });
            }
          }
        } else {
          const dest = path.join(webNodeModulesDir, pkgName);
          if (!existsSync(dest)) {
            cpSync(srcPkg, dest, { recursive: true, dereference: true });
          }
        }
      }
    }
  }
  cpSync(
    path.join(rootDir, "apps", "web", ".next", "static"),
    path.join(stageWebDir, "apps", "web", ".next", "static"),
    { recursive: true }
  );
  cpSync(
    path.join(rootDir, "apps", "web", "public"),
    path.join(stageWebDir, "apps", "web", "public"),
    { recursive: true }
  );

  // Copy local-ops launcher scripts & .env.example
  const stageScriptsDir = path.join(appDir, "scripts");
  const stageOpsDir = path.join(stageScriptsDir, "local-ops");
  mkdirSync(stageOpsDir, { recursive: true });
  copyFileSync(
    path.join(rootDir, "scripts", "start-local.mjs"),
    path.join(stageScriptsDir, "start-local.mjs")
  );
  for (const file of [
    "env-store.mjs",
    "mesh-code.mjs",
    "mesh-manager.mjs",
    "proxy-server.mjs",
    "service-manager.mjs",
    "ops-server.mjs",
    "ops-ui.html"
  ]) {
    copyFileSync(
      path.join(rootDir, "scripts", "local-ops", file),
      path.join(stageOpsDir, file)
    );
  }
  copyFileSync(path.join(rootDir, ".env.example"), path.join(appDir, ".env.example"));

  // Pre-build empty SQLite template.db so runtime needs zero Prisma CLI
  console.log("[build:exe] 4/6 生成内置 SQLite 模板库 (template.db)...");
  const templateDbPath = path.join(appDir, "template.db");
  run(pnpmCmd, ["--filter", "@soqaro/server", "exec", "prisma", "db", "push", "--skip-generate"], {
    cwd: rootDir,
    env: {
      ...buildEnv,
      DATABASE_URL: `file:${templateDbPath.replace(/\\/g, "/")}`
    }
  });

  // Compile Windows tray launcher Soqaro-Lite.exe
  console.log("[build:exe] 5/6 编译系统托盘启动壳 Soqaro-Lite.exe...");
  const trayExePath = path.join(portableDir, "Soqaro-Lite.exe");
  const iconArgs = existsSync(iconPath) ? [`/win32icon:${iconPath}`] : [];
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
      `/out:${trayExePath}`,
      path.join(rootDir, "scripts", "local-ops", "tray-launcher.cs")
    ],
    { stdio: "inherit" }
  );

  // Pack single-file self-extracting Soqaro-Lite.exe
  console.log("[build:exe] 6/6 封装单文件一键启动包 release/Soqaro-Lite.exe...");
  const payloadZipPath = path.join(releaseDir, ".tmp-payload.zip");
  const tmpSfxCsPath = path.join(releaseDir, ".tmp-sfx.cs");
  const oneClickExePath = path.join(releaseDir, "Soqaro-Lite.exe");

  rmSync(payloadZipPath, { force: true });
  rmSync(oneClickExePath, { force: true });

  execFileSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('${portableDir.replace(/'/g, "''")}', '${payloadZipPath.replace(/'/g, "''")}', [System.IO.Compression.CompressionLevel]::Optimal, $false)`
    ],
    { stdio: "inherit" }
  );

  const hash = createHash("sha256")
    .update(readFileSync(payloadZipPath))
    .digest("hex")
    .slice(0, 8);
  const buildId = `v${pkg.version || "2.0.0"}-${hash}`;
  const sfxSource = readFileSync(
    path.join(rootDir, "scripts", "local-ops", "sfx-launcher.cs"),
    "utf8"
  ).replace("__SOQARO_BUILD_ID__", buildId);
  writeFileSync(tmpSfxCsPath, sfxSource, "utf8");

  execFileSync(
    cscPath,
    [
      "/nologo",
      "/target:winexe",
      "/optimize+",
      ...iconArgs,
      "/r:System.Windows.Forms.dll",
      "/r:System.Drawing.dll",
      "/r:System.IO.Compression.dll",
      "/r:System.IO.Compression.FileSystem.dll",
      `/resource:${payloadZipPath},payload.zip`,
      `/out:${oneClickExePath}`,
      tmpSfxCsPath
    ],
    { stdio: "inherit" }
  );

  rmSync(payloadZipPath, { force: true });
  rmSync(tmpSfxCsPath, { force: true });
  if (hasExistingData && existsSync(backupDataDir)) {
    cpSync(backupDataDir, existingDataDir, { recursive: true });
    rmSync(backupDataDir, { recursive: true, force: true });
  }

  console.log("");
  console.log("==================================================");
  console.log("  Soqaro Lite Windows 打包完成");
  console.log(`  1. 单文件一键版: ${oneClickExePath} (${formatMb(oneClickExePath)})`);
  console.log(`  2. 绿色便携目录: ${portableDir}\\Soqaro-Lite.exe`);
  console.log(`  构建标识: ${buildId}`);
  console.log("==================================================");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
