import type { AlbumSummary, ArtistSummary, PodcastShowSummary, Track, TrackPage } from '../types/music';
import type { KeyValueStorage } from './scopedStorage';

/** One thing found by searching: what the suggestions list shows and what the recent searches keep. */
export type RecentItem =
  | { type: 'artist'; data: ArtistSummary }
  | { type: 'album' | 'playlist'; data: AlbumSummary }
  | { type: 'track'; data: Track }
  | { type: 'podcast'; data: PodcastShowSummary };

export const itemName = (item: RecentItem): string => (item.type === 'artist' ? item.data.name : item.data.title);

export const albumItem = (album: AlbumSummary): RecentItem => ({ type: album.kind === 'playlist' ? 'playlist' : 'album', data: album });

// ------------------------------------------------------------------ recent searches (INV-SEARCH-06)

/** Kept on this device, under the storage of the account (`useAuth().storage`). */
const RECENT_KEY = 'aurastream_recent_items';
/** The typed terms of the old version: not tied to an account and without a picture, so they are thrown away. */
const LEGACY_KEY = 'aurastream_recent_searches';
export const RECENT_LIMIT = 10;

const sameItem = (a: RecentItem, b: RecentItem) => a.type === b.type && a.data.id === b.data.id;

export const addRecent = (list: RecentItem[], item: RecentItem): RecentItem[] =>
  [item, ...list.filter((other) => !sameItem(other, item))].slice(0, RECENT_LIMIT);

export const removeRecent = (list: RecentItem[], item: RecentItem): RecentItem[] => list.filter((other) => !sameItem(other, item));

function isItem(value: unknown): value is RecentItem {
  const item = value as { type?: unknown; data?: { id?: unknown; name?: unknown; title?: unknown } } | null;
  if (!item?.data || typeof item.data.id !== 'string') return false;
  if (item.type === 'artist') return typeof item.data.name === 'string';
  return (item.type === 'album' || item.type === 'playlist' || item.type === 'track' || item.type === 'podcast') && typeof item.data.title === 'string';
}

export function loadRecent(storage: KeyValueStorage): RecentItem[] {
  try {
    const saved: unknown = JSON.parse(storage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter(isItem).slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

export function saveRecent(storage: KeyValueStorage, list: RecentItem[]): void {
  try {
    if (list.length === 0) storage.removeItem(RECENT_KEY);
    else storage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // storage full or blocked: the list lives until the app closes
  }
}

export function discardLegacyTerms(backing: Pick<Storage, 'removeItem'>): void {
  try {
    backing.removeItem(LEGACY_KEY);
  } catch {
    // blocked storage has nothing to discard
  }
}

// ------------------------------------------------------------------ the requests of a text (INV-SEARCH-03)

export interface SearchResults {
  tracks: Track[];
  nextIndex: number | null;
  albums: AlbumSummary[];
  artists: ArtistSummary[];
  podcasts: PodcastShowSummary[];
}

type SearchPage = TrackPage & { albums?: AlbumSummary[] };

export interface SearchFetchers {
  page: (query: string, signal: AbortSignal) => Promise<SearchPage>;
  artists: (query: string, signal: AbortSignal) => Promise<ArtistSummary[]>;
  podcasts: (query: string, signal: AbortSignal) => Promise<PodcastShowSummary[]>;
}

export interface SearchRequest {
  signal: AbortSignal;
  page: Promise<SearchPage>;
  artists: Promise<ArtistSummary[]>;
  podcasts: Promise<PodcastShowSummary[]>;
  /** Everything together; rejects when the search failed (no tracks page, or nothing to show and a part failed). */
  all: Promise<SearchResults>;
  /** Set once every part answered well. */
  results?: SearchResults;
}

/** How many shows the search lists, as the results screen always did. */
const PODCAST_LIMIT = 8;

/**
 * The requests of each text, made once: typing a text again, or pressing Enter on it, reuses the answer. A request
 * that fails (in any part) or is cancelled is forgotten, so asking again tries again.
 */
export function createSearchCache(fetchers: SearchFetchers) {
  const entries = new Map<string, SearchRequest & { controller: AbortController; pinned: boolean }>();

  const start = (query: string) => {
    const controller = new AbortController();
    const { signal } = controller;
    const page = fetchers.page(query, signal);
    const artists = fetchers.artists(query, signal);
    const podcasts = fetchers.podcasts(query, signal).then((shows) => shows.slice(0, PODCAST_LIMIT));
    const forget = () => {
      if (entries.get(query) === entry) entries.delete(query);
    };
    const all = Promise.allSettled([page, artists, podcasts]).then(([p, a, s]) => {
      if (p.status === 'rejected') throw p.reason;
      const results: SearchResults = {
        tracks: p.value.tracks,
        nextIndex: p.value.nextIndex,
        albums: p.value.albums ?? [],
        artists: a.status === 'fulfilled' ? a.value : [],
        podcasts: s.status === 'fulfilled' ? s.value : []
      };
      const failed = [a, s].find((part) => part.status === 'rejected') as PromiseRejectedResult | undefined;
      if (!failed) entry.results = results;
      else if (results.tracks.length + results.albums.length + results.artists.length + results.podcasts.length === 0) throw failed.reason;
      return results;
    });
    for (const part of [page, artists, podcasts, all]) part.catch(forget);
    const entry: SearchRequest & { controller: AbortController; pinned: boolean } = { controller, signal, pinned: false, page, artists, podcasts, all };
    entries.set(query, entry);
    return entry;
  };

  return {
    get: (query: string): SearchRequest => entries.get(query) ?? start(query),
    peek: (query: string): SearchRequest | undefined => entries.get(query),
    /** The results screen is using this request: a change of the typed text no longer cancels it. */
    pin(query: string) {
      const entry = entries.get(query);
      if (entry) entry.pinned = true;
    },
    /** The text changed before the answer: stop the request (an answered or pinned one is kept). */
    cancel(query: string) {
      const entry = entries.get(query);
      if (!entry || entry.pinned || entry.results) return;
      entries.delete(query);
      entry.controller.abort();
    }
  };
}

export type SearchCache = ReturnType<typeof createSearchCache>;

// ------------------------------------------------------------------ one list (INV-SEARCH-02)

const plain = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

/** 0: the name is the text; 1: starts with it; 2: has it; 3: none of these. */
function matchRank(query: string, name: string): number {
  const q = plain(query);
  const n = plain(name);
  if (n === q) return 0;
  if (n.startsWith(q)) return 1;
  return n.includes(q) ? 2 : 3;
}

/** The artists first and then everything else, the best matching name first (ties keep the catalog's order). */
export function orderSuggestions(query: string, results: Pick<SearchResults, 'tracks' | 'albums' | 'artists' | 'podcasts'>): RecentItem[] {
  const byName = (list: RecentItem[]) =>
    list
      .map((item) => ({ item, rank: matchRank(query, itemName(item)) }))
      .sort((a, b) => a.rank - b.rank)
      .map(({ item }) => item);
  return [
    ...byName(results.artists.map((data) => ({ type: 'artist', data }))),
    ...byName([
      ...results.albums.map(albumItem),
      ...results.tracks.map((data): RecentItem => ({ type: 'track', data })),
      ...results.podcasts.map((data): RecentItem => ({ type: 'podcast', data }))
    ])
  ];
}
