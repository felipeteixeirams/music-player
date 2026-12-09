import type { Track } from '../src/types/music';
import { searchCatalog } from './_catalog.js';

export interface RawSpotifyTrack {
  title: string;
  artist: string;
  durationMs?: number;
}

export interface SpotifyPlaylistParseResult {
  playlistId: string;
  title: string;
  coverUrl?: string;
  totalCount: number;
  truncated: boolean;
  tracks: RawSpotifyTrack[];
}

export interface SpotifyImportMatchResult {
  title: string;
  coverUrl?: string;
  matched: Track[];
  unmatched: RawSpotifyTrack[];
}

const SPOTIFY_URL_REGEX = /(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?playlist\/|spotify:playlist:)([a-zA-Z0-9]{10,32})/;
const SPOTIFY_SHORT_LINK_REGEX = /^https?:\/\/(?:spotify\.link|spoti\.fi)\/[a-zA-Z0-9_-]+/i;
const MAX_EMBED_TRACKS = 100;
const MAX_BATCH_SIZE = 25;
const CONCURRENCY = 5;

export function parseSpotifyPlaylistId(urlInput: unknown): string | null {
  if (typeof urlInput !== 'string') return null;
  const cleaned = urlInput.trim();
  const match = SPOTIFY_URL_REGEX.exec(cleaned);
  return match ? match[1] : null;
}

/**
 * Resolves a short spotify.link / spoti.fi URL safely (SSRF-safe: only returns an ID if it redirects to open.spotify.com/playlist/...).
 */
export async function resolveSpotifyPlaylistId(urlInput: unknown, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  const direct = parseSpotifyPlaylistId(urlInput);
  if (direct) return direct;

  if (typeof urlInput !== 'string') return null;
  const cleaned = urlInput.trim();
  if (!SPOTIFY_SHORT_LINK_REGEX.test(cleaned)) return null;

  try {
    const res = await fetchImpl(cleaned, {
      method: 'HEAD',
      redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    const parsedFinal = parseSpotifyPlaylistId(res.url);
    if (parsedFinal) return parsedFinal;
  } catch {
    // try GET fallback if HEAD is rejected
    try {
      const res = await fetchImpl(cleaned, {
        method: 'GET',
        redirect: 'follow',
        headers: { 'User-Agent': 'Mozilla/5.0' }
      });
      return parseSpotifyPlaylistId(res.url);
    } catch {
      return null;
    }
  }
  return null;
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim() : '';
}

/**
 * Pure parser for Spotify embed HTML (__NEXT_DATA__ JSON payload + OpenGraph fallback).
 */
export function parseSpotifyEmbedHtml(html: string, playlistId: string): SpotifyPlaylistParseResult {
  let playlistTitle = 'Playlist do Spotify';
  let coverUrl: string | undefined;
  const rawTracks: RawSpotifyTrack[] = [];

  try {
    const nextDataMatch = html.match(/<script id="__NEXT_DATA__" type="application\/json"[^>]*>([\s\S]*?)<\/script>/);
    if (nextDataMatch) {
      const data = JSON.parse(nextDataMatch[1]);
      const entity = data?.props?.pageProps?.state?.data?.entity || data?.props?.pageProps?.entity;
      if (entity) {
        playlistTitle = cleanText(entity.title) || cleanText(entity.name) || playlistTitle;
        coverUrl =
          entity.coverArt?.sources?.[0]?.url ||
          entity.images?.[0]?.url ||
          undefined;

        const trackList = entity.trackList || entity.tracks?.items || [];
        for (const item of trackList) {
          const t = item?.track || item;
          if (!t || typeof t !== 'object') continue;
          if (t.entityType === 'episode' || t.type === 'episode') continue;

          const title = cleanText(t.title) || cleanText(t.name);
          const artist =
            cleanText(t.subtitle) ||
            (Array.isArray(t.artists) ? cleanText(t.artists.map((a: { name?: string }) => a?.name).filter(Boolean).join(', ')) : cleanText(t.artistName));

          if (title && artist) {
            const rawDuration = typeof t.duration === 'number' ? t.duration : typeof t.duration_ms === 'number' ? t.duration_ms : typeof t.durationMs === 'number' ? t.durationMs : undefined;
            rawTracks.push({
              title,
              artist,
              durationMs: rawDuration
            });
          }
        }
      }
    }
  } catch (err) {
    console.warn('[SpotifyImport] Falha ao parsear __NEXT_DATA__:', err);
  }

  if (rawTracks.length === 0) {
    const titleMatch = html.match(/<meta property="og:title" content="([^"]+)"/);
    if (titleMatch) playlistTitle = cleanText(titleMatch[1]) || playlistTitle;

    const imgMatch = html.match(/<meta property="og:image" content="([^"]+)"/);
    if (imgMatch) coverUrl = imgMatch[1];
  }

  if (rawTracks.length === 0) {
    throw new Error('Nenhuma faixa encontrada nesta playlist do Spotify. Certifique-se de que a playlist é pública e contém músicas.');
  }

  const tracks = rawTracks.slice(0, MAX_EMBED_TRACKS);
  return {
    playlistId,
    title: playlistTitle,
    coverUrl,
    totalCount: rawTracks.length,
    truncated: rawTracks.length >= MAX_EMBED_TRACKS,
    tracks
  };
}

