import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Track } from '../types/music';
import { useAuth } from './AuthContext';
import { emitUserDataChanged, onUserDataApplied } from '../utils/userDataEvents';
import { randomUuid } from '../utils/userData';
import {
  addTrackToPlaylist,
  createPlaylist,
  deletePlaylist,
  loadPlaylists,
  MAX_PLAYLISTS,
  movePlaylistTrack,
  playlistHasTrack,
  removeTrackFromPlaylist,
  renamePlaylist,
  savePlaylists,
  sortPlaylistTracks,
  type Playlist
} from '../utils/playlists';

interface PlaylistsContextType {
  playlists: Playlist[];
  /** Creates a playlist (with `firstTrack` in it, if given) and returns its id; null at the limit. */
  createNew: (name: string, firstTrack?: Track) => string | null;
  /** Creates a playlist populated with an array of tracks (e.g. smart AI playlist). */
  createWithTracks: (name: string, tracks: Track[]) => string | null;
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
  /** Adds the track to the playlist, or takes it out when it is already there. */
  toggleTrack: (id: string, track: Track) => void;
  /** Appends the track to the end of the playlist (no-op if already present). */
  addTrack: (id: string, track: Track) => void;
  removeTrack: (id: string, trackId: string) => void;
  moveTrack: (id: string, fromIndex: number, toIndex: number) => void;
  sortTracks: (id: string, sortBy: 'title' | 'artist') => void;
  /** Opens the "Adicionar à playlist" sheet for a track. */
  openAddToPlaylist: (track: Track) => void;
  /** The track the sheet is open for; null when it is closed. */
  sheetTrack: Track | null;
  closeAddToPlaylist: () => void;
  /** Opens "Criar com IA" (the playlist made from a description), from the library or the home screen. */
  openSmartPlaylist: () => void;
  smartOpen: boolean;
  closeSmartPlaylist: () => void;
  /** Opens "Importar do Spotify", from the library playlists screen. */
  openSpotifyImport: () => void;
  spotifyImportOpen: boolean;
  closeSpotifyImport: () => void;
}

const PlaylistsContext = createContext<PlaylistsContextType | null>(null);

// A uuid: it is also the playlist's id in the account
const newId = randomUuid;

export const PlaylistsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { storage } = useAuth();
  const [playlists, setPlaylists] = useState<Playlist[]>(() => loadPlaylists(storage));
  const [sheetTrack, setSheetTrack] = useState<Track | null>(null);
  const [smartOpen, setSmartOpen] = useState(false);
  const openSmartPlaylist = useCallback(() => setSmartOpen(true), []);
  const closeSmartPlaylist = useCallback(() => setSmartOpen(false), []);
  const [spotifyImportOpen, setSpotifyImportOpen] = useState(false);
  const openSpotifyImport = useCallback(() => setSpotifyImportOpen(true), []);
  const closeSpotifyImport = useCallback(() => setSpotifyImportOpen(false), []);

  useEffect(() => {
    savePlaylists(storage, playlists);
    emitUserDataChanged();
  }, [playlists, storage]);

  // The account's playlists arrived (or changed on another device)
  useEffect(() => onUserDataApplied(() => setPlaylists(loadPlaylists(storage))), [storage]);

  const createNew = useCallback(
    (name: string, firstTrack?: Track): string | null => {
      if (playlists.length >= MAX_PLAYLISTS) return null;
      const id = newId();
      setPlaylists((current) => {
        const next = createPlaylist(current, name, id, Date.now());
        if (!next) return current;
        return firstTrack ? addTrackToPlaylist(next, id, firstTrack) : next;
      });
      return id;
    },
    [playlists.length]
  );

  const createWithTracks = useCallback(
    (name: string, tracks: Track[]): string | null => {
      if (playlists.length >= MAX_PLAYLISTS) return null;
      const id = newId();
      setPlaylists((current) => {
        const next = createPlaylist(current, name, id, Date.now());
        if (!next) return current;
        return next.map((p) => (p.id === id ? { ...p, tracks } : p));
      });
      return id;
    },
    [playlists.length]
  );

  const rename = useCallback((id: string, name: string) => setPlaylists((c) => renamePlaylist(c, id, name)), []);
  const remove = useCallback((id: string) => setPlaylists((c) => deletePlaylist(c, id)), []);
  const addTrack = useCallback((id: string, track: Track) => setPlaylists((c) => addTrackToPlaylist(c, id, track)), []);
  const removeTrack = useCallback((id: string, trackId: string) => setPlaylists((c) => removeTrackFromPlaylist(c, id, trackId)), []);
  const moveTrack = useCallback((id: string, fromIndex: number, toIndex: number) => setPlaylists((c) => movePlaylistTrack(c, id, fromIndex, toIndex)), []);
  const sortTracks = useCallback((id: string, sortBy: 'title' | 'artist') => setPlaylists((c) => sortPlaylistTracks(c, id, sortBy)), []);
  const toggleTrack = useCallback(
    (id: string, track: Track) =>
      setPlaylists((c) =>
        playlistHasTrack(c.find((p) => p.id === id), track.id) ? removeTrackFromPlaylist(c, id, track.id) : addTrackToPlaylist(c, id, track)
      ),
    []
  );
  const openAddToPlaylist = useCallback((track: Track) => setSheetTrack(track), []);
  const closeAddToPlaylist = useCallback(() => setSheetTrack(null), []);

  const value = useMemo(
    () => ({
      playlists,
      createNew,
      createWithTracks,
      rename,
      remove,
      toggleTrack,
      addTrack,
      removeTrack,
      moveTrack,
      sortTracks,
      openAddToPlaylist,
      sheetTrack,
      closeAddToPlaylist,
      openSmartPlaylist,
      smartOpen,
      closeSmartPlaylist,
      openSpotifyImport,
      spotifyImportOpen,
      closeSpotifyImport
    }),
    [
      playlists,
      createNew,
      createWithTracks,
      rename,
      remove,
      toggleTrack,
      addTrack,
      removeTrack,
      moveTrack,
      sortTracks,
      openAddToPlaylist,
      sheetTrack,
      closeAddToPlaylist,
      openSmartPlaylist,
      smartOpen,
      closeSmartPlaylist,
      openSpotifyImport,
      spotifyImportOpen,
      closeSpotifyImport
    ]
  );

  return <PlaylistsContext.Provider value={value}>{children}</PlaylistsContext.Provider>;
};

export const usePlaylists = () => {
  const context = useContext(PlaylistsContext);
  if (!context) throw new Error('usePlaylists must be used within a PlaylistsProvider');
  return context;
};
