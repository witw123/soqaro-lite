import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

export const EASYTIER_VERSION = "v2.6.4";

const PLATFORM_SPECS = {
  "win-x64": {
    assetName: `easytier-windows-x86_64-${EASYTIER_VERSION}.zip`,
    extractFiles: [
      { match: "easytier-core.exe", targetName: "easytier-core.exe" },
      { match: "easytier-cli.exe", targetName: "easytier-cli.exe" }
    ]
  },
  "android-arm64": {
    assetName: `easytier-linux-aarch64-${EASYTIER_VERSION}.zip`,
    extractFiles: [
      { match: "easytier-core", targetName: "libeasytier_core.so" }
    ]
  }
};

function findFileRecursive(dir, fileName) {
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findFileRecursive(full, fileName);
      if (found) return found;
    } else if (entry.name.toLowerCase() === fileName.toLowerCase()) {
      return full;
    }
  }
  return null;
}

function unzipArchive(zipPath, destDir) {
  rmSync(destDir, { recursive: true, force: true });
  mkdirSync(destDir, { recursive: true });
  if (process.platform === "win32") {
    execFileSync("tar", ["-xf", zipPath, "-C", destDir], { stdio: "inherit" });
  } else {
    execFileSync("unzip", ["-o", zipPath, "-d", destDir], { stdio: "inherit" });
  }
}

async function downloadFile(url, destPath) {
  console.log(`[easytier] 下载 ${url}`);
  const res = await fetch(url, {
    redirect: "follow",
    headers: { "User-Agent": "soqaro-lite-builder/2.0" }
  });
  if (!res.ok) {
    throw new Error(`下载 EasyTier 失败 (${res.status}): ${url}`);
  }
  const arrayBuffer = await res.arrayBuffer();
  writeFileSync(destPath, Buffer.from(arrayBuffer));
}

export async function ensureEasyTierBinaries(platform, targetDir) {
  const spec = PLATFORM_SPECS[platform];
  if (!spec) {
    throw new Error(`不支持的 EasyTier 平台: ${platform}`);
  }

  const cacheDir = path.join(rootDir, ".cache", "easytier", EASYTIER_VERSION, platform);
  mkdirSync(cacheDir, { recursive: true });

  const allCached = spec.extractFiles.every((item) => {
    const p = path.join(cacheDir, item.targetName);
    return existsSync(p) && statSync(p).size > 1024 * 1024;
  });

  if (!allCached) {
    const zipPath = path.join(cacheDir, spec.assetName);
    if (!existsSync(zipPath) || statSync(zipPath).size < 1024 * 1024) {
      const mirrorBase = process.env.EASYTIER_DOWNLOAD_BASE?.trim()
        || `https://github.com/EasyTier/EasyTier/releases/download/${EASYTIER_VERSION}`;
      await downloadFile(`${mirrorBase}/${spec.assetName}`, zipPath);
    }

    const extractDir = path.join(cacheDir, "_extracted");
    unzipArchive(zipPath, extractDir);

    for (const item of spec.extractFiles) {
      const src = findFileRecursive(extractDir, item.match);
      if (!src) {
        throw new Error(`在 ${spec.assetName} 中未找到 ${item.match}`);
      }
      copyFileSync(src, path.join(cacheDir, item.targetName));
    }
    rmSync(extractDir, { recursive: true, force: true });
  }

  if (targetDir) {
    mkdirSync(targetDir, { recursive: true });
    for (const item of spec.extractFiles) {
      copyFileSync(
        path.join(cacheDir, item.targetName),
        path.join(targetDir, item.targetName)
      );
    }
  }

  const result = {};
  for (const item of spec.extractFiles) {
    result[item.targetName] = path.join(targetDir || cacheDir, item.targetName);
  }
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const platformIdx = process.argv.indexOf("--platform");
  const platform = platformIdx >= 0 ? process.argv[platformIdx + 1] : "win-x64";
  const outIdx = process.argv.indexOf("--out");
  let targetDir = outIdx >= 0 ? path.resolve(process.argv[outIdx + 1]) : null;
  if (!targetDir) {
    targetDir =
      platform === "android-arm64"
        ? path.join(rootDir, "apps", "mobile", "android", "app", "src", "main", "jniLibs", "arm64-v8a")
        : path.join(rootDir, "scripts", "local-ops", "bin");
  }
  ensureEasyTierBinaries(platform, targetDir)
    .then((paths) => {
      console.log(`[easytier] 就绪 (${platform}):`, paths);
    })
    .catch((err) => {
      console.error("[easytier] 失败:", err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
