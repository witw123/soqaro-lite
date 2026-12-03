import { Injectable, Logger } from "@nestjs/common";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";

export type RoomMediaInfo = {
  filePath: string;
  contentType: string;
  sizeBytes: number;
};

const maxMediaBytes = 200 * 1024 * 1024;
const maxCacheFiles = 120;
const maxCacheTotalBytes = 2 * 1024 * 1024 * 1024;

function sanitizeSegment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 96);
}

function resolveMediaDir(): string {
  const explicit = process.env.SOQARO_MEDIA_DIR?.trim();
  if (explicit) {
    return path.resolve(explicit);
  }
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (dbUrl && dbUrl.startsWith("file:")) {
    const rawPath = dbUrl.slice("file:".length).split("?")[0];
    if (rawPath && rawPath !== ":memory:") {
      const dbPath = path.isAbsolute(rawPath)
        ? rawPath
        : path.resolve(process.cwd(), "prisma", rawPath);
      return path.join(path.dirname(dbPath), "media");
    }
  }
  return path.resolve(process.cwd(), "data", "media");
}

@Injectable()
export class RoomMediaCacheService {
  private readonly logger = new Logger(RoomMediaCacheService.name);
  private readonly mediaDir = resolveMediaDir();

  private buildBasePath(roomId: string, trackId: string): string {
    const key = `${sanitizeSegment(roomId)}__${sanitizeSegment(trackId)}`;
    return path.join(this.mediaDir, key);
  }

  getMediaInfo(roomId: string, trackId: string): RoomMediaInfo | null {
    const base = this.buildBasePath(roomId, trackId);
    const filePath = `${base}.bin`;
    if (!existsSync(filePath)) {
      return null;
    }
    const stat = statSync(filePath);
    if (!stat.isFile() || stat.size <= 0) {
      return null;
    }
    let contentType = "audio/mpeg";
    const metaPath = `${base}.meta.json`;
    if (existsSync(metaPath)) {
      try {
        const meta = JSON.parse(readFileSync(metaPath, "utf8")) as { contentType?: string };
        if (typeof meta.contentType === "string" && meta.contentType.trim()) {
          contentType = meta.contentType.trim();
        }
      } catch {
        // Use fallback content type.
      }
    }
    return {
      filePath,
      contentType,
      sizeBytes: stat.size
    };
  }

  createMediaReadStream(filePath: string, range?: { start: number; end: number }) {
    return range
      ? createReadStream(filePath, { start: range.start, end: range.end })
      : createReadStream(filePath);
  }

  async saveMediaStream(
    roomId: string,
    trackId: string,
    source: Readable,
    contentType?: string
  ): Promise<{ sizeBytes: number; contentType: string }> {
    mkdirSync(this.mediaDir, { recursive: true });
    const base = this.buildBasePath(roomId, trackId);
    const finalPath = `${base}.bin`;
    const metaPath = `${base}.meta.json`;
    const tmpPath = `${base}.${Date.now()}.tmp`;

    const normalizedType =
      contentType?.split(";")[0]?.trim() || "audio/mpeg";

    let totalBytes = 0;
    await new Promise<void>((resolve, reject) => {
      const out = createWriteStream(tmpPath);
      let aborted = false;

      const fail = (err: Error) => {
        if (aborted) return;
        aborted = true;
        out.destroy();
        try {
          unlinkSync(tmpPath);
        } catch {}
        reject(err);
      };

      source.on("data", (chunk: Buffer) => {
        totalBytes += chunk.length;
        if (totalBytes > maxMediaBytes) {
          source.destroy();
          fail(new Error("Audio file exceeds 200MB limit."));
        }
      });
      source.on("error", fail);
      out.on("error", fail);
      out.on("finish", () => {
        if (!aborted) resolve();
      });
      source.pipe(out);
    });

    if (totalBytes <= 0) {
      try {
        unlinkSync(tmpPath);
      } catch {}
      throw new Error("Empty audio upload.");
    }

    renameSync(tmpPath, finalPath);
    writeFileSync(
      metaPath,
      JSON.stringify({
        contentType: normalizedType,
        sizeBytes: totalBytes,
        updatedAt: new Date().toISOString()
      }),
      "utf8"
    );
    this.pruneCache();
    return { sizeBytes: totalBytes, contentType: normalizedType };
  }

  private pruneCache() {
    try {
      const entries = readdirSync(this.mediaDir)
        .filter((name) => name.endsWith(".bin"))
        .map((name) => {
          const fullPath = path.join(this.mediaDir, name);
          const stat = statSync(fullPath);
          return { name, fullPath, size: stat.size, mtimeMs: stat.mtimeMs };
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs);

      let totalBytes = entries.reduce((sum, e) => sum + e.size, 0);
      for (let i = entries.length - 1; i >= 0; i--) {
        if (entries.length <= maxCacheFiles && totalBytes <= maxCacheTotalBytes) {
          break;
        }
        const victim = entries[i]!;
        totalBytes -= victim.size;
        entries.pop();
        try {
          unlinkSync(victim.fullPath);
          unlinkSync(victim.fullPath.replace(/\.bin$/, ".meta.json"));
        } catch {}
      }
    } catch (err) {
      this.logger.warn(`Failed to prune local media cache: ${String(err)}`);
    }
  }
}
