import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Track } from '../types/music';
import { useAuth } from './AuthContext';
import { emitUserDataChanged, onUserDataApplied } from '../utils/userDataEvents';
import { randomUuid, readSyncFlag } from '../utils/userData';
import { getSession } from '../utils/authClient';
import { readSupabaseConfig } from '../utils/supabaseConfig';
import { createRestCaller, RemoteError } from '../utils/supabaseRest';
import { createSharedRemote } from '../utils/sharedPlaylistsRemote';
import {
  inviteProblem,
  mergeCopies,
  movedCopies,
  OFFLINE_MESSAGE,
  wasInvited,
  type PendingInvite,
  type SharedPlaylist
} from '../utils/sharedPlaylists';
import { loadUnsent, saveUnsent, sentTracks } from '../utils/userDataSync';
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
  /** Shared lists the person can see (COLAB-3); one that still has a personal copy on this device is left out. */
  shared: SharedPlaylist[];
  invites: PendingInvite[];
  /** 'off': no login; 'unavailable': the database has no tables for it; 'error': it could not be read now. */
  sharing: SharingStatus;
  me: string | null;
  refreshShared: () => Promise<boolean>;
  /** Each action answers with null when it went, or with the reason to show. Nothing is queued (INV-COLAB-08). */
  invitePerson: (playlistId: string, personId: string) => Promise<string | null>;
  respondInvite: (playlistId: string, accept: boolean) => Promise<string | null>;
  cancelInvite: (playlistId: string) => Promise<string | null>;
}

export type SharingStatus = 'off' | 'loading' | 'ready' | 'unavailable' | 'error';

/** The last lists read from the account, so they are still on screen without network. */
const SHARED_KEY = 'aurastream_shared_playlists';

function loadShared(storage: Pick<Storage, 'getItem'>): SharedPlaylist[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(SHARED_KEY) ?? '[]');
    return Array.isArray(parsed) ? (parsed as SharedPlaylist[]).filter((l) => l && typeof l.id === 'string' && Array.isArray(l.tracks)) : [];
  } catch {
    return [];
  }
}

/** Of a personal playlist: what the account had got from this device, and what was taken out here since (not sent yet). */
function sentState(storage: Pick<Storage, 'getItem'>, playlists: Playlist[], id: string): { sent: Set<string>; removed: Set<string> } {
  const playlist = playlists.find((p) => p.id === id);
  if (!playlist) return { sent: new Set(), removed: new Set() };
  const sent = sentTracks(storage, playlist);
  return { sent, removed: new Set([...sent].filter((trackId) => !playlist.tracks.some((t) => t.id === trackId))) };
}

async function sharedAccount() {
  const config = readSupabaseConfig();
  if (!config) return null;
  const getUser = async () => {
    const session = await getSession().catch(() => null);
    return session ? { id: session.user.id, token: session.access_token } : null;
  };
  const user = await getUser();
  return user ? { config, user, getUser, remote: createSharedRemote(config, getUser) } : null;
}

const PlaylistsContext = createContext<PlaylistsContextType | null>(null);

// A uuid: it is also the playlist's id in the account
const newId = randomUuid;

