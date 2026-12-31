import type { SyncPlaybackClock } from "./protocol";

interface ClockSample {
  offsetMs: number;
  rttMs: number;
}

const MAX_CLOCK_SAMPLES = 9;
const MAX_ACCEPTED_RTT_MS = 2_000;

/**
 * Estimates `serverTimeMs - clientTimeMs` using NTP 4-timestamp exchange
 * and picks the lowest-RTT samples' median to reject LAN jitter spikes.
 */
export class ClockOffsetTracker {
  private readonly samples: ClockSample[] = [];
  private currentOffsetMs = 0;
  private lastRttMs: number | null = null;

  recordSample(
    clientSentMs: number,
    serverReceivedMs: number,
    serverSentMs: number,
    clientReceivedMs: number
  ): { offsetMs: number; rttMs: number } {
    const rttMs = Math.max(0, clientReceivedMs - clientSentMs - Math.max(0, serverSentMs - serverReceivedMs));
    const sampleOffsetMs = ((serverReceivedMs - clientSentMs) + (serverSentMs - clientReceivedMs)) / 2;

    if (rttMs > MAX_ACCEPTED_RTT_MS && this.samples.length > 0) {
      return { offsetMs: this.currentOffsetMs, rttMs };
    }

    this.samples.push({ offsetMs: sampleOffsetMs, rttMs });
    if (this.samples.length > MAX_CLOCK_SAMPLES) {
      this.samples.shift();
    }

    // Keep the fastest half of samples (minimum 1) and take their median offset.
    const sortedByRtt = [...this.samples].sort((a, b) => a.rttMs - b.rttMs);
    const bestCount = Math.max(1, Math.ceil(sortedByRtt.length / 2));
    const bestOffsets = sortedByRtt
      .slice(0, bestCount)
      .map((item) => item.offsetMs)
      .sort((a, b) => a - b);

    const mid = Math.floor(bestOffsets.length / 2);
    this.currentOffsetMs =
      bestOffsets.length % 2 === 1
        ? bestOffsets[mid]!
        : (bestOffsets[mid - 1]! + bestOffsets[mid]!) / 2;
    this.lastRttMs = rttMs;

    return { offsetMs: this.currentOffsetMs, rttMs };
  }

  getOffsetMs(): number {
    return this.currentOffsetMs;
  }

  getLastRttMs(): number | null {
    return this.lastRttMs;
  }

  reset(): void {
    this.samples.length = 0;
    this.currentOffsetMs = 0;
    this.lastRttMs = null;
  }
}

/**
 * Computes the authoritative playback position in milliseconds for the given clock
 * at local timestamp `nowClientMs`, taking into account the estimated clock offset
 * (`serverTimeMs - clientTimeMs`).
 */
export function resolveAuthoritativePositionMs(
  clock: SyncPlaybackClock,
  nowClientMs: number,
  clockOffsetMs = 0,
  trackDurationMs?: number | null
): number {
  const basePosition = Math.max(0, clock.positionMs);
  if (clock.status !== "playing") {
    return clampDuration(basePosition, trackDurationMs);
  }
  const estimatedServerNowMs = nowClientMs + clockOffsetMs;
  const elapsedMs = Math.max(0, estimatedServerNowMs - clock.anchorServerMs);
  return clampDuration(basePosition + elapsedMs, trackDurationMs);
}

function clampDuration(positionMs: number, durationMs?: number | null): number {
  if (typeof durationMs === "number" && Number.isFinite(durationMs) && durationMs > 0) {
    return Math.min(Math.max(0, positionMs), durationMs);
  }
  return Math.max(0, positionMs);
}
