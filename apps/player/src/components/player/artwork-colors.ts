import { useEffect, useMemo, useState } from "react";
import { isLightTheme, useResolvedTheme } from "@/lib/theme-profiles";
import { useSettingsStore } from "@/stores/settings-store";

export type Rgb = {
  r: number;
  g: number;
  b: number;
};

export type ExtractedArtworkColors = {
  dominant: Rgb;
  vivid: Rgb;
};

export type ArtworkPalette = {
  background: string;
  surface: string;
  border: string;
  accent: string;
  accentSoft: string;
  accentGlow: string;
};

export function sanitizeArtworkUrl(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (/^(https?:|data:image\/|blob:)/i.test(trimmed)) return trimmed;
  return null;
}

export function getArtworkSourceUrl(artworkUrl: string): string {
  return sanitizeArtworkUrl(artworkUrl) ?? "";
}

export function toCssUrlValue(raw: string | null | undefined): string | undefined {
  const safe = sanitizeArtworkUrl(raw);
  if (!safe) return undefined;
  return `url("${safe.replace(/["\\]/g, "\\$&")}")`;
}

export function withAlpha(color: string, alpha: number): string {
  const clampedAlpha = Math.max(0, Math.min(1, alpha));
  const match = color.match(/rgba?\(([^)]+)\)/i);
  if (match) {
    const channels = match[1].split(/[\s,]+/).filter(Boolean).slice(0, 3);
    if (channels.length === 3) {
      return `rgba(${channels.join(", ")}, ${clampedAlpha})`;
    }
  }
  const percent = Math.round(clampedAlpha * 100);
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`;
}

const darkBaseColor: Rgb = { r: 5, g: 8, b: 13 };

export const FALLBACK_ARTWORK_PALETTE: ArtworkPalette = {
  background: "var(--background)",
  surface: "var(--background-secondary)",
  border: "var(--surface-border)",
  accent: "var(--accent)",
  accentSoft: "var(--accent-subtle)",
  accentGlow: "color-mix(in srgb, var(--accent) 28%, transparent)"
};

const MAX_ARTWORK_COLOR_CACHE = 64;
const artworkColorCache = new Map<string, ExtractedArtworkColors>();

function cacheArtworkColors(sourceUrl: string, colors: ExtractedArtworkColors) {
  if (artworkColorCache.has(sourceUrl)) {
    artworkColorCache.delete(sourceUrl);
  } else if (artworkColorCache.size >= MAX_ARTWORK_COLOR_CACHE) {
    const oldestKey = artworkColorCache.keys().next().value;
    if (oldestKey !== undefined) {
      artworkColorCache.delete(oldestKey);
    }
  }
  artworkColorCache.set(sourceUrl, colors);
}

export function buildArtworkPalette(
  colors: ExtractedArtworkColors | null,
  mode: "dark" | "light"
): ArtworkPalette {
  if (!colors) return FALLBACK_ARTWORK_PALETTE;

  if (mode === "light") {
    const accent = tuneAccentForLight(colors.vivid);
    return {
      background: "var(--background)",
      surface: "var(--background-secondary)",
      border: "var(--surface-border)",
      accent: toRgb(accent),
      accentSoft: toRgba(accent, 0.14),
      accentGlow: toRgba(accent, 0.28)
    };
  }

  const accent = liftAccentForDark(colors.vivid);
  const background = blend(darkBaseColor, colors.dominant, 0.36);
  const surface = blend(darkBaseColor, colors.dominant, 0.52);

  return {
    background: toRgb(background),
    surface: toRgba(surface, 0.94),
    border: toRgba(accent, 0.28),
    accent: toRgb(accent),
    accentSoft: toRgba(accent, 0.18),
    accentGlow: toRgba(accent, 0.62)
  };
}

export function useArtworkPalette(artworkUrl: string | null | undefined): ArtworkPalette {
  const disableArtworkColor = useSettingsStore((s) => s.disableArtworkColor);
  const theme = useSettingsStore((s) => s.theme);
  const resolvedTheme = useResolvedTheme(theme);
  const mode: "dark" | "light" = isLightTheme(resolvedTheme) ? "light" : "dark";
  const artworkColorEnabled = !disableArtworkColor;

  const [rawColors, setRawColors] = useState<ExtractedArtworkColors | null>(() => {
    if (!artworkColorEnabled || !artworkUrl) return null;
    const sourceUrl = getArtworkSourceUrl(artworkUrl);
    return (sourceUrl && artworkColorCache.get(sourceUrl)) || null;
  });

  useEffect(() => {
    if (!artworkColorEnabled || !artworkUrl || typeof window === "undefined") {
      setRawColors(null);
      return;
    }

    const sourceUrl = getArtworkSourceUrl(artworkUrl);
    if (!sourceUrl) {
      setRawColors(null);
      return;
    }

    const cached = artworkColorCache.get(sourceUrl);
    if (cached) {
      artworkColorCache.delete(sourceUrl);
      artworkColorCache.set(sourceUrl, cached);
      setRawColors(cached);
      return;
    }

    let cancelled = false;
    const image = new Image();
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    image.onload = () => {
      const extracted = extractArtworkColors(image);
      if (extracted) {
        cacheArtworkColors(sourceUrl, extracted);
      }
      if (!cancelled) setRawColors(extracted);
    };
    image.onerror = () => {
      if (!cancelled) setRawColors(null);
    };
    if (/^https?:\/\//i.test(sourceUrl)) {
      image.crossOrigin = "anonymous";
    }
    image.src = sourceUrl;

    return () => {
      cancelled = true;
      image.onload = null;
      image.onerror = null;
    };
  }, [artworkColorEnabled, artworkUrl]);

  return useMemo(
    () => (artworkColorEnabled ? buildArtworkPalette(rawColors, mode) : FALLBACK_ARTWORK_PALETTE),
    [artworkColorEnabled, mode, rawColors]
  );
}

function extractArtworkColors(image: HTMLImageElement): ExtractedArtworkColors | null {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;

  try {
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const buckets = new Map<string, { color: Rgb; count: number; saturation: number }>();

    for (let index = 0; index < pixels.length; index += 16) {
      const alpha = pixels[index + 3];
      if (alpha < 160) continue;

      const color = {
        r: pixels[index],
        g: pixels[index + 1],
        b: pixels[index + 2]
      };
      const maximum = Math.max(color.r, color.g, color.b);
      const minimum = Math.min(color.r, color.g, color.b);
      if (maximum < 14 || (maximum > 242 && minimum > 232)) continue;

      const key = [
        Math.round(color.r / 24),
        Math.round(color.g / 24),
        Math.round(color.b / 24)
      ].join(":");
      const saturation = maximum === 0 ? 0 : (maximum - minimum) / maximum;
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.count += 1;
      } else {
        buckets.set(key, { color, count: 1, saturation });
      }
    }

    const colors = [...buckets.values()];
    if (colors.length === 0) return null;

    const dominant = [...colors].sort((a, b) => b.count - a.count)[0].color;
    const vivid = [...colors].sort(
      (a, b) => b.saturation * b.count - a.saturation * a.count
    )[0].color;
    return { dominant, vivid };
  } catch {
    return null;
  }
}

function blend(from: Rgb, to: Rgb, amount: number): Rgb {
  return {
    r: Math.round(from.r + (to.r - from.r) * amount),
    g: Math.round(from.g + (to.g - from.g) * amount),
    b: Math.round(from.b + (to.b - from.b) * amount)
  };
}

function liftAccentForDark(color: Rgb): Rgb {
  const multiplier = Math.max(1, 150 / Math.max(1, color.r, color.g, color.b));
  return {
    r: Math.min(255, Math.round(color.r * multiplier)),
    g: Math.min(255, Math.round(color.g * multiplier)),
    b: Math.min(255, Math.round(color.b * multiplier))
  };
}

function relativeLuminance(color: Rgb): number {
  const toLinear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(color.r) + 0.7152 * toLinear(color.g) + 0.0722 * toLinear(color.b);
}

/**
 * Clamp overly bright/pastel artwork colors down so buttons, active scrubber,
 * and active text preserve >= ~4.5:1 contrast against light surfaces while
 * also keeping white play icons legible on filled accent pills.
 */
function tuneAccentForLight(color: Rgb): Rgb {
  let current: Rgb = { ...color };
  // Avoid near-black accents losing chroma
  const peak = Math.max(current.r, current.g, current.b);
  if (peak > 0 && peak < 96) {
    const boost = 112 / peak;
    current = {
      r: Math.min(255, Math.round(current.r * boost)),
      g: Math.min(255, Math.round(current.g * boost)),
      b: Math.min(255, Math.round(current.b * boost))
    };
  }
  // Iteratively darken if relative luminance exceeds ~0.22 (below ~4.5:1 vs white)
  for (let i = 0; i < 10 && relativeLuminance(current) > 0.22; i += 1) {
    current = {
      r: Math.round(current.r * 0.86),
      g: Math.round(current.g * 0.86),
      b: Math.round(current.b * 0.86)
    };
  }
  return current;
}

function toRgb(color: Rgb): string {
  return `rgb(${color.r} ${color.g} ${color.b})`;
}

function toRgba(color: Rgb, alpha: number): string {
  return `rgba(${color.r}, ${color.g}, ${color.b}, ${alpha})`;
}
