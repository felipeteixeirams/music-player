import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { Track } from '../src/types/music';
import { searchCatalog } from './_catalog.js';
import {
  fetchArtistRadioTracks,
  fetchCategoryPage,
  fetchRelatedArtists,
  searchDeezerArtists
} from './_deezer.js';
import type { ExcludedTrack } from './_smartPlaylist.js';

export type SuggestionContextSource = 'playlist' | 'history' | 'popular';

export interface SuggestionSeedTrack {
  id?: string;
  title: string;
  artist: string;
  album?: string;
}

export interface PlaylistSuggestionsRequest {
  mode: 'suggestions';
  playlistTracks?: SuggestionSeedTrack[];
  fallbackSeedTracks?: SuggestionSeedTrack[];
  exclude?: ExcludedTrack[];
  targetCount?: number;
}

export interface PlaylistSuggestionsResponse {
  tracks: Track[];
  source: SuggestionContextSource;
  engine: 'hybrid' | 'deezer';
}

type FetchLike = typeof fetch;

export interface SuggestionsEndpointOptions {
  fetchImpl?: FetchLike;
  /** Allows unit tests to stub AI candidate generation without calling the Gemini API. */
  generateCandidates?: (params: {
    seedTracks: SuggestionSeedTrack[];
    avoid: string[];
    candidateCount: number;
    source: SuggestionContextSource;
  }) => Promise<Array<{ artist: string; title: string; searchQuery: string }>>;
}

export const DEFAULT_SUGGESTIONS_BATCH = 14;
const MIN_SUGGESTIONS_BATCH = 6;
const MAX_SUGGESTIONS_BATCH = 20;
const MAX_PER_ARTIST = 2;
const SEARCH_CONCURRENCY = 4;

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function signatureOf(title: string, artist: string): string {
  return `${normalize(title)}|${normalize(artist)}`;
}

function sanitizeSeedTrack(raw: unknown): SuggestionSeedTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 200) : '';
  const artist = typeof obj.artist === 'string' ? obj.artist.trim().slice(0, 200) : '';
  if (!title || !artist) return null;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 64) : undefined;
  const album = typeof obj.album === 'string' && obj.album.trim() ? obj.album.trim().slice(0, 200) : undefined;
  return { ...(id ? { id } : {}), title, artist, ...(album ? { album } : {}) };
}

function sanitizeExcluded(raw: unknown): ExcludedTrack[] {
  if (!Array.isArray(raw)) return [];
  const out: ExcludedTrack[] = [];
  for (const item of raw.slice(0, 600)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== 'string' || typeof rec.title !== 'string' || typeof rec.artist !== 'string') continue;
    out.push({
      id: rec.id.slice(0, 64),
      title: rec.title.slice(0, 200),
      artist: rec.artist.slice(0, 200)
    });
  }
  return out;
}

