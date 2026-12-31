import { resolveAuthoritativePositionMs } from "./clock";
import type { SyncPlaybackClock, SyncRoomSnapshot, SyncTrack } from "./protocol";

export interface AudioSyncAdapter {
  loadTrack(
    track: SyncTrack,
    options: { startPositionSec: number; autoplay: boolean; refresh?: boolean }
  ): Promise<void>;
  play(): Promise<boolean>;
  pause(): void;
  seek(positionSec: number): void;
  setPlaybackRate(rate: number): void;
  getCurrentTimeSec(): number;
  isPaused(): boolean;
  isReady(): boolean;
  isSeeking(): boolean;
  getLoadedTrackId(): string | null;
  unload(): void;
}

export interface DriftControllerOptions {
  softSyncThresholdSec?: number;
  hardSeekThresholdSec?: number;
  pausedSeekThresholdSec?: number;
  intervalMs?: number;
  now?: () => number;
  onAutoplayBlocked?: (blocked: boolean) => void;
  onDriftSample?: (driftMs: number) => void;
  onError?: (message: string | null) => void;
}

const DEFAULT_SOFT_SYNC_THRESHOLD_SEC = 0.25;
const DEFAULT_HARD_SEEK_THRESHOLD_SEC = 2.0;
const DEFAULT_PAUSED_SEEK_THRESHOLD_SEC = 0.4;
const DEFAULT_INTERVAL_MS = 1_000;

/**
 * Synchronizes a host player (through `AudioSyncAdapter`) to an authoritative
 * `SyncRoomSnapshot` playback clock without stuttering:
 * - Only hard-seeks on track changes, explicit seek commands, or drift >= 2.0s
 * - Smoothly nudges playbackRate (0.97x / 1.03x) for 0.25s..2.0s drift
 * - Avoids redundant seek loops when readyState/metadata settles close to target
 */
export class PlaybackDriftController {
  private readonly softSyncThresholdSec: number;
  private readonly hardSeekThresholdSec: number;
  private readonly pausedSeekThresholdSec: number;
  private readonly intervalMs: number;
  private readonly now: () => number;
  private readonly onAutoplayBlocked?: (blocked: boolean) => void;
  private readonly onDriftSample?: (driftMs: number) => void;
  private readonly onError?: (message: string | null) => void;

