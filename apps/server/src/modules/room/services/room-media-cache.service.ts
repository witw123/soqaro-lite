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
  uploadedAt?: string | null;
  uploadedByUserId?: string | null;
};

export type LiteMemberReport = {
  userId: string;
  trackId: string | null;
  playbackState: string;
  audioPath: string;
  driftMs: number | null;
  bufferedSec: number | null;
  lastError: string | null;
  updatedAt: string;
};

export type LiteMemberStreamStats = {
  rangeRequests: number;
  lastStreamAt: string | null;
};

export type LiteDiagnosticEvent = {
  id: string;
  timestamp: string;
  level: "info" | "warning" | "error";
  summary: string;
};

type RoomDiagnosticsState = {
  reports: Map<string, LiteMemberReport>;
  streamStats: Map<string, LiteMemberStreamStats>;
  events: LiteDiagnosticEvent[];
};

const maxMediaBytes = 200 * 1024 * 1024;
const maxCacheFiles = 120;
const maxCacheTotalBytes = 2 * 1024 * 1024 * 1024;
const maxDiagnosticEventsPerRoom = 20;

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
  private readonly roomDiagnostics = new Map<string, RoomDiagnosticsState>();
  private eventSeq = 1;

  private getOrCreateRoomState(roomId: string): RoomDiagnosticsState {
    let state = this.roomDiagnostics.get(roomId);
    if (!state) {
      state = {
        reports: new Map(),
        streamStats: new Map(),
        events: []
      };
      this.roomDiagnostics.set(roomId, state);
    }
    return state;
  }

  private pushEvent(
    roomId: string,
    level: LiteDiagnosticEvent["level"],
    summary: string
  ) {
    const state = this.getOrCreateRoomState(roomId);
    state.events.unshift({
      id: `lite-evt-${Date.now()}-${this.eventSeq++}`,
      timestamp: new Date().toISOString(),
      level,
      summary
    });
    if (state.events.length > maxDiagnosticEventsPerRoom) {
      state.events.length = maxDiagnosticEventsPerRoom;
    }
  }

  recordUploadEvent(roomId: string, userId: string, sizeBytes: number, contentType: string) {
    const mb = (sizeBytes / (1024 * 1024)).toFixed(1);
    this.pushEvent(roomId, "info", `曲目音频已缓存至本地服务（${mb} MB，${contentType}）`);
  }

  recordStreamHit(roomId: string, userId: string, rangeHeader: string | undefined) {
    const state = this.getOrCreateRoomState(roomId);
    const current = state.streamStats.get(userId) ?? { rangeRequests: 0, lastStreamAt: null };
    const isFirstRequest = current.rangeRequests === 0;
    current.rangeRequests += 1;
    current.lastStreamAt = new Date().toISOString();
    state.streamStats.set(userId, current);
    if (isFirstRequest || !rangeHeader || rangeHeader === "bytes=0-0") {
      this.pushEvent(
        roomId,
        "info",
        `成员请求本地 HTTP 音频流（${rangeHeader ? `Range ${rangeHeader}` : "完整流"}）`
      );
    }
  }

  recordMemberReport(roomId: string, report: Omit<LiteMemberReport, "updatedAt">) {
    const state = this.getOrCreateRoomState(roomId);
    const previous = state.reports.get(report.userId);
    state.reports.set(report.userId, {
      ...report,
      updatedAt: new Date().toISOString()
    });
    if (report.lastError && report.lastError !== previous?.lastError) {
      this.pushEvent(roomId, "warning", `成员播放提示：${report.lastError}`);
    }
  }

  getRoomDiagnostics(roomId: string, trackId: string | null) {
    const state = this.roomDiagnostics.get(roomId);
    const mediaInfo = trackId ? this.getMediaInfo(roomId, trackId) : null;
    const memberIds = new Set<string>();
    if (state) {
      for (const id of state.reports.keys()) memberIds.add(id);
      for (const id of state.streamStats.keys()) memberIds.add(id);
    }
    const members = [...memberIds].map((userId) => {
      const report = state?.reports.get(userId);
      const stream = state?.streamStats.get(userId);
      return {
        userId,
        playbackState: report?.playbackState ?? "idle",
        audioPath: report?.audioPath ?? "unknown",
        driftMs: report?.driftMs ?? null,
        bufferedSec: report?.bufferedSec ?? null,
        lastError: report?.lastError ?? null,
        updatedAt: report?.updatedAt ?? stream?.lastStreamAt ?? new Date(0).toISOString(),
        rangeRequests: stream?.rangeRequests ?? 0,
        lastStreamAt: stream?.lastStreamAt ?? null
      };
    });

    return {
      mode: "local-http" as const,
      serverTime: new Date().toISOString(),
      roomId,
      currentTrackId: trackId,
      currentTrackMedia: {
        cached: Boolean(mediaInfo),
        trackId,
        sizeBytes: mediaInfo?.sizeBytes ?? null,
        contentType: mediaInfo?.contentType ?? null,
        uploadedAt: mediaInfo?.uploadedAt ?? null,
        uploadedByUserId: mediaInfo?.uploadedByUserId ?? null
      },
      members,
      recentEvents: state?.events.slice(0, 12) ?? []
    };
  }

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
    let uploadedAt: string | null = null;
    let uploadedByUserId: string | null = null;
    const metaPath = `${base}.meta.json`;
    if (existsSync(metaPath)) {
      try {
        const meta = JSON.parse(readFileSync(metaPath, "utf8")) as {
          contentType?: string;
          updatedAt?: string;
          uploadedByUserId?: string;
        };
        if (typeof meta.contentType === "string" && meta.contentType.trim()) {
          contentType = meta.contentType.trim();
        }
        if (typeof meta.updatedAt === "string") {
          uploadedAt = meta.updatedAt;
        }
        if (typeof meta.uploadedByUserId === "string") {
          uploadedByUserId = meta.uploadedByUserId;
        }
      } catch {
        // Use fallback content type.
      }
    }
    return {
      filePath,
      contentType,
      sizeBytes: stat.size,
      uploadedAt,
      uploadedByUserId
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
