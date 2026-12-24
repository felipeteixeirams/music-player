import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

/** A stand-in for the Supabase Auth and REST APIs, so the end-to-end tests never depend on a real project. */
export const MOCK_PORT = 3115;
export const MOCK_URL = `http://localhost:${MOCK_PORT}`;
export const TEST_ANON_KEY = 'e2e-anon-key';
/** Any address under this domain counts as invited; every other one is refused like a closed sign-up would. */
export const INVITED_DOMAIN = '@convidado.test';
export const VALID_CODE = '123456';
/** Like the real server: a code lives 90 s and the same address can ask for another only after 60 s. */
const CODE_TTL_MS = 90_000;
const COOLDOWN_MS = 60_000;
/** Addresses with these prefixes get special treatment, to test what would take too long in real time. */
export const NO_COOLDOWN_PREFIX = 'rapido';
export const EXPIRED_CODE_PREFIX = 'expirado';
/** The project's e-mails per hour are used up: every request is refused, whoever asks. */
export const HOURLY_LIMIT_PREFIX = 'limite';
/** The mail server of the project refuses to send (wrong SMTP settings): Supabase answers 500. */
export const SMTP_FAILURE_PREFIX = 'smtp';
const issued = new Map<string, number>();

const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const DEFAULT_USER_ID = '00000000-0000-0000-0000-0000000000e2';

/** A token the mock accepts: the user is read from it, and nothing else is checked but the "e2e" signature. */
export const tokenFor = (id: string, email: string) =>
  `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: id, email, role: 'authenticated', exp: 4102444800 })}.e2e`;

function readToken(header: string | undefined): { id: string; email: string } | null {
  const token = header?.replace(/^Bearer /, '');
  const [, payload, signature] = token?.split('.') ?? [];
  if (!payload || signature !== 'e2e') return null;
  try {
    const { sub, email } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return typeof sub === 'string' ? { id: sub, email: String(email ?? '') } : null;
  } catch {
    return null;
  }
}

export const ACCESS_TOKEN = tokenFor(DEFAULT_USER_ID, `ana${INVITED_DOMAIN}`);

export const userFor = (email: string, id = DEFAULT_USER_ID) => ({
  id,
  aud: 'authenticated',
  role: 'authenticated',
  email,
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-01-01T00:00:00Z'
});

export const sessionFor = (email: string, id = DEFAULT_USER_ID) => ({
  access_token: tokenFor(id, email),
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: 4102444800,
  refresh_token: 'e2e-refresh',
  user: userFor(email, id)
});

/** A person of its own: a test that signs in as one never shares favorites or playlists with another test. */
export function testUser(name = 'ana') {
  const id = randomUUID();
  const email = `${name}-${id.slice(0, 8)}${INVITED_DOMAIN}`;
  return { id, email, session: sessionFor(email, id) };
}

/** The session of someone already signed in, as the app keeps it in localStorage. */
export const STORED_SESSION = sessionFor(`ana${INVITED_DOMAIN}`);
export const STORAGE_KEY = 'aurastream-auth';

type Row = Record<string, unknown>;
interface UserStore {
  favorites: Map<string, Row>;
  playlists: Map<string, Row>;
  playlist_tracks: Map<string, Row>;
  video_choices: Map<string, Row>;
  play_history: Map<string, Row>;
  podcast_follows: Map<string, Row>;
  podcast_progress: Map<string, Row>;
  app_days: Map<string, Row>;
  app_feedback: Map<string, Row>;
}
const KEYS: Record<keyof UserStore, string[]> = {
  favorites: ['track_id'],
  playlists: ['id'],
  playlist_tracks: ['playlist_id', 'track_id'],
  video_choices: ['track_id'],
  play_history: ['id'],
  podcast_follows: ['show_id'],
  podcast_progress: ['episode_id'],
  app_days: ['day'],
  app_feedback: ['id']
};
let nextHistoryId = 1;
let nextFeedbackId = 1;
const stores = new Map<string, UserStore>();
/** Profiles are read by every signed-in person, so they are one table for all, not one per account. */
const profiles = new Map<string, Row>();
const PUBLIC_PROFILE = ['user_id', 'display_name', 'code', 'photo'];