/**
 * Fetches Spotify public embed page and extracts raw track items.
 */
export async function fetchSpotifyPlaylistRaw(playlistId: string, fetchImpl: typeof fetch = fetch): Promise<SpotifyPlaylistParseResult> {
  const embedUrl = `https://open.spotify.com/embed/playlist/${playlistId}`;
  const res = await fetchImpl(embedUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
    }
  });

  if (!res.ok) {
    throw new Error('Não foi possível carregar a playlist do Spotify. Verifique se o link está correto e se a playlist é pública.');
  }

  const html = await res.text();
  return parseSpotifyEmbedHtml(html, playlistId);
}

function normalize(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Strips common Spotify suffix tags like "(feat. X)", "- Remastered 2011", "(Fifty Shades Darker)" for cleaner fallback queries. */
function simplifyTitle(title: string): string {
  return title
    .replace(/\s*\((?:feat\.|ft\.|with|remaster(?:ed)?|live|bonus|from|deluxe|radio|edit|version)[^)]*\)/gi, '')
    .replace(/\s*-\s*(?:remaster(?:ed)?|live|radio edit|acoustic|mono|stereo|single version).*$/gi, '')
    .trim();
}

function primaryArtist(artist: string): string {
  return artist.split(',')[0].trim();
}

function scoreCandidate(candidate: Track, raw: RawSpotifyTrack): number {
  const candTitle = normalize(candidate.title);
  const rawTitle = normalize(raw.title);
  const rawSimple = normalize(simplifyTitle(raw.title));
  const candArtist = normalize(candidate.artist);
  const rawPrimary = normalize(primaryArtist(raw.artist));

  let score = 0;
  if (candTitle === rawTitle || (rawSimple && candTitle === rawSimple)) score += 60;
  else if (candTitle.includes(rawSimple || rawTitle) || (rawSimple || rawTitle).includes(candTitle)) score += 35;

  if (candArtist === rawPrimary || candArtist.includes(rawPrimary) || rawPrimary.includes(candArtist)) score += 40;

  if (raw.durationMs && candidate.duration > 0) {
    const diffSec = Math.abs(candidate.duration - raw.durationMs / 1000);
    if (diffSec <= 5) score += 20;
    else if (diffSec <= 15) score += 10;
    else if (diffSec > 45) score -= 25;
  }

  return score;
}

function pickBestTrack(candidates: Track[], raw: RawSpotifyTrack, seenIds: Set<string>): Track | null {
  const eligible = candidates.filter(
    (t) =>
      t.id &&
      (t.id.startsWith('deezer-') || t.id.startsWith('itunes-')) &&
      (t as unknown as { kind?: string }).kind !== 'podcast' &&
      !seenIds.has(t.id)
  );
  if (eligible.length === 0) return null;

  const scored = eligible
    .map((track) => ({ track, score: scoreCandidate(track, raw) }))
    .sort((a, b) => b.score - a.score);

  // Require at least some artist or title match (score >= 30) so unrelated noise isn't imported
  return scored[0].score >= 30 ? scored[0].track : null;
}

/**
 * Matches raw Spotify tracks against our catalog (Deezer + iTunes), returning matched canonical Tracks and unmatched items.
 */
