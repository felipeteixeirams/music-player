/**
 * Playlists shared with one more person (COLAB-3): the pure rules. The database (supabase/migrations/0008) is what
 * enforces limits and access; here is what the screens show and what is accepted from other people (INV-COLAB-09).
 */
import { COVER_HOST_SUFFIXES } from '../../api/_coverHosts';
import type { Track } from '../types/music';
import { isStoredTrack } from './likedTracks';
import { isAllowedPhoto, nameProblem, normalizeName, type Profile } from './profile';
import { cleanName, type Playlist } from './playlists';
import type { KeyValueStorage } from './scopedStorage';
import { RemoteError } from './supabaseRest';

export const MAX_COLLABORATIVE = 10;
export const LIMIT_MESSAGE =
  'Você já tem 10 playlists colaborativas. Exclua uma, ou peça para a outra pessoa remover você, para criar outra.';

export type SharedStatus = 'solo' | 'pending' | 'active';

export interface SharedPlaylist {
  id: string;
  ownerId: string;
  guestId: string | null;
  /** solo: only the owner's; pending: an invite is waiting; active: the two of them. */
  status: SharedStatus;
  name: string;
  createdAt: string;
  updatedAt: string;
  /** Checked tracks (INV-COLAB-09), in order. */
  tracks: Track[];
  /** Every track id in the account, including rows the app does not show. */
  trackIds: string[];
  /** The other person's display name; null when there is none. */
  otherName: string | null;
  /** Where each track is and who put it there (COLAB-4). Missing in lists cached by an earlier version. */
  meta?: Record<string, TrackMeta>;
  /** Display names of whoever put tracks in the list, other than the person. */
  names?: Record<string, string>;
}

export interface TrackMeta {
  position: number;
  addedBy: string | null;
  addedAt: string;
}

export interface PendingInvite {
  playlistId: string;
  name: string;
  trackCount: number;
  ownerId: string;
  ownerName: string;
  guestId: string;
  guestName: string;
}

const text = (value: unknown): string | null => (typeof value === 'string' ? value.slice(0, 300) : null);
const matching = (value: unknown, pattern: RegExp): string | null => (typeof value === 'string' && pattern.test(value) ? value : null);

/** The catalog's CDNs, as the media proxy has them (api/_mediaProxy.ts): covers, and iTunes previews. */
const CATALOG_HOSTS = [...COVER_HOST_SUFFIXES, '.itunes.apple.com'];

/** An address another person wrote is only fetched from the catalog; `embedded` data goes nowhere. */
function catalogUrl(value: unknown, embedded: RegExp): string | null {
  if (typeof value !== 'string') return null;
  if (embedded.test(value)) return value;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && CATALOG_HOSTS.some((suffix) => url.hostname.endsWith(suffix)) ? value : null;
  } catch {
    return null;
  }
}

/**
 * A track another person may have written, rebuilt field by field: unknown fields are dropped and only addresses of
 * the catalog's CDNs (or embedded image and audio) are kept. Null when it is not a catalog track.
 */