function handleProfiles(method: string, params: URLSearchParams, userId: string, body: unknown): { status: number; body?: unknown } {
  const shown = (row: Row) => Object.fromEntries(PUBLIC_PROFILE.map((column) => [column, row[column]]));
  if (method === 'GET') return { status: 200, body: [...profiles.values()].filter((row) => matches(row, params)).map(shown) };
  if (method === 'PATCH') {
    // Like the row-level security: only one's own row can change
    const row = profiles.get(userId);
    if (!row || !matches(row, params)) return { status: 200, body: [] };
    Object.assign(row, body as Row);
    return { status: 200, body: [shown(row)] };
  }
  if (method === 'POST') {
    const [input] = body as Row[];
    if (input.user_id !== userId) return { status: 403, body: { code: '42501' } };
    if (profiles.has(userId)) return { status: 409, body: { code: '23505' } };
    const row = { ...input, code: String(Math.floor(Math.random() * 10000)).padStart(4, '0') };
    profiles.set(userId, row);
    return { status: 201, body: [shown(row)] };
  }
  return { status: 405 };
}
// ------------------------------------------------------------------ collaboration (migration 0008)
// Stands in for the tables, their row-level security and the functions; the real rules are tested in tests/db.
const shared = new Map<string, Row>();
const sharedTracks = new Map<string, Row>();
const notices: Row[] = [];
const invitesToday = new Map<string, number>();
const DAY_MS = 86_400_000;
let clock = Date.now();
const stamp = () => new Date((clock += 1)).toISOString();

const actorName = (id: string) => String(profiles.get(id)?.display_name ?? 'Alguém');
const tracksOfList = (id: string) =>
  [...sharedTracks.values()].filter((row) => row.playlist_id === id).sort((a, b) => Number(a.position) - Number(b.position));
const member = (list: Row | undefined, userId: string) =>
  Boolean(list && (list.owner_id === userId || (list.guest_id === userId && list.status === 'active')));
const PAYLOADS: Record<string, [string, (who: string, name: string, count: number) => string]> = {
  colab_invite: ['Convite para colaborar', (who, name, count) => `${who} convidou você para "${name}" (${count} faixas).`],
  colab_accepted: ['Convite aceito', (who, name) => `${who} aceitou o convite para "${name}".`],
  colab_declined: ['Convite recusado', (who, name) => `${who} recusou o convite para "${name}".`],
  colab_cancelled: ['Convite cancelado', (who, name) => `${who} cancelou o convite para "${name}".`],
  colab_expired: ['Convite expirado', (who, name) => `O convite de "${name}" para ${who} expirou sem resposta.`],
  colab_removed: ['Acesso removido', (who, name) => `${who} removeu você da playlist "${name}".`],
  colab_left: ['Saída da playlist', (who, name) => `${who} saiu da playlist "${name}". As faixas continuam com você.`],
  colab_deleted: ['Playlist excluída', (who, name) => `${who} excluiu a playlist "${name}".`]
};
function notify(to: string, actor: string, kind: string, list: Row) {
  const [title, body] = PAYLOADS[kind];
  notices.push({
    id: randomUUID(),
    user_id: to,
    kind,
    payload: { title, body: body(actorName(actor), String(list.name), tracksOfList(String(list.id)).length), playlistId: list.id, actorId: actor },
    created_at: stamp(),
    read_at: null
  });
}
const toSolo = (list: Row) => Object.assign(list, { guest_id: null, status: 'solo', invited_at: null, updated_at: stamp() });
function expire(userId: string) {
  for (const list of shared.values()) {
    if (list.status !== 'pending' || (list.owner_id !== userId && list.guest_id !== userId)) continue;
    if (Date.now() - Date.parse(String(list.invited_at)) <= 30 * DAY_MS) continue;
    const guest = String(list.guest_id);
    toSolo(list);
    notify(String(list.owner_id), guest, 'colab_expired', list);
  }
}
const colabCount = (userId: string) =>
  [...shared.values()].filter(
    (l) => (l.status === 'active' && (l.owner_id === userId || l.guest_id === userId)) || (l.status === 'pending' && l.owner_id === userId)
  ).length;

