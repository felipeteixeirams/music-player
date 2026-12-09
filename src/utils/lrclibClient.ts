export interface LrcLine {
  time: number; // in seconds
  text: string;
}

export interface LyricsResult {
  syncedLines: LrcLine[];
  plainLyrics: string[];
}

interface LrclibRecord {
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

const EMPTY_LYRICS: LyricsResult = { syncedLines: [], plainLyrics: [] };
const lyricsCache = new Map<string, LyricsResult>();

export function clearLyricsCache(): void {
  lyricsCache.clear();
}

function buildCacheKey(artist: string, track: string, duration?: number): string {
  return `${artist.trim().toLowerCase()}::${track.trim().toLowerCase()}::${duration && duration > 0 ? Math.round(duration) : 0}`;
}

function toLyricsResult(item: LrclibRecord | null | undefined): LyricsResult | null {
  if (!item || typeof item !== 'object') return null;
  if (typeof item.syncedLyrics === 'string' && item.syncedLyrics.trim()) {
    const parsed = parseLrc(item.syncedLyrics);
    if (parsed.length > 0) {
      return { syncedLines: parsed, plainLyrics: parsed.map((l) => l.text) };
    }
  }
  if (typeof item.plainLyrics === 'string' && item.plainLyrics.trim()) {
    const plain = item.plainLyrics
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (plain.length > 0) {
      return { syncedLines: [], plainLyrics: plain };
    }
  }
  return null;
}

/**
 * Picks the best match from an LRCLIB `/api/get` or `/api/search` payload,
 * preferring synced lyrics and the candidate whose duration matches the track closest.
 */
export function pickBestLyricsResult(payload: unknown, targetDuration?: number): LyricsResult | null {
  const candidates: LrclibRecord[] = Array.isArray(payload)
    ? payload.filter((x): x is LrclibRecord => Boolean(x && typeof x === 'object'))
    : payload && typeof payload === 'object'
    ? [payload as LrclibRecord]
    : [];

  if (candidates.length === 0) return null;

  const parsed = candidates
    .map((item) => ({
      item,
      result: toLyricsResult(item),
      diff:
        targetDuration && targetDuration > 0 && typeof item.duration === 'number' && Number.isFinite(item.duration)
          ? Math.abs(item.duration - targetDuration)
          : Number.POSITIVE_INFINITY
    }))
    .filter((entry): entry is { item: LrclibRecord; result: LyricsResult; diff: number } => entry.result !== null);

  if (parsed.length === 0) return null;

  parsed.sort((a, b) => {
    const aSynced = a.result.syncedLines.length > 0 ? 0 : 1;
    const bSynced = b.result.syncedLines.length > 0 ? 0 : 1;
    if (aSynced !== bSynced) return aSynced - bSynced;
    if (a.diff !== b.diff) return a.diff - b.diff;
    return 0;
  });

  return parsed[0].result;
}

async function fetchJsonWith503Retry(url: string, timeoutMs: number): Promise<{ status: number; data: unknown }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (res.status === 503 && attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      continue;
    }
    if (!res.ok) {
      return { status: res.status, data: null };
    }
    const data: unknown = await res.json();
    return { status: res.status, data };
  }
  return { status: 503, data: null };
}

export async function fetchSyncedLyrics(artist: string, track: string, duration?: number): Promise<LyricsResult> {
  if (!artist || !track) return EMPTY_LYRICS;

  const cacheKey = buildCacheKey(artist, track, duration);
  const cached = lyricsCache.get(cacheKey);
  if (cached) return cached;

  let definitiveEmpty = false;

  try {
    // 1. Exact lookup via /api/get when duration is known
    if (duration && duration > 0) {
      const getUrl = `https://lrclib.net/api/get?artist_name=${encodeURIComponent(artist)}&track_name=${encodeURIComponent(track)}&duration=${Math.round(duration)}`;
      const getRes = await fetchJsonWith503Retry(getUrl, 4500);
      if (getRes.status >= 200 && getRes.status < 300) {
        const picked = pickBestLyricsResult(getRes.data, duration);
        if (picked) {
          lyricsCache.set(cacheKey, picked);
          return picked;
        }
        definitiveEmpty = true;
      } else if (getRes.status === 404) {
        definitiveEmpty = true;
      }
    }

    // 2. Fallback to /api/search, picking synced lyrics closest in duration
    const searchUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(`${track} ${artist}`)}`;
    const searchRes = await fetchJsonWith503Retry(searchUrl, 4500);
    if (searchRes.status >= 200 && searchRes.status < 300) {
      const picked = pickBestLyricsResult(searchRes.data, duration);
      if (picked) {
        lyricsCache.set(cacheKey, picked);
        return picked;
      }
      lyricsCache.set(cacheKey, EMPTY_LYRICS);
      return EMPTY_LYRICS;
    }
    if (searchRes.status === 404 && definitiveEmpty) {
      lyricsCache.set(cacheKey, EMPTY_LYRICS);
    }
  } catch (err) {
    console.warn('LRCLIB fetch notice:', err);
  }

  return EMPTY_LYRICS;
}

function parseLrc(lrcText: string): LrcLine[] {
  const lines: LrcLine[] = [];
  const regex = /\[(\d{2}):(\d{2})(?:\.(\d{2,3}))?\](.*)/g;
  let match;

  while ((match = regex.exec(lrcText)) !== null) {
    const minutes = parseInt(match[1], 10);
    const seconds = parseInt(match[2], 10);
    const millis = match[3] ? parseInt(match[3].padEnd(3, '0').slice(0, 3), 10) : 0;
    const totalSeconds = minutes * 60 + seconds + millis / 1000;
    const text = match[4] ? match[4].trim() : '';
    if (text) {
      lines.push({ time: totalSeconds, text });
    }
  }

  lines.sort((a, b) => a.time - b.time);
  return lines;
}