export function sanitizeSharedTrack(value: unknown): Track | null {
  if (!isStoredTrack(value)) return null;
  const raw = value as Track;
  const title = text(raw.title);
  const artist = text(raw.artist);
  if (title === null || artist === null || !Number.isFinite(raw.duration) || raw.duration < 0) return null;
  const previewUrl = catalogUrl(raw.sources.previewUrl, /^data:audio\//i);
  const youtubeId = matching(raw.sources.youtubeId, /^[\w-]{11}$/);
  return {
    id: raw.id,
    title,
    artist,
    album: text(raw.album) ?? '',
    duration: raw.duration,
    coverUrl: catalogUrl(raw.coverUrl, /^data:image\//i) ?? '',
    style: text(raw.style) ?? '',
    categoryId: text(raw.categoryId) ?? '',
    sources: { localUrl: '', ...(previewUrl ? { previewUrl } : {}), ...(youtubeId ? { youtubeId } : {}) },
    ...(Number.isInteger(raw.releaseYear) ? { releaseYear: raw.releaseYear } : {})
  };
}

export const safeName = (value: unknown): string =>
  typeof value === 'string' && nameProblem(value) === null ? normalizeName(value) : 'Alguém';

/**
 * A playlist name another person wrote: the profile's rule for hidden and direction characters (INV-PROF-01). That
 * rule answers about them before it answers about the length, which is not the profile's here.
 */
export function safePlaylistName(value: unknown): string {
  const name = cleanName(typeof value === 'string' ? value : '');
  const problem = nameProblem(name);
  return problem === null || problem.startsWith('Use no máximo') ? name : 'Playlist';
}

/** A person who can be invited: a name and a photo that pass the profile's own rules; otherwise null. */
export function safePerson(row: unknown): Profile | null {
  const r = (row ?? {}) as Record<string, unknown>;
  if (typeof r.user_id !== 'string' || typeof r.display_name !== 'string' || nameProblem(r.display_name) !== null) return null;
  if (typeof r.code !== 'string' || !/^\d{4}$/.test(r.code) || typeof r.photo !== 'string' || !isAllowedPhoto(r.photo)) return null;
  return { userId: r.user_id, name: normalizeName(r.display_name), code: r.code, photo: r.photo };
}

/** What counts towards the limit of 10 (L1): active ones, as owner or guest, and the invites the person made. */
export const collaborativeCount = (lists: SharedPlaylist[], me: string): number =>
  lists.filter(
    (l) => (l.status === 'active' && (l.ownerId === me || l.guestId === me)) || (l.status === 'pending' && l.ownerId === me)
  ).length;

export function partnerLabel(list: SharedPlaylist): string | undefined {
  if (list.status === 'pending') return 'convite pendente';
  return list.status === 'active' ? `com ${list.otherName ?? 'Alguém'}` : undefined;
}

/**
 * True when the list got as far as an invite. An upload that failed before it is still as it was created: the
 * database only touches `updated_at` when the row changes, which the invite does.
 */
export const wasInvited = (list: Pick<SharedPlaylist, 'status' | 'createdAt' | 'updatedAt'>): boolean => list.status !== 'solo' || list.updatedAt !== list.createdAt;

/**
 * Personal playlists that are a leftover of one already moved (another device of the account put it back), with
 * the tracks the shared list does not have yet (INV-COLAB-08).
 */
export function movedCopies(personal: Playlist[], shared: SharedPlaylist[], me: string): { id: string; missing: Track[] }[] {
  return personal.flatMap((playlist) => {
    const list = shared.find((l) => l.id === playlist.id && l.ownerId === me && wasInvited(l));
    if (!list) return [];
    const there = new Set(list.trackIds);
    return [{ id: playlist.id, missing: playlist.tracks.filter((t) => !there.has(t.id)) }];
  });
}

/** The same playlists seen twice (kept aside and on the device), as one each with every track of both. */
export function mergeCopies(first: Playlist[], second: Playlist[]): Playlist[] {
  const byId = new Map<string, Playlist>();
  for (const playlist of [...first, ...second]) {
    const before = byId.get(playlist.id);
    const known = new Set(before?.tracks.map((t) => t.id));
    byId.set(playlist.id, before ? { ...before, tracks: [...before.tracks, ...playlist.tracks.filter((t) => !known.has(t.id))] } : playlist);
  }
  return [...byId.values()];
}

export const matchesPerson = (person: Profile, query: string): boolean => {
  const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');
  return fold(`${person.name} #${person.code}`).includes(fold(query.trim()));
};

/** The shared list's name: the same trimming the app uses, never empty. */
export const sharedName = (name: string): string => cleanName(name) || 'Playlist';

export const OFFLINE_MESSAGE = 'Sem conexão: nada foi enviado. Tente de novo quando a rede voltar.';

const REASONS: Record<string, string> = {
  CL001: LIMIT_MESSAGE,
  CL002: 'Você já fez 10 convites hoje. Tente de novo amanhã.',
  CL003: 'Esta playlist já tem um convite ou uma pessoa convidada.',
  CL004: 'Este convite ou playlist não existe mais.',
  CL005: 'Não é possível convidar essa pessoa.'
};

export function errorCode(error: unknown): string | null {
  if (!(error instanceof RemoteError) || !error.detail) return null;
  return /"code"\s*:\s*"([A-Z0-9]{5})"/.exec(error.detail)?.[1] ?? null;
}

/** Why an action did not go, in words for the screen. */
export function inviteProblem(error: unknown): string {
  if (error instanceof RemoteError && error.status === 0) return OFFLINE_MESSAGE;
  // The database's ceilings (migration 0008) share one code; its message says which
  if (errorCode(error) === 'P0001') {
    return (error as RemoteError).detail!.includes('faixas')
      ? 'Uma playlist compartilhada aceita até 500 faixas.'
      : 'Você já tem 100 playlists compartilhadas, o máximo.';
  }
  return REASONS[errorCode(error) ?? ''] ?? 'Não foi possível concluir agora. Tente de novo.';
}

/** Track ids this device wrote to a shared list while inviting, by playlist id: they are there, and do not go again. */
const WRITTEN_KEY = 'aurastream_moved_tracks';

/** `createdAt` is of the list they were written to: one made again (another device's attempt) does not have them. */
type Written = Record<string, { createdAt?: string; ids: string[] }>;

function loadWritten(storage: Pick<KeyValueStorage, 'getItem'>): Written {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(WRITTEN_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Written) : {};
  } catch {
    return {};
  }
}

export function saveWritten(storage: Pick<KeyValueStorage, 'getItem' | 'setItem'>, id: string, ids: string[], createdAt?: string): void {
  try {
    const all = loadWritten(storage);
    if (ids.length > 0) all[id] = { createdAt, ids };
    else delete all[id];
    storage.setItem(WRITTEN_KEY, JSON.stringify(all));
  } catch {
    // full or private storage: the read right after the invite still takes care of the copy
  }
}

export function writtenIds(storage: Pick<KeyValueStorage, 'getItem'>, list: Pick<SharedPlaylist, 'id' | 'createdAt'>): string[] {
  const record = loadWritten(storage)[list.id];
  if (!record || (record.createdAt && record.createdAt !== list.createdAt)) return [];
  return Array.isArray(record.ids) ? record.ids : [];
}

// ------------------------------------------------------- editing the two of them (COLAB-4)

/** One change of a shared list's tracks, kept on the device until the account takes it (INV-COLAB-03). */
export type TrackOp = { opId: string; playlistId: string; /** A send was attempted: the account may have it. */ tried?: boolean } & (
  /** The owner's new name for the list (COLAB-5). */
  | { kind: 'rename'; name: string }
  | { kind: 'add'; track: Track; position: number; addedAt: string }
  | { kind: 'move'; trackId: string; position: number }
  /** Not sent before `holdUntil` (ms since the epoch): that long the person can undo it. */
  | { kind: 'remove'; trackId: string; holdUntil: number }
);

/** How long a removed track can be brought back with "Desfazer". */
export const UNDO_MS = 6000;

const OPS_KEY = 'aurastream_shared_ops';

export function loadOps(storage: Pick<KeyValueStorage, 'getItem'>): TrackOp[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(OPS_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return (parsed as TrackOp[]).filter((o) => o && typeof o.opId === 'string' && typeof o.playlistId === 'string' && ['add', 'move', 'remove', 'rename'].includes(o.kind));
  } catch {
    return [];
  }
}

export function saveOps(storage: Pick<KeyValueStorage, 'setItem'>, ops: TrackOp[]): void {
  try {
    storage.setItem(OPS_KEY, JSON.stringify(ops));
  } catch {
    // full or private storage: the change cannot wait for the network
  }
}

const trackOf = (op: TrackOp): string => (op.kind === 'add' ? op.track.id : op.kind === 'rename' ? '' : op.trackId);

/**
 * The queue with one more change. Putting back a track whose removal never left just drops the removal, so it comes
 * back where it was and with who added it; a move or removal replaces a move still waiting for the same track, and a
 * new name the one still waiting.
 */
export function queueOp(ops: TrackOp[], op: TrackOp): TrackOp[] {
  const same = (o: TrackOp) => o.playlistId === op.playlistId && trackOf(o) === trackOf(op) && !o.tried;
  if (op.kind === 'add') {
    const rest = ops.filter((o) => !(o.kind === 'remove' && same(o)));
    return rest.length < ops.length ? rest : [...ops, op];
  }
  const replaced = op.kind === 'rename' ? 'rename' : 'move';
  return [...ops.filter((o) => !(o.kind === replaced && same(o))), op];
}

const positionAt = (list: SharedPlaylist, id: string, index: number): number => list.meta?.[id]?.position ?? index;

/**
 * The lists as they are with the changes still waiting. Order is by position, then by when it was added and by id, the
 * same the database answers with, so both people converge on it (INV-COLAB-02).
 */
export function applyOps(lists: SharedPlaylist[], ops: TrackOp[], me: string): SharedPlaylist[] {
  return lists.map((list) => {
    const mine = ops.filter((o) => o.playlistId === list.id);
    if (mine.length === 0) return list;
    const tracks = new Map(list.tracks.map((t) => [t.id, t]));
    const meta: Record<string, TrackMeta> = {};
    list.tracks.forEach((t, i) => {
      meta[t.id] = list.meta?.[t.id] ?? { position: i, addedBy: null, addedAt: '' };
    });
    const ids = new Set(list.trackIds);
    let name = list.name;
    for (const op of mine) {
      if (op.kind === 'rename') {
        name = op.name;
      } else if (op.kind === 'add') {
        if (ids.has(op.track.id)) continue;
        ids.add(op.track.id);
        tracks.set(op.track.id, op.track);
        meta[op.track.id] = { position: op.position, addedBy: me, addedAt: op.addedAt };
      } else if (op.kind === 'remove') {
        ids.delete(op.trackId);
        tracks.delete(op.trackId);
        delete meta[op.trackId];
      } else if (meta[op.trackId]) {
        meta[op.trackId] = { ...meta[op.trackId], position: op.position };
      }
    }
    const by = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    const sorted = [...tracks.values()].sort(
      (a, b) => meta[a.id].position - meta[b.id].position || by(meta[a.id].addedAt, meta[b.id].addedAt) || by(a.id, b.id)
    );
    return { ...list, name, tracks: sorted, trackIds: [...ids], meta };
  });
}

/** The position of a track put at the end. */
export const nextPosition = (list: SharedPlaylist): number =>
  list.tracks.length === 0 ? 0 : Math.max(...list.tracks.map((t, i) => positionAt(list, t.id, i))) + 1;

/**
 * The positions to write so that the track at `from` ends at `to`: usually one, between its new neighbours. When they
 * leave no room between them (two tracks added at once have the same position), the list is numbered again.
 */
export function planMove(list: SharedPlaylist, from: number, to: number): { trackId: string; position: number }[] {
  const size = list.tracks.length;
  if (from === to || from < 0 || to < 0 || from >= size || to >= size) return [];
  const rows = list.tracks.map((t, i) => ({ trackId: t.id, position: positionAt(list, t.id, i) }));
  const [moved] = rows.splice(from, 1);
  rows.splice(to, 0, moved);
  const before = rows[to - 1]?.position;
  const after = rows[to + 1]?.position;
  const position =
    before === undefined ? (after as number) - 1 : after === undefined ? before + 1 : (before + after) / 2;
  if (list.meta && (before === undefined || position > before) && (after === undefined || position < after)) {
    return [{ trackId: moved.trackId, position }];
  }
  return rows.flatMap((row, index) => (row.position === index && list.meta ? [] : [{ trackId: row.trackId, position: index }]));
}

/** Consecutive tracks of the same person, with the words that say who added them. */
export function adderGroups(list: SharedPlaylist, me: string): { label: string; tracks: Track[] }[] {
  const groups: { by: string | null; tracks: Track[] }[] = [];
  for (const track of list.tracks) {
    const by = list.meta?.[track.id]?.addedBy ?? null;
    const last = groups.at(-1);
    if (last && last.by === by) last.tracks.push(track);
    else groups.push({ by, tracks: [track] });
  }
  return groups.map(({ by, tracks }) => ({
    label: `${tracks.length === 1 ? 'Adicionada' : 'Adicionadas'} por ${by === me ? 'você' : ((by && list.names?.[by]) || 'Alguém')}`,
    tracks
  }));
}

/**
 * Sends the waiting changes in order. Each leaves the queue only when the account has it; one refused for good is
 * dropped and told; without network (or any answer worth trying again) it stops and keeps the rest (INV-COLAB-03).
 * The queue is read again at each step: the person goes on changing the list meanwhile.
 */
export async function flushOps(deps: {
  storage: Pick<KeyValueStorage, 'getItem' | 'setItem'>;
  now: () => number;
  send: (op: TrackOp) => Promise<void>;
  onSent: (op: TrackOp) => void;
  onRefused: (op: TrackOp, error: RemoteError) => void;
}): Promise<void> {
  const { storage } = deps;
  const drop = (opId: string) => saveOps(storage, loadOps(storage).filter((o) => o.opId !== opId));
  for (;;) {
    const ops = loadOps(storage);
    // A held removal does not hold the rest: putting the same track back cancels it (queueOp)
    const op = ops.find((o) => !(o.kind === 'remove' && o.holdUntil > deps.now()));
    if (!op) return;
    saveOps(storage, ops.map((o) => (o.opId === op.opId ? { ...o, tried: true } : o)));
    try {
      await deps.send(op);
    } catch (error) {
      if (!(error instanceof RemoteError) || error.retryable) return;
      drop(op.opId);
      deps.onRefused(op, error);
      continue;
    }
    drop(op.opId);
    deps.onSent(op);
  }
}

/** What to tell when the database did not take a change. */
export function trackRefusal(error: RemoteError, name: string): string {
  return errorCode(error) === 'P0001'
    ? inviteProblem(error)
    : `Uma mudança na playlist "${name}" não foi aceita e foi descartada.`;
}

// ------------------------------------------------------- remove, leave, delete (COLAB-5)

export type LinkAction = 'delete' | 'remove' | 'leave';

export const UNSENT_MESSAGE = 'Há mudanças suas que ainda não foram enviadas. Tente de novo quando a rede voltar.';

/** What to ask before each action, saying what it does to both people (INV-COLAB-10). `other`: the other person. */
export function linkConfirmation(
  action: LinkAction,
  list: Pick<SharedPlaylist, 'name' | 'status'>,
  other: string
): { title: string; message: string; confirmLabel: string } {
  if (action === 'remove') {
    return { title: `Remover ${other}?`, message: `${other} perde o acesso. As faixas ficam com você.`, confirmLabel: 'Remover' };
  }
  if (action === 'leave') {
    return {
      title: 'Sair da playlist?',
      message: `Você perde o acesso a "${list.name}". As faixas que você adicionou ficam com ${other}.`,
      confirmLabel: 'Sair'
    };
  }
  const effect =
    list.status === 'active'
      ? `Isto apaga "${list.name}" para você e para ${other}.`
      : list.status === 'pending'
        ? `Isto apaga "${list.name}" para você, e o convite a ${other} deixa de valer.`
        : `Isto apaga "${list.name}" da sua conta. As músicas continuam no app.`;
  return { title: 'Excluir playlist?', message: `${effect} Não dá para desfazer.`, confirmLabel: 'Excluir' };
}

/** A list the person no longer has (deleted or left): what waited on the device for it goes. */
export function forgetList(storage: Pick<KeyValueStorage, 'getItem' | 'setItem'>, id: string): void {
  saveOps(storage, loadOps(storage).filter((o) => o.playlistId !== id));
  saveWritten(storage, id, []);
}
