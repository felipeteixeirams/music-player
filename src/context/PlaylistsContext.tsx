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
  applyOps,
  flushOps,
  forgetList,
  inviteProblem,
  loadOps,
  mergeCopies,
  movedCopies,
  nextPosition,
  OFFLINE_MESSAGE,
  planMove,
  queueOp,
  sanitizeSharedTrack,
  saveOps,
  saveWritten,
  trackRefusal,
  UNDO_MS,
  UNSENT_MESSAGE,
  wasInvited,
  writtenIds,
  type PendingInvite,
  type SharedPlaylist,
  type TrackOp
} from '../utils/sharedPlaylists';
import { loadDropped, loadUnsent, saveDropped, saveUnsent, sentTracks } from '../utils/userDataSync';
import {
  addTrackToPlaylist,
  cleanName,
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
  /** The owner takes the guest out, or deletes the list; the guest leaves it (COLAB-5). Never queued. */
  removeGuest: (playlistId: string) => Promise<string | null>;
  deleteShared: (playlistId: string) => Promise<string | null>;
  leaveShared: (playlistId: string) => Promise<string | null>;
  /** The removal of a shared list's track that can still be undone (the latest one); null when there is none. */
  undoable: { opId: string; playlistId: string } | null;
  undoRemove: (opId: string) => void;
  /** Why a change of a shared list was thrown away; null when there is nothing to tell. */
  trackNotice: string | null;
  dismissTrackNotice: () => void;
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

  // ------------------------------------------------------------- changes of shared tracks (COLAB-4)
  const [ops, setOps] = useState<TrackOp[]>(() => loadOps(storage));
  const [trackNotice, setTrackNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const keepShared = useCallback(
    (lists: SharedPlaylist[]) => {
      sharedRef.current = lists;
      setSharedLists(lists);
      try {
        storage.setItem(SHARED_KEY, JSON.stringify(lists));
      } catch {
        // full or private storage: the lists then last for this session
      }
    },
    [storage]
  );

  /** Sends the waiting changes. Runs on the same chain as the reads: a read never misses one that was just sent. */
  const sendPending = useCallback(
    async (account: NonNullable<Awaited<ReturnType<typeof sharedAccount>>>): Promise<boolean> => {
      let refused = false;
      await flushOps({
        storage,
        now: Date.now,
        send: (op) => account.remote.sendOp(op),
        onSent: (op) => {
          keepShared(applyOps(sharedRef.current, [op], account.user.id));
          setOps(loadOps(storage));
        },
        onRefused: (op, error) => {
          refused = true;
          setTrackNotice(trackRefusal(error, sharedRef.current.find((l) => l.id === op.playlistId)?.name ?? 'compartilhada'));
          setOps(loadOps(storage));
        }
      });
      return refused;
    },
    [storage, keepShared]
  );

  const readShared = useCallback(async (): Promise<boolean> => {
    const account = userId ? await sharedAccount() : null;
    if (!account) {
      setSharing('off');
      return false;
    }
    // Another account signed in meanwhile: what it reads is not this one's to keep
    if (account.user.id !== userId) return false;
    try {
      await sendPending(account);
      // Before the read: only these are sure to have left before what it answers
      const before = loadUnsent(storage).map((p) => p.id);
      const droppedBefore = Object.keys(loadDropped(storage));
      const { lists, invites: pending } = await account.remote.fetchShared();
      const queueRemovals = (list: SharedPlaylist, ids: Iterable<string>) => {
        const there = new Set(list.trackIds);
        let queued = loadOps(storage);
        for (const trackId of ids) {
          if (there.has(trackId)) queued = queueOp(queued, { opId: newId(), playlistId: list.id, kind: 'remove', trackId, holdUntil: 0 });
        }
        saveOps(storage, queued);
      };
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
        // What this device wrote there before the invite stays there or was taken out on purpose
        const skip = new Set([...removed, ...writtenIds(storage, list)]);
        let added: Track[];
        try {
          added = await account.remote.adopt(
            id,
            list.trackIds,
            () => [
              ...loadUnsent(storage).filter((p) => p.id === id).flatMap((p) => p.tracks),
              ...playlistsRef.current.filter((p) => p.id === id).flatMap((p) => p.tracks.filter((t) => !sent.has(t.id)))
            ],
            skip
          );
          // At once: a device that still sends tracks to the personal one is then refused, and keeps them
          await account.remote.dropPersonal(id);
        } catch {
          continue; // the copy stays until what it has is in the shared list
        }
        list.tracks = [...list.tracks, ...added];
        list.trackIds = [...list.trackIds, ...added.map((t) => t.id)];
        queueRemovals(list, removed);
        saveUnsent(storage, loadUnsent(storage).filter((p) => p.id !== id));
        saveWritten(storage, id, []);
        setPlaylists((current) => {
          const there = new Set(list.trackIds);
          const unsent = current.some((p) => p.id === id && p.tracks.some((t) => !there.has(t.id) && !sent.has(t.id)));
          return unsent || !current.some((p) => p.id === id) ? current : deletePlaylist(current, id);
        });
      }
      // The others that left were deleted, not moved
      const moved = new Set(lists.filter((l) => l.ownerId === userId && wasInvited(l)).map((l) => l.id));
      saveUnsent(storage, loadUnsent(storage).filter((p) => moved.has(p.id) || !before.includes(p.id)));
      // Removals the account sync kept aside: they belong to the shared list, or to a playlist that was simply deleted
      const dropped = loadDropped(storage);
      for (const id of droppedBefore) {
        const list = lists.find((l) => l.id === id);
        if (list && moved.has(id)) queueRemovals(list, dropped[id] ?? []);
        delete dropped[id];
      }
      saveDropped(storage, dropped);
      if ((await account.getUser())?.id !== userId) return false;
      keepShared(lists);
      setInvites(pending);
      setSharing('ready');
      setOps(loadOps(storage));
      await sendPending(account);
      return true;
    } catch (error) {
      setSharing(error instanceof RemoteError && error.status === 404 ? 'unavailable' : 'error');
      return false;
    }
  }, [userId, storage, sendPending, keepShared]);

  // One read at a time: two would adopt the same copy twice
  const refreshShared = useCallback((): Promise<boolean> => {
    const next = reading.current.then(readShared, readShared);
    reading.current = next;
    return next;
  }, [readShared]);

  /** Sends the queue after the reads already under way; a refusal reads the lists again. */
  const flush = useCallback((): Promise<void> => {
    const run = async () => {
      const account = userId ? await sharedAccount() : null;
      if (account && account.user.id === userId && (await sendPending(account))) void refreshShared();
    };
    const next = reading.current.then(run, run);
    reading.current = next.catch(() => undefined);
    return next;
  }, [userId, sendPending, refreshShared]);

  // ------------------------------------------------------------- remove, leave, delete (COLAB-5)
  /** After the reads and sends under way, so none of them puts back what this takes out. */
  const onChain = useCallback(<T,>(job: () => Promise<T>): Promise<T> => {
    const next = reading.current.then(job, job);
    reading.current = next.catch(() => undefined);
    return next;
  }, []);

  /** Takes a deleted or left list from the device at once, with what waited for it (the next read may fail). */
  const forget = useCallback(
    (id: string) => {
      forgetList(storage, id);
      saveUnsent(storage, loadUnsent(storage).filter((p) => p.id !== id));
      const { [id]: _gone, ...dropped } = loadDropped(storage);
      saveDropped(storage, dropped);
      setOps(loadOps(storage));
      keepShared(sharedRef.current.filter((l) => l.id !== id));
    },
    [storage, keepShared]
  );

  // A held removal leaves when its time to be undone is over
  useEffect(() => {
    const waiting = ops.flatMap((o) => (o.kind === 'remove' && o.holdUntil > Date.now() ? [o.holdUntil] : []));
    if (waiting.length === 0) return;
    const timer = setTimeout(() => {
      setNow(Date.now());
      void flush();
    }, Math.min(...waiting) - Date.now() + 20);
    return () => clearTimeout(timer);
  }, [ops, now, flush]);

  // Leaving the app ends the time to undo: the other person sees the change without waiting for this one to return
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState !== 'hidden' || !loadOps(storage).some((o) => o.kind === 'remove' && o.holdUntil > 0)) return;
      saveOps(storage, loadOps(storage).map((o) => (o.kind === 'remove' ? { ...o, holdUntil: 0 } : o)));
      setOps(loadOps(storage));
      void flush();
    };
    document.addEventListener('visibilitychange', onHidden);
    return () => document.removeEventListener('visibilitychange', onHidden);
  }, [storage, flush]);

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
        if (!personal) return remote.invite(playlistId, personId);
        const written = await remote.moveAndInvite(personal, personId, sentState(storage, [personal], playlistId).removed, (ids, createdAt) =>
          saveWritten(storage, playlistId, ids, createdAt)
        );
        // The account's copy of what is now in the shared list goes at once (INV-COLAB-08); the read that follows
        // removes the playlist itself
        await remote.dropCopied(playlistId, written).catch(() => undefined);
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

  const removeGuest = useCallback(
    (playlistId: string) => act(({ remote }) => onChain(() => remote.removeGuest(playlistId))),
    [act, onChain]
  );

  const deleteShared = useCallback(
    (playlistId: string) =>
      act(({ remote }) =>
        onChain(async () => {
          await remote.deleteShared(playlistId);
          forget(playlistId);
        })
      ),
    [act, onChain, forget]
  );

  // What the person changed and did not send yet goes first: the tracks they added stay with the owner
  const leaveShared = useCallback(
    (playlistId: string) =>
      act((account) =>
        onChain(async () => {
          saveOps(storage, loadOps(storage).map((o) => (o.kind === 'remove' && o.playlistId === playlistId ? { ...o, holdUntil: 0 } : o)));
          await sendPending(account);
          if (loadOps(storage).some((o) => o.playlistId === playlistId)) return UNSENT_MESSAGE;
          await account.remote.leave(playlistId);
          forget(playlistId);
        })
      ),
    [act, onChain, storage, sendPending, forget]
  );

  const shared = useMemo(() => {
    const personal = new Set(playlists.map((p) => p.id));
    // A list of one's own that never got to the invite is what a move cut off by the network left behind
    const visible = sharedLists.filter((l) => !personal.has(l.id) && !(l.ownerId === userId && !wasInvited(l)));
    return applyOps(visible, ops, userId ?? '');
  }, [sharedLists, playlists, userId, ops]);
  const viewRef = useRef(shared);
  viewRef.current = shared;

  /** The shared list with this id, as on screen; undefined when the id is of a personal playlist. */
  const sharedById = useCallback((id: string) => (playlistsRef.current.some((p) => p.id === id) ? undefined : viewRef.current.find((l) => l.id === id)), []);

  const change = useCallback(
    (changes: TrackOp[]) => {
      if (changes.length === 0) return;
      const next = changes.reduce(queueOp, loadOps(storage));
      saveOps(storage, next);
      viewRef.current = applyOps(viewRef.current, changes, userId ?? '');
      setOps(next);
      setNow(Date.now());
      void flush();
    },
    [storage, userId, flush]
  );

  const addShared = useCallback(
    (list: SharedPlaylist, track: Track) => {
      // Only what the other person's app will show goes in (INV-COLAB-09)
      if (list.tracks.some((t) => t.id === track.id) || !sanitizeSharedTrack(track)) return;
      change([{ opId: newId(), playlistId: list.id, kind: 'add', track, position: nextPosition(list), addedAt: new Date().toISOString() }]);
    },
    [change]
  );
  const removeShared = useCallback(
    (list: SharedPlaylist, trackId: string) =>
      change([{ opId: newId(), playlistId: list.id, kind: 'remove', trackId, holdUntil: Date.now() + UNDO_MS }]),
    [change]
  );

  const undoable = useMemo(() => {
    const held = ops.filter((o) => o.kind === 'remove' && !o.tried && o.holdUntil > Math.max(now, Date.now()));
    const last = held.at(-1);
    return last ? { opId: last.opId, playlistId: last.playlistId } : null;
  }, [ops, now]);
  const undoRemove = useCallback(
    (opId: string) => {
      const next = loadOps(storage).filter((o) => o.opId !== opId || o.tried);
      saveOps(storage, next);
      setOps(next);
    },
    [storage]
  );
  const dismissTrackNotice = useCallback(() => setTrackNotice(null), []);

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

  const rename = useCallback(
    (id: string, name: string) => {
      const list = sharedById(id);
      if (!list) setPlaylists((c) => renamePlaylist(c, id, name));
      // Only the owner renames (L6)
      else if (list.ownerId === userId && cleanName(name) && cleanName(name) !== list.name) {
        change([{ opId: newId(), playlistId: id, kind: 'rename', name: cleanName(name) }]);
      }
    },
    [sharedById, userId, change]
  );
  const remove = useCallback((id: string) => setPlaylists((c) => deletePlaylist(c, id)), []);
  const addTrack = useCallback(
    (id: string, track: Track) => {
      const list = sharedById(id);
      if (list) addShared(list, track);
      else setPlaylists((c) => addTrackToPlaylist(c, id, track));
    },
    [sharedById, addShared]
  );
  const removeTrack = useCallback(
    (id: string, trackId: string) => {
      const list = sharedById(id);
      if (list) removeShared(list, trackId);
      else setPlaylists((c) => removeTrackFromPlaylist(c, id, trackId));
    },
    [sharedById, removeShared]
  );
  const moveTrack = useCallback(
    (id: string, fromIndex: number, toIndex: number) => {
      const list = sharedById(id);
      if (list) change(planMove(list, fromIndex, toIndex).map((m) => ({ opId: newId(), playlistId: id, kind: 'move', ...m })));
      else setPlaylists((c) => movePlaylistTrack(c, id, fromIndex, toIndex));
    },
    [sharedById, change]
  );
  const sortTracks = useCallback((id: string, sortBy: 'title' | 'artist') => setPlaylists((c) => sortPlaylistTracks(c, id, sortBy)), []);
  const toggleTrack = useCallback(
    (id: string, track: Track) => {
      const list = sharedById(id);
      if (list) {
        if (list.tracks.some((t) => t.id === track.id)) removeShared(list, track.id);
        else addShared(list, track);
        return;
      }
      setPlaylists((c) =>
        playlistHasTrack(c.find((p) => p.id === id), track.id) ? removeTrackFromPlaylist(c, id, track.id) : addTrackToPlaylist(c, id, track)
      );
    },
    [sharedById, addShared, removeShared]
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
      cancelInvite,
      removeGuest,
      deleteShared,
      leaveShared,
      undoable,
      undoRemove,
      trackNotice,
      dismissTrackNotice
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
      cancelInvite,
      removeGuest,
      deleteShared,
      leaveShared,
      undoable,
      undoRemove,
      trackNotice,
      dismissTrackNotice
    ]
  );

  return <PlaylistsContext.Provider value={value}>{children}</PlaylistsContext.Provider>;
};

export const usePlaylists = () => {
  const context = useContext(PlaylistsContext);
  if (!context) throw new Error('usePlaylists must be used within a PlaylistsProvider');
  return context;
};