function handleRpc(name: string, userId: string, body: Record<string, unknown>): { status: number; body?: unknown } {
  const refuse = (code: string) => ({ status: 400, body: { code, message: code } });
  const list = shared.get(String(body.p_playlist));
  if (name === 'pending_invites') {
    expire(userId);
    const rows = [...shared.values()]
      .filter((l) => l.status === 'pending' && (l.owner_id === userId || l.guest_id === userId))
      .map((l) => ({
        playlist_id: l.id,
        name: l.name,
        track_count: tracksOfList(String(l.id)).length,
        owner_id: l.owner_id,
        owner_name: actorName(String(l.owner_id)),
        guest_id: l.guest_id,
        guest_name: actorName(String(l.guest_id)),
        invited_at: l.invited_at
      }));
    return { status: 200, body: rows };
  }
  if (name === 'invite_to_playlist') {
    expire(userId);
    if (!list || list.owner_id !== userId) return refuse('CL004');
    if (!body.p_to || body.p_to === userId) return refuse('CL005');
    if (list.status !== 'solo') return refuse('CL003');
    if (colabCount(userId) >= 10) return refuse('CL001');
    const today = (invitesToday.get(userId) ?? 0) + 1;
    if (today > 10) return refuse('CL002');
    invitesToday.set(userId, today);
    Object.assign(list, { guest_id: body.p_to, status: 'pending', invited_at: new Date().toISOString(), updated_at: stamp() });
    notify(String(body.p_to), userId, 'colab_invite', list);
    return { status: 204 };
  }
  if (name === 'respond_to_invite') {
    expire(userId);
    if (!list || list.guest_id !== userId || list.status !== 'pending') return refuse('CL004');
    if (body.p_accept) {
      if (colabCount(userId) >= 10) return refuse('CL001');
      Object.assign(list, { status: 'active', updated_at: stamp() });
      notify(String(list.owner_id), userId, 'colab_accepted', list);
      return { status: 200, body: 'accepted' };
    }
    toSolo(list);
    notify(String(list.owner_id), userId, 'colab_declined', list);
    return { status: 200, body: 'declined' };
  }
  if (name === 'cancel_invite') {
    expire(userId);
    if (!list || list.owner_id !== userId || list.status !== 'pending') return refuse('CL004');
    const guest = String(list.guest_id);
    toSolo(list);
    notify(guest, userId, 'colab_cancelled', list);
    return { status: 200, body: 'cancelled' };
  }
  if (name === 'remove_guest') {
    if (!list || list.owner_id !== userId || list.status !== 'active') return refuse('CL004');
    const guest = String(list.guest_id);
    toSolo(list);
    notify(guest, userId, 'colab_removed', list);
    return { status: 204 };
  }
  if (name === 'leave_playlist') {
    if (!list || list.guest_id !== userId || list.status !== 'active') return refuse('CL004');
    toSolo(list);
    notify(String(list.owner_id), userId, 'colab_left', list);
    return { status: 204 };
  }
  if (name === 'delete_shared_playlist') {
    if (!list || list.owner_id !== userId) return refuse('CL004');
    if (list.guest_id) notify(String(list.guest_id), userId, 'colab_deleted', list);
    shared.delete(String(list.id));
    for (const [key, row] of sharedTracks) if (row.playlist_id === list.id) sharedTracks.delete(key);
    return { status: 204 };
  }
  return { status: 404, body: { code: 'PGRST202' } };
}