/** Picks up to `max` evenly distributed tracks from the list so large playlists still represent their full range. */
export function sampleSeedTracks(tracks: SuggestionSeedTrack[], max = 24): SuggestionSeedTrack[] {
  if (tracks.length <= max) return tracks;
  const sampled: SuggestionSeedTrack[] = [];
  const step = (tracks.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) {
    sampled.push(tracks[Math.round(i * step)]);
  }
  return sampled;
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

async function generateWithGemini(params: {
  seedTracks: SuggestionSeedTrack[];
  avoid: string[];
  candidateCount: number;
  source: SuggestionContextSource;
}): Promise<Array<{ artist: string; title: string; searchQuery: string }> | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });

    const contextHeader =
      params.source === 'playlist'
        ? 'Estas músicas compõem a playlist atual do usuário:'
        : params.source === 'history'
          ? 'A playlist ainda está vazia. Use estas músicas recentes e favoritas do usuário como referência de gosto:'
          : 'A playlist e o histórico do usuário estão vazios. Sugira sucessos musicais populares, envolventes e variados.';

    const seedLines = params.seedTracks
      .slice(0, 24)
      .map((t) => `- ${t.artist} — ${t.title}${t.album ? ` (${t.album})` : ''}`)
      .join('\n');

    const avoidLines = params.avoid.slice(0, 80).join('; ');

    const promptText = `${contextHeader}
${seedLines ? `${seedLines}\n` : ''}
Sugira exatamente ${params.candidateCount} músicas reais individuais que combinem perfeitamente com o conjunto acima (como o bloco "Músicas Sugeridas" de um streaming musical).
Regras estritas:
1. Apenas faixas musicais reais (cantor/banda e nome da música). Proibido podcasts, programas falados ou nomes de playlists.
2. Mantenha coerência de gênero, idioma, clima e época com o conjunto como um todo, trazendo descobertas e faixas irmãs que ainda não estão na lista.
3. Varie os artistas (no máximo 2 músicas do mesmo artista nas sugestões).
4. Em "searchQuery", forneça "Artista Título" limpo para busca direta no catálogo Deezer/iTunes.${avoidLines ? `\n5. Nunca sugira nenhuma destas músicas já presentes ou já exibidas: ${avoidLines}.` : ''}`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: promptText,
      config: {
        systemInstruction:
          'Você é o motor de recomendação musical do aplicativo AuraStream. Analise a identidade sonora da playlist como um todo e devolva recomendações precisas e variadas em JSON.',
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            candidates: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  artist: { type: Type.STRING },
                  title: { type: Type.STRING },
                  searchQuery: {
                    type: Type.STRING,
                    description: 'Termo de busca limpo no formato "Artista Título"'
                  }
                },
                required: ['artist', 'title', 'searchQuery']
              }
            }
          },
          required: ['candidates']
        }
      }
    });

    const raw = (response.text ?? '').trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { candidates?: unknown };
    if (!parsed || !Array.isArray(parsed.candidates)) return null;

    return parsed.candidates
      .filter(
        (c): c is { artist: string; title: string; searchQuery: string } =>
          Boolean(
            c &&
              typeof c === 'object' &&
              typeof (c as { artist?: unknown }).artist === 'string' &&
              typeof (c as { title?: unknown }).title === 'string'
          )
      )
      .map((c) => ({
        artist: c.artist.trim(),
        title: c.title.trim(),
        searchQuery: typeof c.searchQuery === 'string' && c.searchQuery.trim() ? c.searchQuery.trim() : `${c.artist} ${c.title}`
      }));
  } catch (err) {
    console.warn(`[PlaylistSuggestions] Falha no Gemini API (${(err as Error)?.message || err}); usando fallback Deezer.`);
    return null;
  }
}

