import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  alignLyricLines,
  getActiveLyricIndex,
  getDisplayWords,
  getWordProgress,
  parseLyrics,
  selectBestLyrics
} from "./lyrics";

describe("lyrics parser & karaoke renderer", () => {
  it("parses LRC timestamps and estimates smooth display words", () => {
    const lines = parseLyrics("[00:01.00]晴天\n[00:04.00]刮风这天");
    expect(lines).toHaveLength(2);
    expect(lines[0].timeMs).toBe(1000);
    expect(getActiveLyricIndex(lines, 2500)).toBe(0);
    const words = getDisplayWords(lines, 0);
    expect(words.length).toBe(2);
    expect(getWordProgress(words[0], 1750)).toBeCloseTo(0.5, 2);
  });

  it("parses YRC word-synced lyrics and aligns translations", () => {
    const yrc = "[1000,2000](1000,1000,0)你(2000,1000,0)好";
    const tr = "[00:01.10]Hello";
    const best = selectBestLyrics({ wordSyncedLyric: yrc, plainLyric: "[00:01.00]你好" });
    expect(best).toBe(yrc);
    const primary = parseLyrics(best);
    expect(primary[0].words).toHaveLength(2);
    const aligned = alignLyricLines(primary, parseLyrics(tr));
    expect(aligned[0]?.text).toBe("Hello");
  });

  it("never combines color:transparent with currentColor in karaoke gradients", () => {
    const overlaySrc = readFileSync(
      path.resolve(__dirname, "../components/player/RoomLyricsPanel.tsx"),
      "utf8"
    );
    const desktopSrc = readFileSync(
      path.resolve(__dirname, "../components/DesktopLyricsWindow.tsx"),
      "utf8"
    );
    expect(overlaySrc).toContain("var(--lyric-active-ink, var(--foreground))");
    expect(overlaySrc).toContain('WebkitTextFillColor: "transparent"');
    expect(overlaySrc).not.toContain("linear-gradient(to right, currentColor");
    expect(desktopSrc).toContain('WebkitTextFillColor: "transparent"');
    expect(desktopSrc).not.toContain("linear-gradient(to right, currentColor");
  });
});