  private latestSnapshot: SyncRoomSnapshot | null = null;
  private clockOffsetMs = 0;
  private loadedEpochKey: string | null = null;
  private lastAppliedRevision = -1;
  private loadSeq = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly adapter: AudioSyncAdapter,
    options: DriftControllerOptions = {}
  ) {
    this.softSyncThresholdSec = options.softSyncThresholdSec ?? DEFAULT_SOFT_SYNC_THRESHOLD_SEC;
    this.hardSeekThresholdSec = options.hardSeekThresholdSec ?? DEFAULT_HARD_SEEK_THRESHOLD_SEC;
    this.pausedSeekThresholdSec = options.pausedSeekThresholdSec ?? DEFAULT_PAUSED_SEEK_THRESHOLD_SEC;
    this.intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
    this.now = options.now ?? (() => Date.now());
    this.onAutoplayBlocked = options.onAutoplayBlocked;
    this.onDriftSample = options.onDriftSample;
    this.onError = options.onError;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.tickDriftCorrection();
    }, this.intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.latestSnapshot = null;
    this.loadedEpochKey = null;
    this.lastAppliedRevision = -1;
    this.loadSeq += 1;
    this.adapter.setPlaybackRate(1);
    this.onAutoplayBlocked?.(false);
  }

  setClockOffsetMs(offsetMs: number): void {
    this.clockOffsetMs = offsetMs;
  }

  async applySnapshot(snapshot: SyncRoomSnapshot, clockOffsetMs?: number): Promise<void> {
    this.latestSnapshot = snapshot;
    if (typeof clockOffsetMs === "number" && Number.isFinite(clockOffsetMs)) {
      this.clockOffsetMs = clockOffsetMs;
    }

    const playback = snapshot.playback;
    const track = playback.trackId
      ? snapshot.tracks.find((item) => item.id === playback.trackId) ?? null
      : null;

    if (!track || playback.status === "idle") {
      this.loadedEpochKey = null;
      this.lastAppliedRevision = playback.revision;
      this.adapter.setPlaybackRate(1);
      this.adapter.unload();
      this.onAutoplayBlocked?.(false);
      return;
    }

    const targetSec = this.computeTargetSec(playback, track);
    const epochKey = `${track.id}:${playback.mediaEpoch}`;
    const isNewTrackOrEpoch =
      this.loadedEpochKey !== epochKey || this.adapter.getLoadedTrackId() !== track.id;

    if (isNewTrackOrEpoch) {
      const seq = ++this.loadSeq;
      this.loadedEpochKey = epochKey;
      this.lastAppliedRevision = playback.revision;
      this.adapter.setPlaybackRate(1);
      this.onError?.(null);
      try {
        await this.adapter.loadTrack(track, {
          startPositionSec: targetSec,
          autoplay: playback.status === "playing"
        });
      } catch (error) {
        if (seq !== this.loadSeq) return;
        this.loadedEpochKey = null;
        this.onError?.(error instanceof Error ? error.message : "加载同步音频失败。");
        return;
      }
      if (seq !== this.loadSeq) return;
      await this.reconcileTransport(playback, track, true);
      return;
    }

    const revisionAdvanced = playback.revision !== this.lastAppliedRevision;
    this.lastAppliedRevision = playback.revision;
    await this.reconcileTransport(playback, track, revisionAdvanced);
  }

  async forceResync(): Promise<void> {
    if (!this.latestSnapshot) return;
    const playback = this.latestSnapshot.playback;
    const track = playback.trackId
      ? this.latestSnapshot.tracks.find((item) => item.id === playback.trackId) ?? null
      : null;
    if (!track) return;
    await this.reconcileTransport(playback, track, true);
  }

  tickDriftCorrection(): void {
    const snapshot = this.latestSnapshot;
    if (!snapshot || snapshot.playback.status !== "playing") return;
    if (this.adapter.isPaused() || this.adapter.isSeeking() || !this.adapter.isReady()) return;

    const track = snapshot.playback.trackId
      ? snapshot.tracks.find((item) => item.id === snapshot.playback.trackId) ?? null
      : null;
    if (!track) return;

    const targetSec = this.computeTargetSec(snapshot.playback, track);
    const signedDriftSec = this.adapter.getCurrentTimeSec() - targetSec;
    const absDriftSec = Math.abs(signedDriftSec);
    this.onDriftSample?.(Math.round(signedDriftSec * 1000));

    if (absDriftSec >= this.hardSeekThresholdSec) {
      this.adapter.setPlaybackRate(1);
      this.adapter.seek(targetSec);
      return;
    }

    if (absDriftSec >= this.softSyncThresholdSec) {
      this.adapter.setPlaybackRate(signedDriftSec < 0 ? 1.03 : 0.97);
      return;
    }

    this.adapter.setPlaybackRate(1);
  }

  private async reconcileTransport(
    playback: SyncPlaybackClock,
    track: SyncTrack,
    explicitChange: boolean
  ): Promise<void> {
    const targetSec = this.computeTargetSec(playback, track);

    if (playback.status !== "playing") {
      this.adapter.setPlaybackRate(1);
      if (!this.adapter.isPaused()) {
        this.adapter.pause();
      }
      if (
        this.adapter.isReady() &&
        Math.abs(this.adapter.getCurrentTimeSec() - targetSec) > this.pausedSeekThresholdSec
      ) {
        this.adapter.seek(targetSec);
      }
      this.onAutoplayBlocked?.(false);
      return;
    }

    if (this.adapter.isReady()) {
      const driftSec = Math.abs(this.adapter.getCurrentTimeSec() - targetSec);
      // Avoid stuttering: only hard-seek on explicit revision changes if drift > 0.6s,
      // or during steady playback if drift >= hardSeekThresholdSec.
      const threshold = explicitChange ? 0.6 : this.hardSeekThresholdSec;
      if (driftSec >= threshold) {
        this.adapter.setPlaybackRate(1);
        this.adapter.seek(targetSec);
      }
    }

    if (!this.adapter.isPaused()) {
      this.onAutoplayBlocked?.(false);
      return;
    }

    const played = await this.adapter.play();
    this.onAutoplayBlocked?.(!played);
  }

  private computeTargetSec(playback: SyncPlaybackClock, track: SyncTrack): number {
    const ms = resolveAuthoritativePositionMs(
      playback,
      this.now(),
      this.clockOffsetMs,
      track.durationMs
    );
    return ms / 1000;
  }
}
