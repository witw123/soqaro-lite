import { describe, expect, it } from "vitest";
import { ClockOffsetTracker, resolveAuthoritativePositionMs } from "./clock";
import type { SyncPlaybackClock } from "./protocol";

describe("ClockOffsetTracker", () => {
  it("estimates server-client clock offset accurately and rejects high-RTT outliers", () => {
    const tracker = new ClockOffsetTracker();
    // True offset = +500ms (server is 500ms ahead of client)
    tracker.recordSample(1000, 1510, 1512, 1022); // RTT = 20ms, offset = +500ms
    tracker.recordSample(2000, 2508, 2510, 2020); // RTT = 18ms, offset = +499ms
    // Outlier spike with huge RTT = 2500ms should be ignored
    tracker.recordSample(3000, 4000, 4000, 5500);
    expect(Math.round(tracker.getOffsetMs())).toBeGreaterThanOrEqual(498);
    expect(Math.round(tracker.getOffsetMs())).toBeLessThanOrEqual(501);
  });
});

describe("resolveAuthoritativePositionMs", () => {
  const baseClock: SyncPlaybackClock = {
    status: "playing",
    trackId: "t1",
    queueItemId: "q1",
    positionMs: 10_000,
    anchorServerMs: 50_000,
    mode: "sequence",
    revision: 2,
    mediaEpoch: 1
  };

  it("advances position while playing using estimated server clock", () => {
    // Client clock is 500ms behind server -> clientNow 52_000 => serverNow 52_500 => elapsed 2_500
    expect(resolveAuthoritativePositionMs(baseClock, 52_000, 500, 200_000)).toBe(12_500);
  });

  it("clamps position to track duration and holds steady when paused", () => {
    expect(resolveAuthoritativePositionMs(baseClock, 500_000, 0, 180_000)).toBe(180_000);
    expect(
      resolveAuthoritativePositionMs({ ...baseClock, status: "paused" }, 80_000, 0, 180_000)
    ).toBe(10_000);
  });
});