function handleShared(method: string, table: string, params: URLSearchParams, userId: string, body: unknown): { status: number; body?: unknown } {
  if (table === 'user_notifications') {
    const mine = notices.filter((n) => n.user_id === userId);
    if (method === 'GET') return { status: 200, body: [...mine].reverse() };
    for (const row of mine) if (matches(row, new URLSearchParams([['id', params.get('id') ?? '']]))) Object.assign(row, body as Row);
    return { status: 204 };
  }
  if (table === 'shared_playlists') {
    if (method === 'GET') return { status: 200, body: [...shared.values()].filter((l) => member(l, userId) && matches(l, params)) };
    if (method === 'PATCH') {
      const changed: Row[] = [];
      for (const l of shared.values()) if (l.owner_id === userId && matches(l, params)) changed.push(Object.assign(l, body as Row, { updated_at: stamp() }));
      return { status: 200, body: changed };
    }
    const created: Row[] = [];
    for (const row of body as Row[]) {
      if (row.owner_id !== userId) return { status: 403, body: { code: '42501' } };
      if (shared.has(String(row.id))) return { status: 409, body: { code: '23505' } };
      const at = stamp();
      const list = { guest_id: null, status: 'solo', invited_at: null, created_at: at, updated_at: at, ...row };
      shared.set(String(row.id), list);
      created.push(list);
    }
    // As with "return=representation": the rows as created
    return { status: 201, body: created };
  }
  if (method === 'GET') {
    const rows = [...sharedTracks.values()]
      .filter((t) => member(shared.get(String(t.playlist_id)), userId) && matches(t, params))
      .sort((a, b) => Number(a.position) - Number(b.position) || String(a.added_at).localeCompare(String(b.added_at)));
    const offset = Number(params.get('offset') ?? 0);
    return { status: 200, body: rows.slice(offset, offset + Number(params.get('limit') ?? rows.length)) };
  }
  // Like the row-level security: a change of rows that are not the caller's changes nothing, and is no error
  if (method === 'DELETE' || method === 'PATCH') {
    const changed: Row[] = [];
    for (const [key, t] of sharedTracks) {
      if (!member(shared.get(String(t.playlist_id)), userId) || !matches(t, params)) continue;
      if (method === 'DELETE') sharedTracks.delete(key);
      else Object.assign(t, body as Row);
      changed.push(t);
    }
    return { status: 200, body: changed };
  }
  for (const row of body as Row[]) {
    if (!member(shared.get(String(row.playlist_id)), userId)) return { status: 403, body: { code: '42501' } };
    const key = `${row.playlist_id}|${row.track_id}`;
    if (!sharedTracks.has(key)) sharedTracks.set(key, { added_by: userId, added_at: stamp(), ...row });
  }
  return { status: 201 };
}

/** What a test sets up directly, as if it had happened before: people, a personal playlist, shared lists, an old invite. */
function seed(data: {
  profiles?: Row[];
  personal?: { userId: string; id: string; name: string; tracks: Row[] };
  shared?: Row[];
  expire?: string;
}) {
  for (const profile of data.profiles ?? []) profiles.set(String(profile.user_id), profile);
  if (data.personal) {
    const { userId, id, name, tracks } = data.personal;
    const store = storeOf(userId);
    store.playlists.set(id, { id, user_id: userId, name, created_at: stamp() });
    tracks.forEach((track, position) =>
      store.playlist_tracks.set(`${id}|${track.id}`, { playlist_id: id, track_id: track.id, track, position })
    );
  }
  for (const row of data.shared ?? []) {
    const at = stamp();
    shared.set(String(row.id), { invited_at: null, created_at: at, updated_at: at, ...row });
  }
  const old = data.expire ? shared.get(data.expire) : undefined;
  if (old) old.invited_at = new Date(Date.now() - 31 * DAY_MS).toISOString();
}

const storeOf = (userId: string): UserStore => {
  let store = stores.get(userId);
  if (!store) {
    store = { favorites: new Map(), playlists: new Map(), playlist_tracks: new Map(), video_choices: new Map(), play_history: new Map(), podcast_follows: new Map(), podcast_progress: new Map(), app_days: new Map(), app_feedback: new Map() };
    stores.set(userId, store);
  }
  return store;
};