export const PlaylistsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { storage, userId } = useAuth();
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

  // ------------------------------------------------------------- shared with one more person (COLAB-3)
  const [sharedLists, setSharedLists] = useState<SharedPlaylist[]>(() => loadShared(storage));
  const [invites, setInvites] = useState<PendingInvite[]>([]);
  const [sharing, setSharing] = useState<SharingStatus>(() => (readSupabaseConfig() && userId ? 'loading' : 'off'));
  const playlistsRef = useRef(playlists);
  playlistsRef.current = playlists;
  const sharedRef = useRef(sharedLists);
  sharedRef.current = sharedLists;
  const reading = useRef<Promise<unknown>>(Promise.resolve());

  const readShared = useCallback(async (): Promise<boolean> => {
    const account = userId ? await sharedAccount() : null;
    if (!account) {
      setSharing('off');
      return false;
    }
    // Another account signed in meanwhile: what it reads is not this one's to keep
    if (account.user.id !== userId) return false;
    try {
      // Before the read: only these are sure to have left before what it answers
      const before = loadUnsent(storage).map((p) => p.id);
      const { lists, invites: pending } = await account.remote.fetchShared();
      // A moved playlist this device (or another of the account) still had: keep what it never sent, drop the copy. What
      // it had sent and the shared list lacks was taken out there on purpose, and does not go back (INV-COLAB-08)
      const call = createRestCaller(account.config, account.getUser);
      for (const { id } of movedCopies(mergeCopies(loadUnsent(storage), playlistsRef.current), lists, userId)) {
        const aside = loadUnsent(storage).some((p) => p.id === id);
        // Without a pending change and without the row in the account, the account sync removes it by itself
        if (!aside && !readSyncFlag(storage)) {
          const rows = (await (await call(`/playlists?select=id&id=eq.${encodeURIComponent(id)}`)).json()) as unknown[];
          if (rows.length === 0) continue;
        }
        const list = lists.find((l) => l.id === id)!;
        // Taken once, before the account is read: a track sent from here on is not in it, and still counts as unsent
        const { sent, removed } = sentState(storage, playlistsRef.current, id);
        let added: Track[];
        try {
          added = await account.remote.adopt(
            id,
            list.trackIds,
            () => [
              ...loadUnsent(storage).filter((p) => p.id === id).flatMap((p) => p.tracks),
              ...playlistsRef.current.filter((p) => p.id === id).flatMap((p) => p.tracks.filter((t) => !sent.has(t.id)))
            ],
            removed
          );
        } catch {
          continue; // the copy stays until what it has is in the shared list
        }
        list.tracks = [...list.tracks, ...added];
        list.trackIds = [...list.trackIds, ...added.map((t) => t.id)];
        saveUnsent(storage, loadUnsent(storage).filter((p) => p.id !== id));
        setPlaylists((current) => {
          const there = new Set(list.trackIds);
          const unsent = current.some((p) => p.id === id && p.tracks.some((t) => !there.has(t.id) && !sent.has(t.id)));
          return unsent || !current.some((p) => p.id === id) ? current : deletePlaylist(current, id);
        });
      }
      // The others that left were deleted, not moved
      const moved = new Set(lists.filter((l) => l.ownerId === userId && wasInvited(l)).map((l) => l.id));
      saveUnsent(storage, loadUnsent(storage).filter((p) => moved.has(p.id) || !before.includes(p.id)));
      if ((await account.getUser())?.id !== userId) return false;
      setSharedLists(lists);
      setInvites(pending);
      setSharing('ready');
      try {
        storage.setItem(SHARED_KEY, JSON.stringify(lists));
      } catch {
        // full or private storage: the lists then last for this session
      }
      return true;
    } catch (error) {
      setSharing(error instanceof RemoteError && error.status === 404 ? 'unavailable' : 'error');
      return false;
    }
  }, [userId, storage]);

  // One read at a time: two would adopt the same copy twice
  const refreshShared = useCallback((): Promise<boolean> => {
    const next = reading.current.then(readShared, readShared);
    reading.current = next;
    return next;
  }, [readShared]);

  useEffect(() => {
    void refreshShared();
    const onForeground = () => {
      if (document.visibilityState === 'visible') void refreshShared();
    };
    document.addEventListener('visibilitychange', onForeground);
    window.addEventListener('online', onForeground);
    return () => {
      document.removeEventListener('visibilitychange', onForeground);
      window.removeEventListener('online', onForeground);
    };
  }, [refreshShared]);

  // The account's playlists arrived (or changed on another device). One that left may have been moved: the shared lists
  // say so, and take the tracks the sync kept aside because the account never got them (INV-COLAB-08)
  useEffect(
    () =>
      onUserDataApplied(() => {
        const loaded = loadPlaylists(storage);
        const kept = new Set(loaded.map((p) => p.id));
        const left = playlistsRef.current.some((p) => !kept.has(p.id));
        setPlaylists(loaded);
        playlistsRef.current = loaded;
        if (left && userId && readSupabaseConfig()) void refreshShared();
      }),
    [storage, userId, refreshShared]
  );

  const act = useCallback(
    async (action: (account: NonNullable<Awaited<ReturnType<typeof sharedAccount>>>) => Promise<string | null | void>): Promise<string | null> => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return OFFLINE_MESSAGE;
      const account = await sharedAccount();
      if (!account) return OFFLINE_MESSAGE;
      try {
        const problem = (await action(account)) ?? null;
        await refreshShared();
        return problem;
      } catch (error) {
        await refreshShared();
        return inviteProblem(error);
      }
    },
    [refreshShared]
  );

  // A personal playlist is moved and then invited. The personal copy only goes in the read that follows (in `act`),
  // once the shared list is seen with the invite: nothing is removed on a refusal or a lost network (INV-COLAB-08)
  const invitePerson = useCallback(
    (playlistId: string, personId: string) =>
      act(async ({ remote }) => {
        const personal = playlistsRef.current.find((p) => p.id === playlistId);
        if (personal) await remote.moveAndInvite(personal, personId, sentState(storage, [personal], playlistId).removed);
        else await remote.invite(playlistId, personId);
      }),
    [act, storage]
  );

  const respondInvite = useCallback(
    (playlistId: string, accept: boolean) =>
      act(async ({ remote }) => ((await remote.respond(playlistId, accept)) === 'expired' ? 'Este convite expirou.' : null)),
    [act]
  );

  const cancelInvite = useCallback(
    (playlistId: string) =>
      act(async ({ remote }) => {
        await remote.cancel(playlistId);
      }),
    [act]
  );

  const shared = useMemo(() => {
    const personal = new Set(playlists.map((p) => p.id));
    // A list of one's own that never got to the invite is what a move cut off by the network left behind
    return sharedLists.filter((l) => !personal.has(l.id) && !(l.ownerId === userId && !wasInvited(l)));
  }, [sharedLists, playlists, userId]);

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
      closeSpotifyImport,
      shared,
      invites,
      sharing,
      me: userId,
      refreshShared,
      invitePerson,
      respondInvite,
      cancelInvite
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
      closeSpotifyImport,
      shared,
      invites,
      sharing,
      userId,
      refreshShared,
      invitePerson,
      respondInvite,
      cancelInvite
    ]
  );

  return <PlaylistsContext.Provider value={value}>{children}</PlaylistsContext.Provider>;
};

export const usePlaylists = () => {
  const context = useContext(PlaylistsContext);
  if (!context) throw new Error('usePlaylists must be used within a PlaylistsProvider');
  return context;
};
