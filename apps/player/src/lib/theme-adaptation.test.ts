import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isLightTheme,
  resolveTheme,
  togglePairedLightDarkTheme
} from "./theme-profiles";
import {
  FALLBACK_ARTWORK_PALETTE,
  buildArtworkPalette,
  withAlpha
} from "../components/player/artwork-colors";

describe("theme-profiles light/dark switching", () => {
  it("resolves explicit and system themes accurately", () => {
    expect(resolveTheme("system", true)).toBe("light");
    expect(resolveTheme("system", false)).toBe("dark");
    expect(resolveTheme("sage-light", false)).toBe("sage-light");
    expect(resolveTheme("obsidian", true)).toBe("obsidian");
  });

  it("classifies all 8 Radix themes by light/dark mode", () => {
    expect(isLightTheme("light")).toBe(true);
    expect(isLightTheme("sage-light")).toBe(true);
    expect(isLightTheme("midnight-light")).toBe(true);
    expect(isLightTheme("paper")).toBe(true);

    expect(isLightTheme("dark")).toBe(false);
    expect(isLightTheme("sage-dark")).toBe(false);
    expect(isLightTheme("obsidian")).toBe(false);
    expect(isLightTheme("midnight-dark")).toBe(false);
  });

  it("toggles paired light/dark themes bidirectionally", () => {
    expect(togglePairedLightDarkTheme("dark")).toBe("light");
    expect(togglePairedLightDarkTheme("light")).toBe("dark");
    expect(togglePairedLightDarkTheme("sage-dark")).toBe("sage-light");
    expect(togglePairedLightDarkTheme("sage-light")).toBe("sage-dark");
    expect(togglePairedLightDarkTheme("midnight-dark")).toBe("midnight-light");
    expect(togglePairedLightDarkTheme("midnight-light")).toBe("midnight-dark");
    expect(togglePairedLightDarkTheme("obsidian")).toBe("paper");
    expect(togglePairedLightDarkTheme("paper")).toBe("obsidian");
  });
});

describe("artwork palette dark/light adaptation", () => {
  it("uses theme CSS tokens when artwork colors are unavailable or disabled", () => {
    expect(FALLBACK_ARTWORK_PALETTE.background).toBe("var(--background)");
    expect(FALLBACK_ARTWORK_PALETTE.surface).toBe("var(--background-secondary)");
    expect(FALLBACK_ARTWORK_PALETTE.border).toBe("var(--surface-border)");
    expect(FALLBACK_ARTWORK_PALETTE.accent).toBe("var(--accent)");
    expect(buildArtworkPalette(null, "light")).toEqual(FALLBACK_ARTWORK_PALETTE);
    expect(buildArtworkPalette(null, "dark")).toEqual(FALLBACK_ARTWORK_PALETTE);
  });

  it("adapts extracted artwork colors cleanly for dark and light modes", () => {
    const sample = {
      dominant: { r: 220, g: 205, b: 170 },
      vivid: { r: 245, g: 235, b: 185 }
    };

    const darkPalette = buildArtworkPalette(sample, "dark");
    expect(darkPalette.surface).toMatch(/^rgba\(/);
    expect(darkPalette.background).toMatch(/^rgb\(/);

    const lightPalette = buildArtworkPalette(sample, "light");
    expect(lightPalette.background).toBe("var(--background)");
    expect(lightPalette.surface).toBe("var(--background-secondary)");
    expect(lightPalette.border).toBe("var(--surface-border)");

    // Ensure bright pastel accent is darkened for light-surface readability
    const match = lightPalette.accent.match(/rgb\((\d+)\s+(\d+)\s+(\d+)\)/);
    expect(match).not.toBeNull();
    const [, r, g, b] = match!.map(Number);
    expect(Math.max(r, g, b)).toBeLessThan(185);
  });

  it("supports both rgb strings and CSS custom properties in withAlpha", () => {
    expect(withAlpha("rgb(0 144 255)", 0.5)).toBe("rgba(0, 144, 255, 0.5)");
    expect(withAlpha("var(--accent)", 0.35)).toBe(
      "color-mix(in srgb, var(--accent) 35%, transparent)"
    );
  });
});

describe("globals.css theme & player adaptation contracts", () => {
  const css = readFileSync(
    path.resolve(__dirname, "../styles/globals.css"),
    "utf8"
  );

  it("keeps root color-scheme synced with meta tag", () => {
    expect(css).toContain("color-scheme: light dark;");
    expect(css).toContain('meta[name="color-scheme"][content="dark"]');
    expect(css).toContain('meta[name="color-scheme"][content="light"]');
  });

  it("declares custom light themes after the generic light mode block", () => {
    const genericLightIdx = css.indexOf(
      ':is(html[data-theme="light"], html[data-theme-mode="light"])'
    );
    expect(genericLightIdx).toBeGreaterThan(-1);
    for (const theme of ["sage-light", "midnight-light", "paper"]) {
      const idx = css.indexOf(`html[data-theme="${theme}"]`);
      expect(idx).toBeGreaterThan(genericLightIdx);
    }
  });

  it("adapts bottom player, mini player, and immersive overlay without breaking soft-glass", () => {
    expect(css).toContain(
      'html:not([data-ui-theme="soft-glass"]):is([data-theme="light"], [data-theme-mode="light"]) [data-testid="bottom-player"]'
    );
    expect(css).toContain(
      'html:not([data-ui-theme="soft-glass"]):is([data-theme="light"], [data-theme-mode="light"]) [data-testid="mini-player-overlay"]'
    );
    expect(css).toContain(".immersive-player-overlay [data-immersive-wash]");
    expect(css).toContain(".immersive-player-overlay [data-immersive-accent]");
    expect(css).not.toMatch(/\.immersive-player-overlay\s*\{[^}]*--foreground:\s*#ecedee/);
    expect(css).toContain("@media (prefers-reduced-transparency: reduce)");
    expect(css).toContain("@media (forced-colors: active)");
  });
});
