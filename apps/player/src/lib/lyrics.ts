export type LyricWord = {
  text: string;
  timeMs: number;
  durationMs: number;
};

export type LyricLine = {
  id: string;
  text: string;
  timeMs: number | null;
  words: LyricWord[];
};

const timestampPattern = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const metadataPattern = /^\[(?:ar|al|ti|by|offset|re|ve):/i;
const yrcLinePattern = /^\[(\d+),(\d+)\](.*)$/;
const enhancedLrcWordPattern = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>([^<]*)/g;
const yrcPrefixWordPattern = /\((\d+),(\d+)(?:,\d+)?\)([^()]*)/g;
const qrcSuffixWordPattern = /([^()]+)\((\d+),(\d+)(?:,\d+)?\)/g;
const segmentPattern =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\s]+(?:\s+)?|\s+/gu;

let graphemeSegmenter: Intl.Segmenter | null | undefined;

function getGraphemeSegmenter() {
  if (graphemeSegmenter === undefined) {
    try {
      graphemeSegmenter =
        typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
          ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
          : null;
    } catch {
      graphemeSegmenter = null;
    }
  }
  return graphemeSegmenter;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#(x?[0-9a-f]+);/gi, (_m, code: string) => {
      const radix = code.toLowerCase().startsWith("x") ? 16 : 10;
      const parsed = Number.parseInt(radix === 16 ? code.slice(1) : code, radix);
      return Number.isFinite(parsed) ? String.fromCodePoint(parsed) : "";
    })
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

