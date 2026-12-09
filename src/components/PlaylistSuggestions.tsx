import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, Music, Pause, Play, Plus, RefreshCw } from 'lucide-react';
import type { Track } from '../types/music';
import { useAudio } from '../context/AudioContext';
import { apiFetch } from '../utils/apiFetch';
import { formatTime } from '../utils/audioEngine';
import { fetchFreshPreviewUrl } from '../utils/catalogClient';
import { isPreviewStale } from '../utils/previewUrl';
import { RemoteImage } from './RemoteImage';

const VISIBLE_COUNT = 6;
const FETCH_BATCH_SIZE = 14;
const RESERVE_LOW_WATERMARK = 3;

interface PlaylistSuggestionsProps {
  playlistId: string;
  playlistTracks: Track[];
  fallbackSeedTracks: Track[];
  onAddTrack: (track: Track) => void;
}

interface SuggestionsApiResponse {
  tracks?: Track[];
  error?: string;
}

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function signatureOf(track: Pick<Track, 'title' | 'artist'>): string {
  return `${normalize(track.title)}|${normalize(track.artist)}`;
}

/**
 * "Músicas Sugeridas" section at the bottom of the user's Library playlists:
 * - Lazy-loads only when scrolled to the bottom of the playlist (IntersectionObserver).
 * - Resets whenever the user leaves and re-enters the playlist (mounted per playlist visit).
 * - Tapping a suggested row plays/pauses its 30s preview; tapping "+" appends it to the playlist
 *   and immediately fills that exact slot with the next suggestion, keeping 6 visible tracks.
 * - Includes an explicit "Atualizar sugestões" button below the 6th track.
 */
