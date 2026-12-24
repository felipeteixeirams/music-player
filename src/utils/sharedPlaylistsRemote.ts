/** The shared playlists over Supabase's REST API, with the person's own token (RLS and the functions of 0008). */
import type { Track } from '../types/music';
import type { Playlist } from './playlists';
import type { Profile } from './profile';
import { createRestCaller, RemoteError, type RestConfig } from './supabaseRest';
import {
  errorCode,
  safeName,
  safePerson,
  safePlaylistName,
  sanitizeSharedTrack,
  sharedName,
  wasInvited,
  type PendingInvite,
  type SharedPlaylist,
  type SharedStatus,
  type TrackOp
} from './sharedPlaylists';

const PAGE = 1000;
const CHUNK = 100;
const UUID = /^[0-9a-f-]{36}$/i;

interface ListRow {
  id: string;
  owner_id: string;
  guest_id: string | null;
  status: SharedStatus;
  name: string;
  created_at: string;
  updated_at: string;
}
interface InviteRow {
  playlist_id: string;
  name: string;
  track_count: number;
  owner_id: string;
  owner_name: string;
  guest_id: string;
  guest_name: string;
}

const COLUMNS = 'id,owner_id,guest_id,status,name,created_at,updated_at';

export function createSharedRemote(
  config: RestConfig,
  getUser: () => Promise<{ id: string; token: string } | null>,
  fetchImpl: typeof fetch = fetch
) {
  const call = createRestCaller(config, getUser, fetchImpl);
  const get = async <T>(path: string): Promise<T[]> => (await call(path)).json() as Promise<T[]>;
  const rpc = async (name: string, args: object = {}): Promise<unknown> => {
    const response = await call(`/rpc/${name}`, { method: 'POST', body: JSON.stringify(args) });
    return response.json().catch(() => null);
  };
  const userId = async () => {
    const user = await getUser();
    if (!user) throw new RemoteError('Sem sessão', 401);
    return user.id;
  };

  const addTracks = async (playlistId: string, tracks: Track[], from: number) => {
    for (let i = 0; i < tracks.length; i += CHUNK) {
      const rows = tracks.slice(i, i + CHUNK).map((track, index) => ({ playlist_id: playlistId, track_id: track.id, track, position: from + i + index }));
      await call('/shared_playlist_tracks?on_conflict=playlist_id,track_id', {
        method: 'POST',
        body: JSON.stringify(rows),
        prefer: 'resolution=ignore-duplicates,return=minimal'
      });
    }
  };

  const listRow = async (id: string): Promise<ListRow | undefined> =>
    (await get<ListRow>(`/shared_playlists?select=${COLUMNS}&id=eq.${encodeURIComponent(id)}`))[0];

  /** Creates the list, only the owner's, and answers when it was created (what tells it from one made before). */
  const createList = async (id: string, ownerId: string, name: string): Promise<string | undefined> => {
    const response = await call('/shared_playlists', {
      method: 'POST',
      body: JSON.stringify([{ id, owner_id: ownerId, name }]),
      prefer: 'return=representation'
    });
    const rows = (await response.json().catch(() => null)) as Partial<ListRow>[] | null;
    return rows?.[0]?.created_at;
  };
  const invitedRow = (row: ListRow) =>
    wasInvited({ status: row.status, createdAt: row.created_at, updatedAt: row.updated_at });

  /**
   * A removal or move that changed no row is no error to the database (RLS just hides the rows). It is a refusal when
   * the person can no longer read the list; otherwise the track had already left it, and there is nothing to say.
   */
  const changeTrack = async (playlistId: string, trackId: string, init: RequestInit) => {
    const response = await call(`/shared_playlist_tracks?playlist_id=eq.${encodeURIComponent(playlistId)}&track_id=eq.${encodeURIComponent(trackId)}`, {
      ...init,
      prefer: 'return=representation'
    });
    const rows = (await response.json().catch(() => null)) as unknown;
    if (Array.isArray(rows) && rows.length === 0 && !(await listRow(playlistId))) {
      throw new RemoteError('Sem acesso à playlist', 403);
    }
  };

  /** The tracks of the personal playlist in the account: another device may have added some this one has not read. */
  const accountTracks = async (id: string): Promise<Track[]> => {
    const rows = await get<{ track: unknown }>(`/playlist_tracks?select=track&playlist_id=eq.${encodeURIComponent(id)}&order=position.asc`);
    return rows.map((r) => r.track).filter((t): t is Track => sanitizeSharedTrack(t) !== null);
  };

  /** Only the owner's row changes (RLS): none changed means the list is gone, or no longer theirs. */
  const renameList = async (playlistId: string, name: string) => {
    const response = await call(`/shared_playlists?id=eq.${encodeURIComponent(playlistId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
      prefer: 'return=representation'
    });
    const rows = (await response.json().catch(() => null)) as unknown;
    if (Array.isArray(rows) && rows.length === 0) throw new RemoteError('Sem acesso à playlist', 403);
  };

  return {
    addTracks,

    /** One waiting change of a shared list (COLAB-4, 5). Sending it again does no harm: nothing is duplicated. */
    async sendOp(op: TrackOp): Promise<void> {
      if (op.kind === 'rename') return renameList(op.playlistId, op.name);
      if (op.kind === 'add') return addTracks(op.playlistId, [op.track], op.position);
      if (op.kind === 'remove') return changeTrack(op.playlistId, op.trackId, { method: 'DELETE' });
      return changeTrack(op.playlistId, op.trackId, { method: 'PATCH', body: JSON.stringify({ position: op.position }) });
    },

    /** Takes from the personal playlist in the account the tracks the shared list already has (INV-COLAB-08). */
    async dropCopied(playlistId: string, trackIds: string[]): Promise<void> {
      for (let i = 0; i < trackIds.length; i += CHUNK) {
        const list = trackIds.slice(i, i + CHUNK).map((id) => `"${id.replace(/"/g, '')}"`).join(',');
        await call(`/playlist_tracks?playlist_id=eq.${encodeURIComponent(playlistId)}&track_id=in.${encodeURIComponent(`(${list})`)}`, {
          method: 'DELETE',
          prefer: 'return=minimal'
        });
      }
    },

    /**
     * Removes the moved personal playlist from the account at once: from then on a device that still sends tracks to it
     * is refused, and keeps them for the shared list, instead of having them deleted with it later.
     */
    async dropPersonal(playlistId: string): Promise<void> {
      await call(`/playlists?id=eq.${encodeURIComponent(playlistId)}`, { method: 'DELETE', prefer: 'return=minimal' });
    },

    /**
     * Sends to the shared list everything the personal copy still has, in the account and on the device, before the
     * copy goes (INV-COLAB-08). The device is read again after each send: a track put in meanwhile goes too. When
     * this resolves, what `local` answers is all there. `removed`: taken out on the device, though the account may
     * still have them.
     */
    async adopt(playlistId: string, there: string[], local: () => Track[], removed: ReadonlySet<string> = new Set()): Promise<Track[]> {
      const sent = new Set([...there, ...removed]);
      let account = await accountTracks(playlistId);
      const added: Track[] = [];
      for (;;) {
        const missing: Track[] = [];
        for (const t of [...local(), ...account]) {
          if (sent.has(t.id)) continue;
          sent.add(t.id);
          missing.push(t);
        }
        if (missing.length === 0) return added;
        await addTracks(playlistId, missing, there.length + added.length);
        added.push(...missing);
        // Another device may have sent a track to the account meanwhile
        account = await accountTracks(playlistId);
      }
    },

    /** The invites (which also undoes the expired ones) and then the lists the person can read. */
    async fetchShared(): Promise<{ lists: SharedPlaylist[]; invites: PendingInvite[] }> {
      const me = await userId();
      const inviteRows = (await rpc('pending_invites')) as InviteRow[];
      const invites = (Array.isArray(inviteRows) ? inviteRows : []).map((r) => ({
        playlistId: r.playlist_id,
        name: r.owner_id === me ? sharedName(String(r.name)) : safePlaylistName(r.name),
        trackCount: Number(r.track_count) || 0,
        ownerId: r.owner_id,
        ownerName: safeName(r.owner_name),
        guestId: r.guest_id,
        guestName: safeName(r.guest_name)
      }));

      const rows = (await get<ListRow>(`/shared_playlists?select=${COLUMNS}&order=created_at.asc,id.asc`)).filter((r) => UUID.test(r.id));
      const tracks: { playlist_id: string; track_id: string; track: unknown; position: number; added_by: string | null; added_at: string }[] = [];
      if (rows.length > 0) {
        const ids = rows.map((r) => r.id).join(',');
        for (let offset = 0; ; offset += PAGE) {
          const page = await get<(typeof tracks)[number]>(
            `/shared_playlist_tracks?select=playlist_id,track_id,track,position,added_by,added_at&playlist_id=in.(${ids})&order=position.asc,added_at.asc,track_id.asc&limit=${PAGE}&offset=${offset}`
          );
          tracks.push(...page);
          if (page.length < PAGE) break;
        }
      }

      const otherOf = (r: ListRow) => (r.owner_id === me ? r.guest_id : r.owner_id);
      const adders = tracks.map((t) => t.added_by).filter((id) => id !== me);
      const others = [...new Set([...rows.map(otherOf), ...adders].filter((id): id is string => Boolean(id) && UUID.test(String(id))))];
      const names = new Map<string, string>();
      if (others.length > 0) {
        const profiles = await get<{ user_id: string; display_name: string }>(
          `/profiles?select=user_id,display_name&user_id=in.(${others.join(',')})`
        ).catch(() => []);
        for (const p of profiles) names.set(p.user_id, safeName(p.display_name));
      }

      const lists = rows.map((r): SharedPlaylist => {
        const mine = tracks.filter((t) => t.playlist_id === r.id);
        const other = otherOf(r);
        return {
          id: r.id,
          ownerId: r.owner_id,
          guestId: r.guest_id,
          status: r.status,
          name: r.owner_id === me ? sharedName(String(r.name)) : safePlaylistName(r.name),
          createdAt: r.created_at,
          updatedAt: r.updated_at,
          tracks: mine.map((t) => sanitizeSharedTrack(t.track)).filter((t): t is Track => t !== null),
          trackIds: mine.map((t) => t.track_id),
          otherName: other ? (names.get(other) ?? 'Alguém') : null,
          meta: Object.fromEntries(mine.map((t) => [t.track_id, { position: Number(t.position) || 0, addedBy: t.added_by, addedAt: String(t.added_at ?? '') }])),
          names: Object.fromEntries(mine.flatMap((t) => (t.added_by && names.has(t.added_by) ? [[t.added_by, names.get(t.added_by)!]] : [])))
        };
      });
      return { lists, invites };
    },

    /** Everyone who can be invited: a complete profile, never the person themselves. */
    async listPeople(): Promise<Profile[]> {
      const me = await userId();
      const rows = await get<unknown>(
        `/profiles?select=user_id,display_name,code,photo&user_id=neq.${encodeURIComponent(me)}&photo=not.is.null&order=display_name.asc&limit=${PAGE}`
      );
      return rows.map(safePerson).filter((p): p is Profile => p !== null && p.userId !== me);
    },

    async invite(playlistId: string, to: string): Promise<void> {
      await rpc('invite_to_playlist', { p_playlist: playlistId, p_to: to });
    },

    /**
     * Turns a personal playlist into a shared one with the same id and invites (L10). The personal one is not touched
     * here: the caller removes it only when this resolves, so a refusal or a lost network loses nothing. `removed`:
     * taken out on the device, though the account may still have them. `written` is told the ids now in the shared list
     * (and when that list was created) before the invite is made; they are also what this answers with. It is told none
     * only when it is known that no invite was made.
     */
    async moveAndInvite(
      playlist: Playlist,
      to: string,
      removed: ReadonlySet<string> = new Set(),
      written: (ids: string[], createdAt?: string) => void = () => undefined
    ): Promise<string[]> {
      const me = await userId();
      const id = playlist.id;
      // Always read: a change pending on the device can be about anything else (INV-COLAB-08)
      const known = new Set(playlist.tracks.map((t) => t.id));
      const tracks = [...playlist.tracks, ...(await accountTracks(id)).filter((t) => !known.has(t.id) && !removed.has(t.id))];

      let created = false;
      let createdAt: string | undefined;
      try {
        createdAt = await createList(id, me, sharedName(playlist.name));
        created = true;
      } catch (error) {
        // Left there by an earlier attempt, or moved by another device
        if (!(error instanceof RemoteError && error.status === 409)) throw error;
        const existing = await listRow(id);
        if (!existing || existing.status !== 'solo') {
          throw new RemoteError('A playlist já tem convite', 400, '{"code":"CL003"}');
        }
        if (invitedRow(existing)) createdAt = existing.created_at;
        else {
          // A leftover that never got to the invite is made again, not reused: a device that wrote to it and never
          // learned how its invite ended must not take this list for the one it wrote (INV-COLAB-08)
          await rpc('delete_shared_playlist', { p_playlist: id });
          createdAt = await createList(id, me, sharedName(playlist.name));
          created = true;
        }
      }

      try {
        await addTracks(id, tracks, 0);
        written(tracks.map((t) => t.id), createdAt);
        await rpc('invite_to_playlist', { p_playlist: id, p_to: to });
      } catch (error) {
        // The answer may have been lost after the invite was made: ask before undoing anything. null: no answer now either
        const now = await listRow(id).then((row) => ({ row }), () => null);
        if (now?.row?.status === 'pending' && errorCode(error) === null) return tracks.map((t) => t.id);
        if (now?.row?.status === 'solo' && created) await rpc('delete_shared_playlist', { p_playlist: id }).catch(() => undefined);
        // The record goes only when no invite is certain: the database said no, or the list never got to one. In doubt
        // it stays, or a track removed from the shared list would come back from the personal one (INV-COLAB-08)
        const notMade = now ? !now.row || !invitedRow(now.row) : errorCode(error) !== null;
        if (notMade) written([]);
        throw error;
      }
      return tracks.map((t) => t.id);
    },

    async respond(playlistId: string, accept: boolean): Promise<'accepted' | 'declined' | 'expired'> {
      return (await rpc('respond_to_invite', { p_playlist: playlistId, p_accept: accept })) as 'accepted' | 'declined' | 'expired';
    },

    async cancel(playlistId: string): Promise<'cancelled' | 'expired'> {
      return (await rpc('cancel_invite', { p_playlist: playlistId })) as 'cancelled' | 'expired';
    },

    // The three below are the database's own functions (0008): they touch no personal playlist (INV-COLAB-10)
    async removeGuest(playlistId: string): Promise<void> {
      await rpc('remove_guest', { p_playlist: playlistId });
    },

    async leave(playlistId: string): Promise<void> {
      await rpc('leave_playlist', { p_playlist: playlistId });
    },

    async deleteShared(playlistId: string): Promise<void> {
      await rpc('delete_shared_playlist', { p_playlist: playlistId });
    }
  };
}

export type SharedRemote = ReturnType<typeof createSharedRemote>;
