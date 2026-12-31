import { describe, expect, it, vi } from "vitest";
import { PlaybackDriftController, type AudioSyncAdapter } from "./drift-controller";
import type { SyncRoomSnapshot } from "./protocol";

function createMockAdapter() {
  let currentTime = 0;
  let paused = true;
  let rate = 1;
  let loadedTrackId: string | null = null;
  let ready = true;

  const adapter: AudioSyncAdapter = {
    loadTrack: vi.fn(async (track, opts) => {
      loadedTrackId = track.id;
      currentTime = opts.startPositionSec;
      ready = true;
    }),
    play: vi.fn(async () => {
      paused = false;
      return true;
    }),
    pause: vi.fn(() => {
      paused = true;
    }),
    seek: vi.fn((pos) => {
      currentTime = pos;
    }),
    setPlaybackRate: vi.fn((next) => {
      rate = next;
    }),
    getCurrentTimeSec: () => currentTime,
    isPaused: () => paused,
    isReady: () => ready,
    isSeeking: () => false,
    getLoadedTrackId: () => loadedTrackId,
    unload: vi.fn(() => {
      loadedTrackId = null;
      paused = true;
    })
  };

  return {
    adapter,
    setTime: (sec: number) => {
      currentTime = sec;
    },
    getRate: () => rate
  };
}

function makeSnapshot(overrides: Partial<SyncRoomSnapshot["playback"]> = {}): SyncRoomSnapshot {
  return {
    protocolVersion: 1,
    roomId: "room-1",
    roomName: "Test Room",
    joinCode: "ABC123",
    hostId: "host",
    hostUrls: ["http://192.168.1.5:17890"],
    revision: 1,
    serverTimeMs: 100_000,
    newMemberPermissions: { playback: true, queue: true, library: true },
    members: [],
    tracks: [
      {
        id: "track-1",
        title: "晴天",
        artist: "周杰伦",
        durationMs: 269_000,
        sourceType: "bilibili",
        sourceRef: { provider: "bilibili", trackId: "BV1xx411c7mD:123" }
      }
    ],
    queue: [],
    playback: {
      status: "playing",
      trackId: "track-1",
      queueItemId: null,
      positionMs: 30_000,
      anchorServerMs: 100_000,
      mode: "sequence",
      revision: 1,
      mediaEpoch: 1,
      ...overrides
    }
  };
}

describe("PlaybackDriftController", () => {
  it("loads track on new mediaEpoch and uses soft playbackRate sync for moderate drift", async () => {
    let nowMs = 100_000;
    const mock = createMockAdapter();
    const controller = new PlaybackDriftController(mock.adapter, { now: () => nowMs });

    await controller.applySnapshot(makeSnapshot(), 0);
    expect(mock.adapter.loadTrack).toHaveBeenCalledTimes(1);
    expect(mock.adapter.play).toHaveBeenCalledTimes(1);

    // Advance clock 5s -> target = 35.0s; local player slightly behind at 34.4s (0.6s drift)
    nowMs = 105_000;
    mock.setTime(34.4);
    controller.tickDriftCorrection();
    expect(mock.getRate()).toBe(1.03);
    expect(mock.adapter.seek).not.toHaveBeenCalled();

    // Caught up within 0.1s -> back to 1.0x
    mock.setTime(34.95);
    controller.tickDriftCorrection();
    expect(mock.getRate()).toBe(1);

    // Large drift >= 2.0s -> hard seek
    mock.setTime(31.0);
    controller.tickDriftCorrection();
    expect(mock.adapter.seek).toHaveBeenCalledWith(35);
    expect(mock.getRate()).toBe(1);
  });
});