const SORTS: Record<keyof UserStore, string[]> = {
  favorites: ['created_at', 'track_id'],
  playlists: ['created_at', 'id'],
  playlist_tracks: ['playlist_id', 'position', 'track_id'],
  video_choices: ['track_id'],
  play_history: ['played_at', 'id'],
  podcast_follows: ['created_at', 'show_id'],
  podcast_progress: ['updated_at', 'episode_id'],
  app_days: ['day'],
  app_feedback: ['created_at', 'id']
};

function sortRows(table: keyof UserStore, rows: Row[]): Row[] {
  const sign = table === 'play_history' ? -1 : 1; // the history is read newest first
  return [...rows].sort((a, b) => {
    for (const column of SORTS[table]) {
      if (a[column]! < b[column]!) return -sign;
      if (a[column]! > b[column]!) return sign;
    }
    return 0;
  });
}

/** `col=eq.x` and `col=in.("a","b")` filters, the only ones the app sends. */
function matches(row: Row, params: URLSearchParams): boolean {
  for (const [column, filter] of params) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(column)) continue;
    if (filter.startsWith('eq.')) {
      if (String(row[column]) !== filter.slice(3)) return false;
    } else if (filter.startsWith('neq.')) {
      if (String(row[column]) === filter.slice(4)) return false;
    } else if (filter === 'not.is.null') {
      if (row[column] === null || row[column] === undefined) return false;
    } else if (filter.startsWith('in.(')) {
      const values = [...filter.slice(4, -1).matchAll(/"([^"]*)"|([^,]+)/g)].map((m) => m[1] ?? m[2]);
      if (!values.includes(String(row[column]))) return false;
    }
  }
  return true;
}

function handleRest(
  method: string,
  table: keyof UserStore,
  params: URLSearchParams,
  userId: string,
  body: unknown
): { status: number; body?: unknown } {
  const store = storeOf(userId);
  const rows = store[table];
  const keyOf = (row: Row) => KEYS[table].map((column) => String(row[column])).join('|');

  if (method === 'GET') {
    const all = sortRows(table, [...rows.values()]).filter((row) => matches(row, params));
    const offset = Number(params.get('offset') ?? 0);
    const limit = Number(params.get('limit') ?? all.length);
    return { status: 200, body: all.slice(offset, offset + limit) };
  }
  if (method === 'POST' && table === 'app_feedback') {
    // The feedback table takes one row per send; the database gives it the id
    for (const row of body as Row[]) {
      const id = nextFeedbackId++;
      rows.set(String(id), { id, created_at: new Date().toISOString(), ...row });
    }
    return { status: 201 };
  }
  if (method === 'POST' && table === 'play_history') {
    for (const row of body as Row[]) {
      const id = nextHistoryId++;
      rows.set(String(id), { id, ...row });
    }
    return { status: 201 };
  }
  if (method === 'POST') {
    for (const row of body as Row[]) {
      if (table === 'playlist_tracks' && !store.playlists.has(String(row.playlist_id))) return { status: 403, body: { code: '42501' } };
      const key = keyOf(row);
      rows.set(key, { created_at: new Date().toISOString(), ...(rows.get(key) ?? {}), ...row });
    }
    return { status: 201 };
  }
  if (method === 'DELETE') {
    for (const [key, row] of [...rows]) {
      if (matches(row, params)) {
        rows.delete(key);
        if (table === 'playlists') {
          for (const [trackKey, track] of [...store.playlist_tracks]) if (track.playlist_id === row.id) store.playlist_tracks.delete(trackKey);
        }
      }
    }
    return { status: 204 };
  }
  return { status: 405 };
}