export const PlaylistSuggestions: React.FC<PlaylistSuggestionsProps> = ({
  playlistId,
  playlistTracks,
  fallbackSeedTracks,
  onAddTrack
}) => {
  const { isPlaying: mainIsPlaying, togglePlayPause: toggleMainPlayPause } = useAudio();

  const [triggered, setTriggered] = useState(false);
  const [visible, setVisible] = useState<Array<Track | null>>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);

  const sentinelRef = useRef<HTMLDivElement>(null);
  const reserveRef = useRef<Track[]>([]);
  const shownHistoryRef = useRef<Array<{ id: string; title: string; artist: string }>>([]);
  const requestSeqRef = useRef(0);
  const refillingRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Latest props in refs so async operations always reflect additions/removals without restarting observers
  const playlistTracksRef = useRef(playlistTracks);
  playlistTracksRef.current = playlistTracks;
  const fallbackSeedsRef = useRef(fallbackSeedTracks);
  fallbackSeedsRef.current = fallbackSeedTracks;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const mainIsPlayingRef = useRef(mainIsPlaying);
  mainIsPlayingRef.current = mainIsPlaying;

  const stopPreview = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    setPreviewingId(null);
  }, []);

  // Stop local preview if user leaves playlist or starts main AudioContext playback
  useEffect(() => () => stopPreview(), [stopPreview]);

  const prevMainPlayingRef = useRef(mainIsPlaying);
  useEffect(() => {
    if (!prevMainPlayingRef.current && mainIsPlaying) {
      stopPreview();
    }
    prevMainPlayingRef.current = mainIsPlaying;
  }, [mainIsPlaying, stopPreview]);

  const requestBatch = useCallback(
    async (extraExclude: Track[] = []): Promise<Track[]> => {
      const currentPlaylist = playlistTracksRef.current;
      const excludeMap = new Map<string, { id: string; title: string; artist: string }>();

      for (const t of currentPlaylist) {
        excludeMap.set(t.id, { id: t.id, title: t.title, artist: t.artist });
      }
      for (const t of shownHistoryRef.current) {
        excludeMap.set(t.id, t);
      }
      for (const t of extraExclude) {
        excludeMap.set(t.id, { id: t.id, title: t.title, artist: t.artist });
      }

      const response = await apiFetch('/api/smart-playlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'suggestions',
          playlistTracks: currentPlaylist.map((t) => ({
            id: t.id,
            title: t.title,
            artist: t.artist,
            album: t.album
          })),
          fallbackSeedTracks: fallbackSeedsRef.current.slice(0, 24).map((t) => ({
            id: t.id,
            title: t.title,
            artist: t.artist,
            album: t.album
          })),
          exclude: Array.from(excludeMap.values()),
          targetCount: FETCH_BATCH_SIZE
        })
      });

      const data = (await response.json().catch(() => ({}))) as SuggestionsApiResponse;
      if (!response.ok) {
        throw new Error(data.error || 'Não foi possível carregar sugestões agora.');
      }
      return Array.isArray(data.tracks) ? data.tracks : [];
    },
    []
  );

  const filterOutKnown = useCallback((candidates: Track[], currentVisible: Array<Track | null>): Track[] => {
    const blockedIds = new Set<string>(playlistTracksRef.current.map((t) => t.id));
    const blockedSigs = new Set<string>(playlistTracksRef.current.map(signatureOf));
    for (const t of currentVisible) {
      if (!t) continue;
      blockedIds.add(t.id);
      blockedSigs.add(signatureOf(t));
    }
    const out: Track[] = [];
    const seen = new Set<string>();
    for (const item of candidates) {
      const sig = signatureOf(item);
      if (blockedIds.has(item.id) || blockedSigs.has(sig) || seen.has(item.id) || seen.has(sig)) continue;
      seen.add(item.id);
      seen.add(sig);
      out.push(item);
    }
    return out;
  }, []);

  const loadSuggestions = useCallback(
    async (mode: 'initial' | 'refresh') => {
      const seq = ++requestSeqRef.current;
      stopPreview();
      setError(null);
      setPreviewNotice(null);
      if (mode === 'initial') setLoading(true);
      else setRefreshing(true);

      try {
        const fetched = await requestBatch();
        if (seq !== requestSeqRef.current) return;

        const filtered = filterOutKnown(fetched, []);
        const nextVisible = filtered.slice(0, VISIBLE_COUNT);
        const nextReserve = filtered.slice(VISIBLE_COUNT);

        for (const t of nextVisible) {
          shownHistoryRef.current.push({ id: t.id, title: t.title, artist: t.artist });
        }
        reserveRef.current = nextReserve;
        setVisible(nextVisible);
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        setError((err as Error).message || 'Não foi possível carregar sugestões agora.');
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [filterOutKnown, requestBatch, stopPreview]
  );

  const refillReserveInBackground = useCallback(
    async (justAdded: Track) => {
      if (refillingRef.current) return;
      refillingRef.current = true;
      const seqAtStart = requestSeqRef.current;
      try {
        const currentVis = visibleRef.current.filter((t): t is Track => t !== null);
        const fetched = await requestBatch([justAdded, ...currentVis, ...reserveRef.current]);
        if (seqAtStart !== requestSeqRef.current) return;

        const clean = filterOutKnown(fetched, [...visibleRef.current, ...reserveRef.current]);
        // Fill any pending null slots (in case the user tapped "+" faster than reserve) first
        const remaining = [...clean];
        setVisible((prev) => {
          if (!prev.some((slot) => slot === null)) return prev;
          const filled = prev.map((slot) => {
            if (slot !== null) return slot;
            const replacement = remaining.shift() ?? null;
            if (replacement) {
              shownHistoryRef.current.push({ id: replacement.id, title: replacement.title, artist: replacement.artist });
            }
            return replacement;
          });
          // Drop any still-null slots if the backend couldn't provide more tracks
          return filled.filter((slot): slot is Track => slot !== null);
        });
        reserveRef.current = [...reserveRef.current, ...remaining];
      } catch {
        setVisible((prev) => (prev.some((slot) => slot === null) ? prev.filter((slot): slot is Track => slot !== null) : prev));
      } finally {
        refillingRef.current = false;
      }
    },
    [filterOutKnown, requestBatch]
  );

  // Observe when the user scrolls down to the bottom of the playlist
  useEffect(() => {
    if (triggered) return;
    const node = sentinelRef.current;
    if (!node) return;

    if (typeof IntersectionObserver === 'undefined') {
      setTriggered(true);
      void loadSuggestions('initial');
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          setTriggered(true);
          void loadSuggestions('initial');
        }
      },
      { rootMargin: '40px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [triggered, loadSuggestions, playlistId]);

  const handleTogglePreview = async (track: Track) => {
    setPreviewNotice(null);
    if (previewingId === track.id) {
      stopPreview();
      return;
    }

    stopPreview();
    setPreviewingId(track.id);

    if (mainIsPlayingRef.current) {
      toggleMainPlayPause();
    }

    let url = track.sources?.previewUrl ?? '';
    if (!url || isPreviewStale(url)) {
      const fresh = await fetchFreshPreviewUrl(track.id);
      if (fresh) url = fresh;
    }

    if (!url) {
      setPreviewingId(null);
      setPreviewNotice(`Prévia indisponível para "${track.title}".`);
      return;
    }

    const audio = new Audio(url);
    audioRef.current = audio;
    audio.onended = () => {
      if (audioRef.current === audio) {
        audioRef.current = null;
        setPreviewingId(null);
      }
    };
    audio.onerror = () => {
      if (audioRef.current === audio) {
        audioRef.current = null;
        setPreviewingId(null);
        setPreviewNotice(`Não foi possível reproduzir a prévia de "${track.title}".`);
      }
    };

    try {
      await audio.play();
    } catch {
      if (audioRef.current === audio) {
        audioRef.current = null;
        setPreviewingId(null);
      }
    }
  };

  const handleAddTrack = (slotIndex: number, track: Track) => {
    if (previewingId === track.id) stopPreview();
    setPreviewNotice(null);

    // 1. Append track to the end of the open playlist
    onAddTrack(track);

    // 2. Pull next valid replacement from reserve for the exact same index
    const currentVis = visibleRef.current;
    const blockedIds = new Set<string>([
      track.id,
      ...playlistTracksRef.current.map((t) => t.id),
      ...currentVis.filter((t): t is Track => t !== null).map((t) => t.id)
    ]);
    const blockedSigs = new Set<string>([
      signatureOf(track),
      ...playlistTracksRef.current.map(signatureOf),
      ...currentVis.filter((t): t is Track => t !== null).map(signatureOf)
    ]);

    let replacement: Track | null = null;
    const remainingReserve: Track[] = [];
    for (const candidate of reserveRef.current) {
      if (!replacement && !blockedIds.has(candidate.id) && !blockedSigs.has(signatureOf(candidate))) {
        replacement = candidate;
      } else if (!blockedIds.has(candidate.id) && !blockedSigs.has(signatureOf(candidate))) {
        remainingReserve.push(candidate);
      }
    }
    reserveRef.current = remainingReserve;

    if (replacement) {
      shownHistoryRef.current.push({ id: replacement.id, title: replacement.title, artist: replacement.artist });
    }

    setVisible((prev) => prev.map((item, idx) => (idx === slotIndex ? replacement : item)));

    // 3. Silently replenish reserve when running low (or if reserve was empty)
    if (!replacement || reserveRef.current.length < RESERVE_LOW_WATERMARK) {
      void refillReserveInBackground(track);
    }
  };

  const hasAnyRows = visible.length > 0;

  return (
    <section
      ref={sentinelRef}
      aria-label="Músicas Sugeridas"
      data-testid="playlist-suggestions"
      className="mt-4 pt-5 px-4 pb-4 border-t border-separator"
    >
      <div className="mb-3">
        <h2 className="text-[20px] font-bold text-label tracking-tight">Músicas Sugeridas</h2>
        <p className="text-[13px] text-label-secondary mt-0.5">Com base nas músicas nesta playlist</p>
      </div>

      {previewNotice && (
        <p className="mb-2 text-[12px] text-label-secondary" role="status">
          {previewNotice}
        </p>
      )}

      {(!triggered || loading) && !hasAnyRows && (
        <div className="space-y-1" aria-busy="true" aria-label="Carregando músicas sugeridas">
          {Array.from({ length: VISIBLE_COUNT }).map((_, i) => (
            <div key={i} className="flex items-center justify-between py-2 animate-pulse">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="w-12 h-12 rounded-cover bg-fill-tertiary shrink-0" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="h-3.5 w-40 max-w-[70%] rounded bg-fill-tertiary" />
                  <div className="h-3 w-28 max-w-[50%] rounded bg-fill-tertiary" />
                </div>
              </div>
              <div className="w-9 h-9 rounded-full bg-fill-tertiary shrink-0 ml-3" />
            </div>
          ))}
        </div>
      )}

      {error && !hasAnyRows && !loading && (
        <div className="py-6 text-center space-y-2.5" role="alert">
          <div className="flex items-center justify-center gap-1.5 text-[13px] text-rose-500">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadSuggestions('initial')}
            className="min-h-[44px] px-4 py-2 rounded-full bg-fill-tertiary hover:bg-fill-secondary text-[14px] font-medium text-label active:scale-95 transition-transform"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {hasAnyRows && (
        <>
          <div data-testid="suggestions-list">
            {visible.map((track, idx) => {
              if (!track) {
                return (
                  <div
                    key={`pending-${idx}`}
                    className="relative flex items-center justify-between py-2 after:absolute after:bottom-0 after:left-[3.75rem] after:right-0 after:h-[0.5px] after:bg-separator"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1 animate-pulse">
                      <div className="w-12 h-12 rounded-cover bg-fill-tertiary shrink-0" />
                      <div className="space-y-1.5 flex-1">
                        <div className="h-3.5 w-32 rounded bg-fill-tertiary" />
                        <div className="h-3 w-24 rounded bg-fill-tertiary" />
                      </div>
                    </div>
                    <div className="w-11 h-11 flex items-center justify-center shrink-0">
                      <Loader2 className="w-4 h-4 animate-spin text-label-secondary" aria-hidden="true" />
                    </div>
                  </div>
                );
              }

              const isPreviewing = previewingId === track.id;

              return (
                <div
                  key={`${idx}-${track.id}`}
                  data-testid={`suggestion-row-${idx}`}
                  className="relative flex items-center justify-between py-2 after:absolute after:bottom-0 after:left-[3.75rem] after:right-0 after:h-[0.5px] after:bg-separator"
                >
                  <button
                    type="button"
                    onClick={() => void handleTogglePreview(track)}
                    aria-label={isPreviewing ? `Pausar prévia de ${track.title}` : `Ouvir prévia de 30 segundos de ${track.title}`}
                    className="flex items-center justify-between gap-2 min-w-0 flex-1 text-left cursor-pointer active:opacity-75 transition-opacity"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="relative w-12 h-12 rounded-cover overflow-hidden shrink-0 bg-elevated-2 flex items-center justify-center ring-[0.5px] ring-white/10">
                        <Music className="w-4 h-4 text-label-tertiary" aria-hidden="true" />
                        <RemoteImage
                          src={track.coverUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          sizes="48px"
                          loading="lazy"
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                        <div
                          className={`absolute inset-0 flex items-center justify-center transition-opacity ${
                            isPreviewing ? 'bg-black/55 opacity-100' : 'bg-black/30 opacity-0 hover:opacity-100'
                          }`}
                        >
                          {isPreviewing ? (
                            <Pause className="w-4 h-4 text-white fill-current" aria-hidden="true" />
                          ) : (
                            <Play className="w-4 h-4 text-white fill-current" aria-hidden="true" />
                          )}
                        </div>
                      </div>

                      <div className="min-w-0 text-left flex-1">
                        <p className={`text-[16px] truncate ${isPreviewing ? 'text-accent font-medium' : 'text-label'}`}>
                          {track.title}
                        </p>
                        <p className="text-[13px] text-label-secondary truncate">
                          {track.artist}
                          {isPreviewing ? ' · Prévia 30s' : ''}
                        </p>
                      </div>
                    </div>

                    <span className="text-[12px] text-label-secondary tabular-nums shrink-0">
                      {formatTime(track.duration)}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAddTrack(idx, track)}
                    aria-label={`Adicionar ${track.title} à playlist`}
                    data-testid={`suggestion-add-${idx}`}
                    className="min-w-[44px] min-h-[44px] shrink-0 ml-1 rounded-full flex items-center justify-center text-accent hover:bg-fill-tertiary active:scale-90 transition-transform"
                  >
                    <Plus className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>

          {error && (
            <p className="mt-2 text-[12px] text-rose-500 text-center" role="alert">
              {error}
            </p>
          )}

          <div className="pt-4 flex justify-center">
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadSuggestions('refresh')}
              data-testid="refresh-suggestions"
              className="min-h-[44px] px-5 py-2.5 rounded-full bg-fill-tertiary hover:bg-fill-secondary text-[14px] font-semibold text-label flex items-center gap-2 disabled:opacity-50 active:scale-95 transition-transform"
            >
              <RefreshCw className={`w-4 h-4 text-accent ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{refreshing ? 'Atualizando sugestões...' : 'Atualizar sugestões'}</span>
            </button>
          </div>
        </>
      )}
    </section>
  );
};