export async function matchSpotifyTracksToCatalog(
  rawTracks: RawSpotifyTrack[],
  playlistTitle: string,
  coverUrl?: string,
  fetchImpl: typeof fetch = fetch,
  initialSeenIds: string[] = []
): Promise<SpotifyImportMatchResult> {
  const matched: Track[] = [];
  const unmatched: RawSpotifyTrack[] = [];
  const seenIds = new Set<string>(initialSeenIds);

  for (let i = 0; i < rawTracks.length; i += CONCURRENCY) {
    const chunk = rawTracks.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      chunk.map(async (raw) => {
        const artistMain = primaryArtist(raw.artist);
        const titleClean = simplifyTitle(raw.title) || raw.title;
        const primaryQuery = `${artistMain} ${titleClean}`.trim();

        try {
          const res = await searchCatalog(primaryQuery, { limit: 5, fetchImpl, collections: false });
          let best = pickBestTrack(res.tracks, raw, seenIds);

          // Fallback query with just title + artist if simplified query didn't yield a strong match
          if (!best && primaryQuery !== `${raw.artist} ${raw.title}`.trim()) {
            const fallbackRes = await searchCatalog(`${raw.artist} ${raw.title}`.trim(), { limit: 5, fetchImpl, collections: false });
            best = pickBestTrack(fallbackRes.tracks, raw, seenIds);
          }

          return { raw, track: best };
        } catch {
          return { raw, track: null };
        }
      })
    );

    for (const { raw, track } of results) {
      if (track && !seenIds.has(track.id)) {
        seenIds.add(track.id);
        matched.push(track);
      } else {
        unmatched.push(raw);
      }
    }
  }

  return {
    title: playlistTitle,
    coverUrl,
    matched,
    unmatched
  };
}

/**
 * Shared HTTP handler logic for Vercel serverless (`api/spotify-import.ts`) and Express (`server.ts`).
 */
export async function spotifyImportEndpoint(
  bodyInput: unknown,
  options: { fetchImpl?: typeof fetch } = {}
): Promise<{ status: number; body: unknown }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const body = (bodyInput && typeof bodyInput === 'object' ? bodyInput : {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : undefined;

  if (action === 'match') {
    const rawItems = Array.isArray(body.items) ? body.items : null;
    if (!rawItems || rawItems.length === 0) {
      return { status: 400, body: { error: 'Lista de faixas para mapear é obrigatória' } };
    }
    const items: RawSpotifyTrack[] = rawItems
      .slice(0, MAX_BATCH_SIZE)
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        title: cleanText(item.title).slice(0, 200),
        artist: cleanText(item.artist).slice(0, 200),
        durationMs: typeof item.durationMs === 'number' && Number.isFinite(item.durationMs) ? item.durationMs : undefined
      }))
      .filter((item) => item.title.length > 0 && item.artist.length > 0);

    if (items.length === 0) {
      return { status: 400, body: { error: 'Nenhuma faixa válida informada no lote' } };
    }

    const excludeIds = Array.isArray(body.excludeIds)
      ? body.excludeIds.filter((id): id is string => typeof id === 'string').slice(0, 200)
      : [];

    const result = await matchSpotifyTracksToCatalog(items, '', undefined, fetchImpl, excludeIds);
    return { status: 200, body: { matched: result.matched, unmatched: result.unmatched } };
  }

  const playlistId = await resolveSpotifyPlaylistId(body.url, fetchImpl);
  if (!playlistId) {
    return {
      status: 400,
      body: { error: 'Link de playlist do Spotify inválido. Cole um link como https://open.spotify.com/playlist/...' }
    };
  }

  try {
    const raw = await fetchSpotifyPlaylistRaw(playlistId, fetchImpl);
    if (action === 'read') {
      return { status: 200, body: raw };
    }
    const matchedResult = await matchSpotifyTracksToCatalog(raw.tracks, raw.title, raw.coverUrl, fetchImpl);
    return { status: 200, body: matchedResult };
  } catch (err: any) {
    console.warn('[SpotifyImportEndpoint] ⚠️ Falha:', err?.message || err);
    return { status: 502, body: { error: err?.message || 'Não foi possível importar a playlist do Spotify' } };
  }
}
