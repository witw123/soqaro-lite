import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const desktopDir = path.join(rootDir, "apps", "desktop");
const tauriDir = path.join(desktopDir, "src-tauri");
const playerDistDir = path.join(rootDir, "apps", "player", "dist");
const releaseDir = path.join(rootDir, "release");

const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
const version = pkg.version || "3.0.0";

function run(command, args, cwd = rootDir) {
  console.log(`\n> ${command} ${args.join(" ")}`);
  const isWin = process.platform === "win32";
  const result = isWin
    ? spawnSync("cmd.exe", ["/d", "/s", "/c", command, ...args], {
        cwd,
        stdio: "inherit"
      })
    : spawnSync(command, args, {
        cwd,
        stdio: "inherit"
      });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function findNsisInstaller(dir) {
  if (!fs.existsSync(dir)) return null;
  const entries = fs.readdirSync(dir);
  const setup = entries.find((f) => f.toLowerCase().endsWith("-setup.exe"));
  return setup ? path.join(dir, setup) : null;
}

console.log(`=== Building Soqaro Lite v${version} (Windows Installer + Portable EXE) ===`);

// 1. Build reusable sync-room package + Vite player frontend
run("pnpm", ["--filter", "@soqaro/sync-room", "build"]);
run("pnpm", ["--filter", "@soqaro/player", "build"]);

// 2. Build Tauri native desktop binary + NSIS standard installer
run("pnpm", ["--filter", "@soqaro/desktop", "exec", "tauri", "build", "--bundles", "nsis"]);

// 3. Stage both deliverables in release/
fs.mkdirSync(releaseDir, { recursive: true });

const targetReleaseDir = path.join(tauriDir, "target", "release");
const nativeExePath = path.join(targetReleaseDir, "soqaro-desktop.exe");
if (!fs.existsSync(nativeExePath)) {
  console.error(`ERROR: Expected native binary at ${nativeExePath}`);
  process.exit(1);
}

// Deliverable A: Tauri NSIS standard installer
const nsisDir = path.join(targetReleaseDir, "bundle", "nsis");
const nsisSource = findNsisInstaller(nsisDir);
const nsisDest = path.join(releaseDir, `Soqaro-Lite-${version}-x64-Setup.exe`);
if (nsisSource) {
  fs.copyFileSync(nsisSource, nsisDest);
  console.log(`NSIS Installer -> ${nsisDest}`);
} else {
  console.warn(`WARNING: NSIS installer not found in ${nsisDir}`);
}

// Deliverable B: Portable zero-install folder + standalone exe + zip
const portableDir = path.join(releaseDir, "soqaro-lite-portable");
fs.rmSync(portableDir, { recursive: true, force: true });
fs.mkdirSync(portableDir, { recursive: true });

const portableExePath = path.join(portableDir, "Soqaro-Lite.exe");
fs.copyFileSync(nativeExePath, portableExePath);
fs.cpSync(playerDistDir, path.join(portableDir, "player-dist"), { recursive: true });
fs.writeFileSync(
  path.join(portableDir, "portable.txt"),
  "This marker keeps Soqaro Lite user data inside ./data next to Soqaro-Lite.exe.\n",
  "utf8"
);

const portableZipPath = path.join(releaseDir, `Soqaro-Lite-${version}-Portable-win-x64.zip`);
fs.rmSync(portableZipPath, { force: true });
if (process.platform === "win32") {
  execFileSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `Compress-Archive -Path '${portableDir}\\*' -DestinationPath '${portableZipPath}' -Force`
    ],
    { stdio: "inherit" }
  );
}

const exeSizeMb = (fs.statSync(portableExePath).size / (1024 * 1024)).toFixed(2);
console.log(`\n=== Build Complete ===`);
console.log(`Portable EXE  : ${portableExePath} (${exeSizeMb} MB)`);
if (fs.existsSync(portableZipPath)) {
  const zipSizeMb = (fs.statSync(portableZipPath).size / (1024 * 1024)).toFixed(2);
  console.log(`Portable ZIP  : ${portableZipPath} (${zipSizeMb} MB)`);
}
if (fs.existsSync(nsisDest)) {
  const setupSizeMb = (fs.statSync(nsisDest).size / (1024 * 1024)).toFixed(2);
  console.log(`NSIS Installer: ${nsisDest} (${setupSizeMb} MB)`);
}
