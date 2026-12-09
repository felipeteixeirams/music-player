import type { Track } from '../types/music';
import { fetchArtistSearch, fetchRadioBatch, fetchSearchPage } from './catalogClient';

export const AUTOPLAY_KEY = 'aurastream_autoplay';

/** Whether similar tracks should keep playing automatically after the queue ends. Defaults to true. */
export function readAutoplay(storage: Pick<Storage, 'getItem'> | null | undefined): boolean {
  if (!storage) return true;
  try {
    const raw = storage.getItem(AUTOPLAY_KEY);
    if (raw === null) return true;
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'boolean' ? parsed : true;
  } catch {
    return true;
  }
}

export function saveAutoplay(storage: Pick<Storage, 'setItem'> | null | undefined, enabled: boolean): void {
  if (!storage) return;
  try {
    storage.setItem(AUTOPLAY_KEY, JSON.stringify(enabled));
  } catch {
    // storage may refuse writes in private mode
  }
}

const trackSignature = (track: Track): string =>
  `${track.title.toLowerCase().trim()}::${track.artist.toLowerCase().trim()}`;

/**
 * Filters `incoming` tracks for autoplay, dropping duplicates, `seed`, and anything already in the
 * recent portion of `existingQueue` (by id or normalized title + artist).
 */
export function filterFreshAutoplayTracks(
  existingQueue: readonly Track[],
  incoming: readonly Track[],
  seed?: Track | null,
  limit = 15
): Track[] {
  const seenIds = new Set<string>();
  const seenSigs = new Set<string>();

  for (const t of existingQueue.slice(-60)) {
    seenIds.add(t.id);
    seenSigs.add(trackSignature(t));
  }
  if (seed) {
    seenIds.add(seed.id);
    seenSigs.add(trackSignature(seed));
  }

  const out: Track[] = [];
  for (const candidate of incoming) {
    if (!candidate?.id || !candidate.title) continue;
    const sig = trackSignature(candidate);
    if (seenIds.has(candidate.id) || seenSigs.has(sig)) continue;
    seenIds.add(candidate.id);
    seenSigs.add(sig);
    out.push(candidate);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Fetches related tracks to continue playback seamlessly once a finite queue ends.
 * Prefers the artist's radio mix when the artist exists in Deezer, falling back to track search.
 */
export async function fetchAutoplayTracks(seed: Track, existingQueue: readonly Track[], limit = 15): Promise<Track[]> {
  const collected: Track[] = [];
  const primaryArtist = seed.artist.split(/[,;&]/)[0]?.trim() || seed.artist.trim();
  if (!primaryArtist) return [];

  try {
    const artists = await fetchArtistSearch(primaryArtist);
    const artistId = Number(artists[0]?.id);
    if (artists[0] && Number.isFinite(artistId) && artistId > 0) {
      const radioTracks = await fetchRadioBatch({
        id: artistId,
        name: artists[0].name,
        picture: artists[0].pictureUrl,
        source: 'artist'
      });
      collected.push(...filterFreshAutoplayTracks(existingQueue, radioTracks, seed, limit));
    }
  } catch {
    // fall through to catalog search fallback
  }

  if (collected.length < 3) {
    try {
      const searchRes = await fetchSearchPage(primaryArtist, 0);
      const mergedQueue = [...existingQueue, ...collected];
      const extra = filterFreshAutoplayTracks(mergedQueue, searchRes.tracks, seed, limit - collected.length);
      collected.push(...extra);
    } catch {
      // keep whatever we already collected
    }
  }

  return collected.slice(0, limit);
}