async function collectDeezerFallbackTracks(
  seedTracks: SuggestionSeedTrack[],
  source: SuggestionContextSource,
  fetchImpl?: FetchLike
): Promise<Track[]> {
  const pool: Track[] = [];

  if (source !== 'popular' && seedTracks.length > 0) {
    // Pick up to 4 distinct artists from the seed tracks (randomized order so refresh explores different seeds)
    const uniqueArtists: string[] = [];
    const seenArtists = new Set<string>();
    for (const track of shuffle(seedTracks)) {
      const key = normalize(track.artist);
      if (!key || seenArtists.has(key)) continue;
      seenArtists.add(key);
      uniqueArtists.push(track.artist);
      if (uniqueArtists.length >= 4) break;
    }

    const artistHits = await Promise.all(
      uniqueArtists.map((name) => searchDeezerArtists(name, 1, fetchImpl).catch(() => []))
    );
    const artistIds = artistHits.flat().map((a) => a.id).slice(0, 4);

    if (artistIds.length > 0) {
      // Artist radio gives a rich mix of tracks from that artist and similar artists, shuffled per call
      const radioPages = await Promise.all(
        artistIds.map((id) => fetchArtistRadioTracks(id, fetchImpl).catch(() => ({ tracks: [], total: 0, nextIndex: null })))
      );
      for (const page of radioPages) {
        pool.push(...page.tracks);
      }

      // If still small, look up related artists' radios for the primary artist
      if (pool.length < 18) {
        try {
          const related = await fetchRelatedArtists(artistIds[0], fetchImpl);
          const relRadios = await Promise.all(
            shuffle(related)
              .slice(0, 2)
              .map((a) => fetchArtistRadioTracks(a.id, fetchImpl).catch(() => ({ tracks: [], total: 0, nextIndex: null })))
          );
          for (const page of relRadios) {
            pool.push(...page.tracks);
          }
        } catch {
          // ignore
        }
      }
    }

    // Last seed fallback if artist lookup yielded nothing
    if (pool.length === 0) {
      const searchFallback = await Promise.all(
        uniqueArtists.slice(0, 2).map((name) =>
          searchCatalog(name, { limit: 12, fetchImpl, collections: false }).catch(() => ({ tracks: [] as Track[] }))
        )
      );
      for (const res of searchFallback) {
        pool.push(...res.tracks);
      }
    }
  }

  // Empty playlist + empty user history (or Deezer artist endpoints yielded too few tracks): popular catalog hits
  if (source === 'popular' || pool.length < 8) {
    try {
      const [hits, popBr] = await Promise.all([
        fetchCategoryPage('top-hits', { limit: 30, fetchImpl }).catch(() => ({ tracks: [] as Track[] })),
        fetchCategoryPage('pop-brasil', { limit: 20, fetchImpl }).catch(() => ({ tracks: [] as Track[] }))
      ]);
      pool.push(...shuffle(hits.tracks), ...shuffle(popBr.tracks));
    } catch {
      // ignore
    }
  }

  return shuffle(pool);
}

/**
 * Generates contextual song suggestions for a user's Library playlist:
 * - Uses playlist tracks as context; if playlist is empty, uses user recent/liked seed tracks; if still empty, uses popular hits.
 * - Runs Gemini (`gemini-4-hydrogen`) when available and resolves against Deezer/iTunes catalog.
 * - Automatically falls back to or tops up from Deezer artist radios, related artists, and popular charts.
 * - Never returns tracks already in the playlist or in `exclude`, and prioritizes tracks with 30s previews.
 */