function normalizeLyricsSource(value: string): string {
  const lyricContent = value.match(/\bLyricContent=(["'])([\s\S]*?)\1/i)?.[2];
  return decodeXmlEntities(lyricContent ?? value).replace(/\\n/g, "\n");
}

function splitLyricSegments(value: string): string[] {
  if (!value) return [];
  const matches = value.match(segmentPattern);
  if (matches && matches.length > 0) return matches;
  const seg = getGraphemeSegmenter();
  return seg ? [...seg.segment(value)].map((s) => s.segment) : Array.from(value);
}

function parseFractionMs(fraction: string): number {
  if (fraction.length === 1) return Number(fraction) * 100;
  if (fraction.length === 2) return Number(fraction) * 10;
  return Number(fraction.slice(0, 3));
}

function parseTimedWords(value: string): LyricWord[] {
  if (!value?.trim()) return [];

  if (value.includes("<")) {
    const matches = [...value.matchAll(enhancedLrcWordPattern)];
    if (matches.length > 0) {
      const words: LyricWord[] = [];
      for (let i = 0; i < matches.length; i += 1) {
        const m = matches[i];
        const start = (Number(m[1]) * 60 + Number(m[2])) * 1000 + parseFractionMs(m[3] ?? "0");
        const text = m[4] ?? "";
        let durationMs = 300;
        if (i + 1 < matches.length) {
          const n = matches[i + 1];
          const nextStart = (Number(n[1]) * 60 + Number(n[2])) * 1000 + parseFractionMs(n[3] ?? "0");
          durationMs = Math.max(0, nextStart - start);
        }
        if (text) words.push({ text, timeMs: start, durationMs });
      }
      if (words.length > 0) return words;
    }
  }

  const trimmed = value.trim();
  if (trimmed && !trimmed.startsWith("(")) {
    const suffixMatches = [...trimmed.matchAll(qrcSuffixWordPattern)];
    if (suffixMatches.length > 0) {
      return suffixMatches
        .map((m) => ({ text: m[1], timeMs: Number(m[2]), durationMs: Number(m[3]) }))
        .filter((w) => Number.isFinite(w.timeMs) && Number.isFinite(w.durationMs) && w.text.length > 0);
    }
  }

  const prefixMatches = [...value.matchAll(yrcPrefixWordPattern)];
  if (prefixMatches.length > 0) {
    return prefixMatches
      .map((m) => ({ timeMs: Number(m[1]), durationMs: Number(m[2]), text: m[3] ?? "" }))
      .filter((w) => Number.isFinite(w.timeMs) && Number.isFinite(w.durationMs) && w.text.length > 0);
  }

  return [];
}

function expandTimedWords(words: LyricWord[], lineTimeMs: number): LyricWord[] {
  if (words.length === 0) return [];
  const firstWordTime = words[0]?.timeMs ?? 0;
  const isRelative =
    lineTimeMs > 0 &&
    (firstWordTime === 0 ||
      (firstWordTime < lineTimeMs &&
        (lineTimeMs - firstWordTime > 1500 || firstWordTime < lineTimeMs * 0.5)));

  return words.flatMap((word) => {
    const segments = splitLyricSegments(word.text);
    if (segments.length === 0) return [];
    const timeMs = isRelative ? lineTimeMs + word.timeMs : word.timeMs;
    const durationMs = Math.max(0, word.durationMs);
    if (segments.length === 1) {
      return [{ text: segments[0], timeMs, durationMs }];
    }
    return segments.map((text, index) => ({
      text,
      timeMs: timeMs + (durationMs * index) / segments.length,
      durationMs: durationMs / segments.length
    }));
  });
}

export function parseLyrics(value: string | null | undefined): LyricLine[] {
  if (!value?.trim()) return [];
  const lines: LyricLine[] = [];

  normalizeLyricsSource(value)
    .split(/\r?\n/)
    .forEach((rawLine, lineIndex) => {
      const line = rawLine.trim();
      if (!line || metadataPattern.test(line)) return;

      if (line.startsWith("{")) {
        try {
          const parsed = JSON.parse(line) as {
            t?: number;
            c?: Array<{ tx?: string; t?: number; d?: number; dur?: number }>;
          };
          if (parsed && Array.isArray(parsed.c)) {
            const lineTimeMs = typeof parsed.t === "number" ? parsed.t : 0;
            const timedWords: LyricWord[] = [];
            for (const item of parsed.c) {
              if (typeof item?.tx === "string" && item.tx) {
                const wt = typeof item.t === "number" ? item.t : lineTimeMs;
                const wd =
                  typeof item.d === "number"
                    ? item.d
                    : typeof item.dur === "number"
                      ? item.dur
                      : 0;
                timedWords.push({ text: item.tx, timeMs: wt, durationMs: wd });
              }
            }
            const text = parsed.c.map((i) => i?.tx ?? "").join("").trim();
            if (text) {
              const words = timedWords.some((w) => w.durationMs > 0)
                ? expandTimedWords(timedWords, lineTimeMs)
                : [];
              lines.push({ id: `${lineIndex}:yrc-json`, text, timeMs: lineTimeMs, words });
            }
          }
        } catch {
          // ignore unparseable JSON metadata line
        }
        return;
      }

      const yrcLine = line.match(yrcLinePattern);
      if (yrcLine) {
        const lineTimeMs = Number(yrcLine[1]);
        const words = expandTimedWords(parseTimedWords(yrcLine[3] ?? ""), lineTimeMs);
        const text = words.map((w) => w.text).join("").trim();
        if (text) lines.push({ id: `${lineIndex}:yrc`, text, timeMs: lineTimeMs, words });
        return;
      }

      const timestamps = [...line.matchAll(timestampPattern)];
      const content = line.replace(timestampPattern, "").trim();
      const parsedWords = parseTimedWords(content);
      const words = expandTimedWords(parsedWords, parsedWords[0]?.timeMs ?? 0);
      const text = (words.length > 0 ? words.map((w) => w.text).join("") : content).trim();
      if (!text) return;

      if (timestamps.length === 0) {
        lines.push({ id: `${lineIndex}:plain`, text, timeMs: words[0]?.timeMs ?? null, words });
        return;
      }

      for (const [tsIdx, match] of timestamps.entries()) {
        const timeMs =
          (Number(match[1]) * 60 + Number(match[2])) * 1000 + parseFractionMs(match[3] ?? "0");
        lines.push({ id: `${lineIndex}:${tsIdx}`, text, timeMs, words });
      }
    });

  return lines.sort((a, b) => {
    if (a.timeMs === null) return 1;
    if (b.timeMs === null) return -1;
    return a.timeMs - b.timeMs;
  });
}

export function selectBestLyrics(input: {
  wordSyncedLyric?: string | null;
  plainLyric?: string | null;
}): string | null {
  const clean = (v?: string | null) => {
    const t = v?.trim() || null;
    if (!t || t === "0") return null;
    const compact = t.replace(/\s+/g, "");
    if (compact.length >= 64 && compact.length % 2 === 0 && /^[a-f0-9]+$/i.test(compact)) {
      return null;
    }
    return t;
  };
  const yrc = clean(input.wordSyncedLyric);
  const plain = clean(input.plainLyric);
  if (yrc && parseLyrics(yrc).some((l) => l.words.length > 0)) return yrc;
  return yrc || plain;
}

export function alignLyricLines(
  primaryLines: readonly LyricLine[],
  auxiliaryLines: readonly LyricLine[]
): Array<LyricLine | null> {
  const used = new Set<number>();
  return primaryLines.map((primary) => {
    let bestIdx = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < auxiliaryLines.length; i += 1) {
      if (used.has(i)) continue;
      const aux = auxiliaryLines[i];
      if (!aux) continue;
      if (primary.timeMs === null || aux.timeMs === null) {
        if (primary.timeMs === null && aux.timeMs === null && bestIdx < 0) bestIdx = i;
        continue;
      }
      const dist = Math.abs(primary.timeMs - aux.timeMs);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    if (bestIdx < 0 || (primary.timeMs !== null && bestDist > 1500)) return null;
    used.add(bestIdx);
    return auxiliaryLines[bestIdx] ?? null;
  });
}

export function getDisplayWords(lines: LyricLine[], lineIndex: number): LyricWord[] {
  const line = lines[lineIndex];
  if (!line) return [];
  if (line.words.length > 0) return line.words;
  if (line.timeMs === null) return [];
  const segments = splitLyricSegments(line.text);
  if (segments.length === 0) return [];
  const nextLine = lines
    .slice(lineIndex + 1)
    .find((c) => c.timeMs !== null && c.timeMs > line.timeMs!);
  const durationMs =
    nextLine?.timeMs !== null && nextLine?.timeMs !== undefined
      ? Math.max(1000, Math.min(10_000, nextLine.timeMs - line.timeMs))
      : Math.max(1500, Math.min(8000, segments.length * 300));
  return segments.map((text, idx) => ({
    text,
    timeMs: line.timeMs! + (durationMs * idx) / segments.length,
    durationMs: durationMs / segments.length
  }));
}

export function getActiveLyricIndex(lines: LyricLine[], positionMs: number): number {
  let active = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i]?.timeMs;
    if (t !== null && t !== undefined && t <= positionMs) active = i;
  }
  return active;
}

export function getWordProgress(word: LyricWord, positionMs: number): number {
  if (positionMs <= word.timeMs) return 0;
  if (word.durationMs <= 0 || positionMs >= word.timeMs + word.durationMs) return 1;
  return (positionMs - word.timeMs) / word.durationMs;
}
