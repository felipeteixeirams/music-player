import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronUp, Download, Loader2, Music2, Pause, Play, Trash2, X } from 'lucide-react';
import type { Track } from '../types/music';
import { apiFetch } from '../utils/apiFetch';
import { isPlaylistNameTaken } from '../utils/playlists';
import { usePlaylists } from '../context/PlaylistsContext';
import { RemoteImage } from './RemoteImage';

interface SpotifyImportSheetProps {
  onOpenPlaylist: (id: string) => void;
}

interface RawSpotifyTrack {
  title: string;
  artist: string;
  durationMs?: number;
}

interface SpotifyReadResponse {
  playlistId: string;
  title: string;
  coverUrl?: string;
  totalCount: number;
  truncated: boolean;
  tracks: RawSpotifyTrack[];
}

interface SpotifyMatchBatchResponse {
  matched: Track[];
  unmatched: RawSpotifyTrack[];
}

const MATCH_BATCH_SIZE = 20;

type Step = 'input' | 'reading' | 'matching' | 'preview';

/**
 * Spotify Playlist Import Sheet: paste a public Spotify playlist link, read tracks via embed,
 * map them against Deezer/iTunes in batches with progress feedback, preview found & unmatched tracks, and save.
 */
export const SpotifyImportSheet: React.FC<SpotifyImportSheetProps> = ({ onOpenPlaylist }) => {
  const { playlists, createWithTracks, spotifyImportOpen, closeSpotifyImport } = usePlaylists();
  const [step, setStep] = useState<Step>('input');
  const [urlInput, setUrlInput] = useState('');
  const [title, setTitle] = useState('');
  const [truncated, setTruncated] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [matchedTracks, setMatchedTracks] = useState<Track[]>([]);
  const [unmatchedTracks, setUnmatchedTracks] = useState<RawSpotifyTrack[]>([]);
  const [showUnmatched, setShowUnmatched] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const cancelledRef = useRef(false);

  const stopPreview = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPreviewingId(null);
  };

  useEffect(() => () => {
    cancelledRef.current = true;
    stopPreview();
  }, []);

  useEffect(() => {
    if (spotifyImportOpen) {
      cancelledRef.current = false;
      setStep('input');
      setError(null);
      setUrlInput('');
      setTitle('');
      setTruncated(false);
      setProgress({ done: 0, total: 0 });
      setMatchedTracks([]);
      setUnmatchedTracks([]);
      setShowUnmatched(true);
    }
  }, [spotifyImportOpen]);

  if (!spotifyImportOpen) return null;

  const close = () => {
    cancelledRef.current = true;
    stopPreview();
    closeSpotifyImport();
  };

  const handleImport = async () => {
    const link = urlInput.trim();
    if (!link) return;
    cancelledRef.current = false;
    setError(null);
    stopPreview();
    setStep('reading');

    try {
      const readRes = await apiFetch('/api/spotify-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'read', url: link })
      });

      if (cancelledRef.current) return;

      if (!readRes.ok) {
        const json = (await readRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error || 'Não foi possível carregar a playlist. Verifique se o link está correto e se a playlist é pública.');
      }

      const rawData = (await readRes.json()) as SpotifyReadResponse;
      const items = Array.isArray(rawData.tracks) ? rawData.tracks : [];
      if (items.length === 0) {
        throw new Error('Nenhuma faixa encontrada nesta playlist. Verifique se ela é pública no Spotify.');
      }

      setProgress({ done: 0, total: items.length });
      setStep('matching');

      const allMatched: Track[] = [];
      const allUnmatched: RawSpotifyTrack[] = [];
      const seenIds: string[] = [];

      for (let i = 0; i < items.length; i += MATCH_BATCH_SIZE) {
        if (cancelledRef.current) return;
        const batch = items.slice(i, i + MATCH_BATCH_SIZE);
        const matchRes = await apiFetch('/api/spotify-import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'match', items: batch, excludeIds: seenIds })
        });

        if (cancelledRef.current) return;

        if (!matchRes.ok) {
          const json = (await matchRes.json().catch(() => ({}))) as { error?: string };
          throw new Error(json.error || 'Falha ao mapear faixas no catálogo.');
        }

        const batchResult = (await matchRes.json()) as SpotifyMatchBatchResponse;
        for (const t of batchResult.matched ?? []) {
          if (!seenIds.includes(t.id)) {
            seenIds.push(t.id);
            allMatched.push(t);
          }
        }
        allUnmatched.push(...(batchResult.unmatched ?? []));
        setProgress({ done: Math.min(items.length, i + batch.length), total: items.length });
      }

      if (allMatched.length === 0) {
        throw new Error('Nenhuma música desta playlist foi localizada no catálogo de áudio.');
      }

      setTitle(rawData.title || 'Playlist do Spotify');
      setTruncated(Boolean(rawData.truncated));
      setMatchedTracks(allMatched);
      setUnmatchedTracks(allUnmatched);
      setStep('preview');
    } catch (err: any) {
      if (cancelledRef.current) return;
      setError(err?.message || 'Não foi possível importar a playlist do Spotify.');
      setStep('input');
    }
  };

  const handleTogglePreview = (track: Track) => {
    const previewUrl = track.sources?.previewUrl;
    if (!previewUrl) return;
    if (previewingId === track.id) {
      stopPreview();
      return;
    }
    stopPreview();
    const audio = new Audio(previewUrl);
    audioRef.current = audio;
    setPreviewingId(track.id);
    audio.play().catch(() => setPreviewingId(null));
    audio.onended = () => setPreviewingId(null);
  };

  const handleRemoveMatched = (trackId: string) => {
    if (previewingId === trackId) stopPreview();
    setMatchedTracks((current) => current.filter((t) => t.id !== trackId));
  };

  const cleanTitle = title.trim();
  const titleTaken = isPlaylistNameTaken(playlists, cleanTitle);
  const canSave = cleanTitle.length > 0 && !titleTaken && matchedTracks.length > 0;
  const progressPct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  const handleSave = () => {
    if (!canSave) return;
    stopPreview();
    const id = createWithTracks(cleanTitle, matchedTracks);
    if (!id) {
      setError('Você atingiu o limite de playlists. Apague uma para criar outra.');
      return;
    }
    closeSpotifyImport();
    onOpenPlaylist(id);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center sm:justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="spotify-import-heading"
    >
      <div className="w-full max-w-lg bg-elevated border-t sm:border border-separator rounded-t-3xl sm:rounded-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl pb-[var(--safe-bottom)] sm:pb-0">
        <div className="sm:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1 bg-fill rounded-full" />
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-b border-separator">
          <div className="flex items-center gap-2.5 min-w-0">
            <Download className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
            <h2 id="spotify-import-heading" className="text-[17px] font-semibold text-label truncate">
              Importar do Spotify
            </h2>
          </div>
          <button
            type="button"
            onClick={close}
            className="min-w-[44px] min-h-[44px] -mr-2 rounded-full flex items-center justify-center text-label-secondary hover:text-label active:scale-95 transition-transform"
            aria-label="Fechar"
          >
            <span className="w-8 h-8 rounded-full bg-fill-tertiary flex items-center justify-center">
              <X className="w-4 h-4" />
            </span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {error && (
            <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/25 flex items-start gap-2.5 text-[13px] text-red-500 dark:text-red-400">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {step === 'input' && (
            <>
              <div>
                <label htmlFor="spotify-link" className="block text-[15px] font-medium text-label mb-2">
                  Link da playlist pública do Spotify
                </label>
                <input
                  id="spotify-link"
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && urlInput.trim()) handleImport();
                  }}
                  placeholder="https://open.spotify.com/playlist/..."
                  className="w-full h-12 px-3.5 rounded-2xl bg-fill-tertiary border border-separator text-[15px] text-label placeholder:text-label-tertiary focus:outline-none focus:border-accent"
                />
                <p className="mt-2 text-[13px] text-label-secondary leading-relaxed">
                  Cole o link de compartilhamento. A playlist precisa estar marcada como <strong className="font-semibold text-label">Pública</strong> no Spotify para leitura sem login.
                </p>
              </div>

              <button
                type="button"
                disabled={!urlInput.trim()}
                onClick={handleImport}
                className="w-full h-12 rounded-2xl bg-accent text-white font-semibold text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-40 whitespace-nowrap"
              >
                <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Ler playlist do Spotify</span>
              </button>
            </>
          )}

          {(step === 'reading' || step === 'matching') && (
            <div className="py-12 flex flex-col items-center justify-center gap-4 text-center" role="status">
              <Loader2 className="w-8 h-8 text-accent animate-spin" aria-hidden="true" />
              <div className="space-y-1.5 w-full max-w-xs">
                <p className="text-[16px] font-medium text-label">
                  {step === 'reading' ? 'Lendo playlist do Spotify…' : 'Mapeando faixas no catálogo…'}
                </p>
                {step === 'matching' && progress.total > 0 && (
                  <>
                    <p className="text-[13px] text-label-secondary tabular-nums">
                      {progress.done} de {progress.total} músicas verificadas
                    </p>
                    <div className="w-full h-1.5 rounded-full bg-fill-tertiary overflow-hidden mt-2">
                      <div
                        className="h-full bg-accent transition-all duration-200"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {step === 'preview' && (
            <>
              <div className="space-y-1.5">
                <label htmlFor="spotify-playlist-title" className="sr-only">
                  Nome da playlist
                </label>
                <input
                  id="spotify-playlist-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={60}
                  placeholder="Nome da playlist"
                  aria-invalid={titleTaken}
                  className="w-full text-[19px] font-bold text-label bg-transparent border-b border-separator focus:border-accent focus:outline-none transition-colors pb-1"
                />
                {titleTaken && (
                  <p className="text-[12px] text-red-500 dark:text-red-400">
                    Você já tem uma playlist com esse nome. Escolha outro.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-label-secondary">
                <div className="flex items-center gap-2">
                  <span className="tabular-nums font-medium text-label">{matchedTracks.length} encontradas</span>
                  {unmatchedTracks.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums text-amber-600 dark:text-amber-400">
                        {unmatchedTracks.length} não encontradas
                      </span>
                    </>
                  )}
                </div>
                <span className="text-[12px] text-label-tertiary">Toque na capa para ouvir 30 s</span>
              </div>

              {truncated && (
                <p className="text-[12px] text-label-secondary">
                  A leitura pública do Spotify retorna até as primeiras 100 faixas da playlist.
                </p>
              )}

              <div className="divide-y divide-separator max-h-[36vh] overflow-y-auto rounded-2xl bg-fill-tertiary/50 border border-separator">
                {matchedTracks.map((track) => {
                  const playing = previewingId === track.id;
                  const hasPreview = Boolean(track.sources?.previewUrl);
                  return (
                    <div key={track.id} className="flex items-center gap-3 p-2.5">
                      <button
                        type="button"
                        onClick={() => handleTogglePreview(track)}
                        disabled={!hasPreview}
                        className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0 bg-fill-tertiary group flex items-center justify-center disabled:opacity-60"
                        aria-label={playing ? `Pausar prévia de ${track.title}` : `Ouvir prévia de ${track.title}`}
                      >
                        {track.coverUrl ? (
                          <RemoteImage src={track.coverUrl} alt="" sizes="44px" className="w-full h-full object-cover" />
                        ) : (
                          <Music2 className="w-5 h-5 text-label-secondary" />
                        )}
                        {hasPreview && (
                          <span
                            className={`absolute inset-0 bg-black/45 flex items-center justify-center transition-opacity ${
                              playing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                            }`}
                          >
                            {playing ? (
                              <Pause className="w-5 h-5 text-white" />
                            ) : (
                              <Play className="w-5 h-5 text-white fill-white ml-0.5" />
                            )}
                          </span>
                        )}
                      </button>
                      <div className="min-w-0 flex-1">
                        <span className="block text-[14px] font-medium text-label truncate">{track.title}</span>
                        <span className="block text-[12px] text-label-secondary truncate">{track.artist}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveMatched(track.id)}
                        className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-label-tertiary hover:text-red-500 transition-colors"
                        aria-label={`Remover ${track.title}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {unmatchedTracks.length > 0 && (
                <div className="rounded-2xl bg-fill-tertiary/50 border border-separator overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowUnmatched((v) => !v)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between text-left text-[13px] font-medium text-amber-600 dark:text-amber-400"
                  >
                    <span className="tabular-nums">
                      {unmatchedTracks.length} música(s) não encontradas no catálogo
                    </span>
                    {showUnmatched ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
                  </button>
                  {showUnmatched && (
                    <ul className="px-3.5 pb-3 max-h-28 overflow-y-auto space-y-1 text-[12px] text-label-secondary border-t border-separator pt-2">
                      {unmatchedTracks.map((item, idx) => (
                        <li key={`${item.artist}-${item.title}-${idx}`} className="truncate">
                          {item.artist} — {item.title}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={handleSave}
                disabled={!canSave}
                className="w-full h-12 rounded-2xl bg-accent text-white font-semibold text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform shadow-lg shadow-accent/20 disabled:opacity-40 disabled:shadow-none whitespace-nowrap"
              >
                <span>Salvar na Biblioteca</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
