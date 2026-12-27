import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Loader2, X } from 'lucide-react';
import type { Track } from '../types/music';
import { prefetchResolved } from '../utils/audioEngine';
import { itemName, orderSuggestions, type RecentItem, type SearchCache, type SearchResults } from '../utils/recentSearches';
import { CdCover } from './CdCover';
import { RemoteImage } from './RemoteImage';

/** Fewer letters than this search nothing by themselves, and the search waits this long after the last key. */
export const SUGGEST_MIN_LENGTH = 2;
const SUGGEST_DELAY_MS = 400;

export interface Suggestions {
  results: SearchResults | null;
  error: string | null;
  retry: () => void;
}

/**
 * The results for the text being typed (INV-SEARCH-02 to 04). `query` is null while there is nothing to suggest (short
 * text, or the full results are on screen). An answer of a text that changed is ignored and its request cancelled.
 */
export function useSuggestions(query: string | null, cache: SearchCache): Suggestions {
  const [answer, setAnswer] = useState<{ query: string; results: SearchResults | null; error: string | null } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setAnswer(null);
    if (query === null) return;
    let current = true;
    const ask = () => {
      cache.get(query).all.then(
        (results) => current && setAnswer({ query, results, error: null }),
        (err: unknown) => current && setAnswer({ query, results: null, error: (err instanceof Error && err.message) || 'Não foi possível buscar agora.' })
      );
    };
    // A text already asked shows at once
    const timer = cache.peek(query) ? (ask(), undefined) : setTimeout(ask, SUGGEST_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
      cache.cancel(query);
    };
  }, [query, cache, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const fresh = answer && answer.query === query ? answer : null;
  return { results: fresh?.results ?? null, error: fresh?.error ?? null, retry };
}

const TYPE_LABEL: Record<RecentItem['type'], string> = { artist: 'Artista', album: 'Álbum', playlist: 'Playlist', track: 'Música', podcast: 'Podcast' };

const subtitleOf = (item: RecentItem): string => {
  const by = item.type === 'artist' ? '' : item.type === 'podcast' ? item.data.author : item.data.artist;
  return [TYPE_LABEL[item.type], by].filter(Boolean).join(' · ');
};

const Picture: React.FC<{ item: RecentItem }> = ({ item }) => {
  const shape = `h-14 w-14 shrink-0 object-cover bg-fill-tertiary ${item.type === 'artist' ? 'rounded-full' : 'rounded-cover'}`;
  if ((item.type === 'album' || item.type === 'playlist') && item.data.covers) {
    return <CdCover url={item.data.coverUrl} covers={item.data.covers} alt="" className={shape} iconClassName="h-7 w-7 text-white/70" />;
  }
  const src = item.type === 'artist' ? item.data.pictureUrl : item.data.coverUrl;
  return <RemoteImage src={src} alt="" referrerPolicy="no-referrer" loading="lazy" className={shape} />;
};

const Row: React.FC<{ item: RecentItem; onOpen: () => void }> = ({ item, onOpen }) => (
  <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left active:opacity-60">
    <Picture item={item} />
    <span className="min-w-0">
      <span className="block truncate text-[17px] text-label">{itemName(item)}</span>
      <span className="block truncate text-[15px] text-label-secondary">{subtitleOf(item)}</span>
    </span>
  </button>
);

/** Ask the shared cache about the songs shown, so tapping one already played starts with no wait (never spends quota). */
function usePrefetchTracks(items: RecentItem[]) {
  const ids = items.flatMap((item) => (item.type === 'track' ? [item.data.id] : [])).join(',');
  useEffect(() => {
    const tracks = items.flatMap((item): Track[] => (item.type === 'track' ? [item.data] : []));
    if (tracks.length > 0) prefetchResolved(tracks.slice(0, 40));
  }, [ids]);
}

interface SearchSuggestionsProps extends Suggestions {
  query: string;
  onOpen: (item: RecentItem) => void;
  /** Something else already answers the text (the row of historic CDs): no "nothing found". */
  hasOtherResults: boolean;
}

/** One list of artists, albums and playlists, songs and podcasts for the text being typed (INV-SEARCH-02). */
export const SearchSuggestions: React.FC<SearchSuggestionsProps> = ({ query, results, error, retry, onOpen, hasOtherResults }) => {
  const items = results ? orderSuggestions(query, results) : [];
  usePrefetchTracks(items);

  if (error) {
    return (
      <div className="px-4 py-10 text-center text-xs text-label-secondary space-y-2">
        <AlertCircle className="w-6 h-6 mx-auto text-accent" aria-hidden="true" />
        <p role="alert">{error}</p>
        <button type="button" onClick={retry} className="px-3.5 py-1.5 rounded-full bg-fill-tertiary hover:bg-fill-secondary text-label font-medium active:scale-95">
          Tentar de novo
        </button>
      </div>
    );
  }
  if (!results) {
    return (
      <div role="status" className="px-4 py-12 text-center text-label-secondary space-y-3">
        <Loader2 className="w-7 h-7 text-accent animate-spin mx-auto" />
        <p className="text-xs">Buscando...</p>
      </div>
    );
  }
  if (items.length === 0) {
    return hasOtherResults ? null : <p className="px-4 py-10 text-center text-xs text-label-secondary">Nada encontrado para "{query}".</p>;
  }
  return (
    <section aria-label="Resultados da busca" className="px-4">
      <ul>
        {items.map((item) => (
          <li key={`${item.type}-${item.data.id}`} className="flex">
            <Row item={item} onOpen={() => onOpen(item)} />
          </li>
        ))}
      </ul>
    </section>
  );
};

interface RecentSearchesProps {
  items: RecentItem[];
  onOpen: (item: RecentItem) => void;
  onRemove: (item: RecentItem) => void;
  onClear: () => void;
}

/** What was opened or played from the search, with its picture (INV-SEARCH-06). */
export const RecentSearches: React.FC<RecentSearchesProps> = ({ items, onOpen, onRemove, onClear }) => {
  usePrefetchTracks(items);
  return (
    <section aria-label="Buscas recentes" className="px-4">
      <h2 className="text-[22px] font-bold text-label tracking-tight mb-1">Buscas recentes</h2>
      <ul>
        {items.map((item) => (
          <li key={`${item.type}-${item.data.id}`} className="flex items-center gap-1">
            <Row item={item} onOpen={() => onOpen(item)} />
            <button
              type="button"
              onClick={() => onRemove(item)}
              aria-label={`Remover ${itemName(item)} do histórico`}
              className="h-11 w-11 shrink-0 flex items-center justify-center rounded-full text-label-secondary hover:text-label"
            >
              <X className="w-4 h-4" />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onClear} className="min-h-[44px] w-full text-[15px] font-medium text-accent active:opacity-60">
        Limpar buscas recentes
      </button>
    </section>
  );
};
