/**
 * Playlists shared with one more person (COLAB-3): the pure rules. The database (supabase/migrations/0008) is what
 * enforces limits and access; here is what the screens show and what is accepted from other people (INV-COLAB-09).
 */
import { COVER_HOST_SUFFIXES } from '../../api/_coverHosts';
import type { Track } from '../types/music';
import { isStoredTrack } from './likedTracks';
import { isAllowedPhoto, nameProblem, normalizeName, type Profile } from './profile';
import { cleanName, type Playlist } from './playlists';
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