export function startMockSupabase(port = MOCK_PORT) {
  return createServer((req, res) => {
    const url = new URL(req.url ?? '/', MOCK_URL);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    const send = (status: number, body: unknown = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(status === 204 ? undefined : JSON.stringify(body));
    };
    if (req.method === 'OPTIONS') return send(204);
    if (url.pathname === '/health') return send(200, { ok: true });

    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : {};
      const caller = readToken(req.headers.authorization);

      // What the account holds, for the tests to check: GET /__state/<user id>
      if (url.pathname.startsWith('/__state/')) {
        const id = url.pathname.slice('/__state/'.length);
        const state = Object.fromEntries(Object.entries(storeOf(id)).map(([table, rows]) => [table, sortRows(table as keyof UserStore, [...rows.values()])]));
        const profile = profiles.get(id);
        const owned = [...shared.values()]
          .filter((l) => l.owner_id === id)
          .map((l) => ({ id: l.id, status: l.status, guest_id: l.guest_id, tracks: tracksOfList(String(l.id)).map((t) => t.track_id) }));
        return send(200, { ...state, profiles: profile ? [profile] : [], shared: owned });
      }
      if (url.pathname === '/__colab') {
        seed(body);
        return send(200);
      }
      if (url.pathname.startsWith('/rest/v1/')) {
        const table = url.pathname.slice('/rest/v1/'.length) as keyof UserStore;
        if (!caller) return send(401, { msg: 'invalid JWT' });
        if (url.pathname.startsWith('/rest/v1/rpc/')) {
          const result = handleRpc(url.pathname.slice('/rest/v1/rpc/'.length), caller.id, body);
          return send(result.status, result.body);
        }
        if (/^\/rest\/v1\/(shared_playlists|shared_playlist_tracks|user_notifications)$/.test(url.pathname)) {
          const result = handleShared(req.method ?? 'GET', url.pathname.slice('/rest/v1/'.length), url.searchParams, caller.id, body);
          return send(result.status, result.body);
        }
        if (url.pathname === '/rest/v1/profiles') {
          const result = handleProfiles(req.method ?? 'GET', url.searchParams, caller.id, body);
          return send(result.status, result.body);
        }
        if (!(table in KEYS)) return send(404, { msg: 'unknown table' });
        const result = handleRest(req.method ?? 'GET', table, url.searchParams, caller.id, body);
        return send(result.status, result.body);
      }
      if (url.pathname === '/auth/v1/otp') {
        const email = String(body.email).toLowerCase();
        if (!email.endsWith(INVITED_DOMAIN)) {
          return send(422, { code: 'otp_disabled', error_code: 'otp_disabled', msg: 'Signups not allowed for otp' });
        }
        if (email.startsWith(SMTP_FAILURE_PREFIX)) {
          return send(500, { code: 'unexpected_failure', error_code: 'unexpected_failure', msg: 'Error sending magic link email' });
        }
        if (email.startsWith(HOURLY_LIMIT_PREFIX)) {
          return send(429, { code: 'over_email_send_rate_limit', error_code: 'over_email_send_rate_limit', msg: 'email rate limit exceeded' });
        }
        const last = issued.get(email);
        const cooldown = email.startsWith(NO_COOLDOWN_PREFIX) ? 0 : COOLDOWN_MS;
        if (last !== undefined && Date.now() - last < cooldown) {
          const wait = Math.ceil((cooldown - (Date.now() - last)) / 1000);
          return send(429, {
            code: 'over_email_send_rate_limit',
            error_code: 'over_email_send_rate_limit',
            msg: `For security purposes, you can only request this after ${wait} seconds.`
          });
        }
        // An address that starts with "expirado" gets a code that is already expired
        issued.set(email, email.startsWith(EXPIRED_CODE_PREFIX) ? Date.now() - CODE_TTL_MS - 1 : Date.now());
        return send(200);
      }
      if (url.pathname === '/auth/v1/verify') {
        const issuedAt = issued.get(String(body.email).toLowerCase());
        const alive = issuedAt !== undefined && Date.now() - issuedAt <= CODE_TTL_MS;
        return alive && body.token === VALID_CODE
          ? send(200, sessionFor(String(body.email)))
          : send(403, { code: 'otp_expired', error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
      }
      if (url.pathname === '/auth/v1/user') {
        return caller ? send(200, userFor(caller.email, caller.id)) : send(401, { code: 401, msg: 'invalid JWT' });
      }
      if (url.pathname === '/auth/v1/token') return send(200, caller ? sessionFor(caller.email, caller.id) : STORED_SESSION);
      if (url.pathname === '/auth/v1/logout') return send(204);
      return send(404, { msg: 'not found' });
    });
  }).listen(port);
}