export async function playlistSuggestionsEndpoint(
  body: unknown,
  options: SuggestionsEndpointOptions = {}
): Promise<{ status: number; body: PlaylistSuggestionsResponse | { error: string } }> {
  const req = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;

  const rawCount =
    typeof req.targetCount === 'number' && Number.isFinite(req.targetCount)
      ? req.targetCount
      : DEFAULT_SUGGESTIONS_BATCH;
  const targetCount = Math.max(MIN_SUGGESTIONS_BATCH, Math.min(MAX_SUGGESTIONS_BATCH, Math.round(rawCount)));

  const playlistTracks = Array.isArray(req.playlistTracks)
    ? req.playlistTracks.map(sanitizeSeedTrack).filter((t): t is SuggestionSeedTrack => t !== null).slice(0, 500)
    : [];

  const fallbackSeedTracks = Array.isArray(req.fallbackSeedTracks)
    ? req.fallbackSeedTracks.map(sanitizeSeedTrack).filter((t): t is SuggestionSeedTrack => t !== null).slice(0, 40)
    : [];

  const explicitExclude = sanitizeExcluded(req.exclude);

  const source: SuggestionContextSource =
    playlistTracks.length > 0 ? 'playlist' : fallbackSeedTracks.length > 0 ? 'history' : 'popular';

  const seedTracks =
    source === 'playlist' ? sampleSeedTracks(playlistTracks, 24) : source === 'history' ? fallbackSeedTracks.slice(0, 20) : [];

  const seenIds = new Set<string>();
  const seenSignatures = new Set<string>();
  const artistCount = new Map<string, number>();

  for (const item of explicitExclude) {
    seenIds.add(item.id);
    seenSignatures.add(signatureOf(item.title, item.artist));
  }
  // Always exclude every track currently inside the open playlist
  for (const item of playlistTracks) {
    if (item.id) seenIds.add(item.id);
    seenSignatures.add(signatureOf(item.title, item.artist));
  }

  const isEligible = (track: Track): boolean => {
    if (!track.id || (!track.id.startsWith('deezer-') && !track.id.startsWith('itunes-'))) return false;
    if ((track as unknown as { kind?: string }).kind === 'podcast') return false;
    if (seenIds.has(track.id)) return false;
    if (seenSignatures.has(signatureOf(track.title, track.artist))) return false;
    if ((artistCount.get(normalize(track.artist)) ?? 0) >= MAX_PER_ARTIST) return false;
    return true;
  };

  const resolved: Track[] = [];
  const addResolved = (track: Track): void => {
    seenIds.add(track.id);
    seenSignatures.add(signatureOf(track.title, track.artist));
    const artistNorm = normalize(track.artist);
    artistCount.set(artistNorm, (artistCount.get(artistNorm) ?? 0) + 1);
    resolved.push(track);
  };

  const avoidList = [
    ...playlistTracks.slice(0, 50).map((t) => `${t.artist} - ${t.title}`),
    ...explicitExclude.slice(0, 40).map((t) => `${t.artist} - ${t.title}`)
  ];

  // Step 1: Hybrid AI curation
  const candidateTarget = Math.min(26, targetCount + 6);
  const aiCandidates = options.generateCandidates
    ? await options.generateCandidates({ seedTracks, avoid: avoidList, candidateCount: candidateTarget, source }).catch(() => null)
    : await generateWithGemini({ seedTracks, avoid: avoidList, candidateCount: candidateTarget, source });

  let engine: 'hybrid' | 'deezer' = 'deezer';
  if (aiCandidates && aiCandidates.length > 0) {
    engine = 'hybrid';
    for (let i = 0; i < aiCandidates.length && resolved.length < targetCount; i += SEARCH_CONCURRENCY) {
      const batch = aiCandidates.slice(i, i + SEARCH_CONCURRENCY);
      const searchResults = await Promise.all(
        batch.map((cand) =>
          searchCatalog(cand.searchQuery || `${cand.artist} ${cand.title}`, {
            limit: 4,
            fetchImpl: options.fetchImpl,
            collections: false
          })
            .then((r) => r.tracks)
            .catch(() => [] as Track[])
        )
      );
      for (const tracks of searchResults) {
        if (resolved.length >= targetCount) break;
        // Prefer tracks that have a 30s preview URL ready to play on tap
        const withPreview = tracks.find((t) => isEligible(t) && Boolean(t.sources?.previewUrl));
        const best = withPreview ?? tracks.find(isEligible);
        if (best) addResolved(best);
      }
    }
  }

  // Step 2: Automatic Deezer fallback / top-up if AI was unavailable or returned fewer tracks than needed
  if (resolved.length < targetCount) {
    const fallbackTracks = await collectDeezerFallbackTracks(seedTracks, source, options.fetchImpl);
    // Pass 1: prioritize tracks with 30s preview
    for (const track of fallbackTracks) {
      if (resolved.length >= targetCount) break;
      if (track.sources?.previewUrl && isEligible(track)) {
        addResolved(track);
      }
    }
    // Pass 2: accept remaining eligible tracks if still short
    if (resolved.length < targetCount) {
      for (const track of fallbackTracks) {
        if (resolved.length >= targetCount) break;
        if (isEligible(track)) {
          addResolved(track);
        }
      }
    }
  }

  return {
    status: 200,
    body: {
      tracks: resolved,
      source,
      engine
    }
  };
}
