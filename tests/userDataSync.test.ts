import assert from 'node:assert/strict';
import test from 'node:test';
import type { Track } from '../src/types/music';
import { readSnapshot, readSyncFlag, writeSnapshot, writeSyncFlag, type SnapshotDiff, type UserDataSnapshot } from '../src/utils/userData';
import { createRemote, RemoteError, type Remote } from '../src/utils/userDataRemote';
import { loadUnsent, sentTracks, UserDataSync } from '../src/utils/userDataSync';
import { PODCAST_FOLLOWS_KEY } from '../src/utils/podcastFollows';

const track = (n: number): Track => ({
  id: `deezer-${n}`, title: `T${n}`, artist: 'A', album: 'B', duration: 100, coverUrl: '', style: 'x', categoryId: 'c', sources: { localUrl: '' }
});
const snap = (partial: Partial<UserDataSnapshot> = {}): UserDataSnapshot => ({ favorites: [], playlists: [], choices: {}, podcasts: [], ...partial });

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k)
  };
}

/** An account in memory: pushes are applied by hand to what `fetchAll` returns next. */
function fakeRemote(initial: UserDataSnapshot) {
  const state = { account: initial, pushes: [] as SnapshotDiff[], failWith: null as RemoteError | null, onFetch: null as (() => void) | null };
  const remote: Remote = {
    async fetchAll() {
      if (state.failWith) throw state.failWith;
      state.onFetch?.();
      return state.account;
    },
    async push(diff) {
      if (state.failWith) throw state.failWith;
      state.pushes.push(diff);
      state.account = snap({
        favorites: [...state.account.favorites.filter((t) => !diff.favoriteRemovals.includes(t.id)), ...diff.favoriteUpserts],
        playlists: state.account.playlists,
        choices: state.account.choices
      });
    }
  };
  return { state, remote };
}

const setup = (local: UserDataSnapshot, account: UserDataSnapshot) => {
  const storage = memoryStorage();
  writeSnapshot(storage, local);
  const fake = fakeRemote(account);
  let applied = 0;
  const sync = new UserDataSync({ storage, remote: fake.remote, onApplied: () => applied++, debounceMs: 0 });
  return { storage, ...fake, sync, applied: () => applied };
};

const ids = (s: UserDataSnapshot) => s.favorites.map((t) => t.id);

test('sem pendências, a conta vence: o aparelho recebe o que ela tem', async () => {
  const t = setup(snap({ favorites: [track(1)] }), snap({ favorites: [track(2)] }));
  t.sync.start();
  await t.sync.idle();
  assert.deepEqual(ids(readSnapshot(t.storage)), ['deezer-2']);
  assert.equal(t.applied(), 1);
  assert.equal(t.state.pushes.length, 0);
});

test('com alterações pendentes (marca no armazenamento), o aparelho vence e o que sobrou na conta é removido', async () => {
  const t = setup(snap({ favorites: [track(1)] }), snap({ favorites: [track(2)] }));
  writeSyncFlag(t.storage, 'local');
  t.sync.start();
  await t.sync.idle();
  assert.deepEqual(ids(t.state.account), ['deezer-1']);
  assert.equal(readSyncFlag(t.storage), null);
  assert.equal(t.applied(), 0);
});

test('primeiro login com dados antigos junta aparelho e conta', async () => {
  const t = setup(snap({ favorites: [track(1)] }), snap({ favorites: [track(2)] }));
  writeSyncFlag(t.storage, 'merge');
  t.sync.start();
  await t.sync.idle();
  assert.deepEqual(ids(readSnapshot(t.storage)).sort(), ['deezer-1', 'deezer-2']);
  assert.deepEqual(ids(t.state.account).sort(), ['deezer-1', 'deezer-2']);
  assert.equal(readSyncFlag(t.storage), null);
});

test('INV-DATA-02: sem conexão nada é perdido: a marca fica e a alteração segue na próxima tentativa', async () => {
  const t = setup(snap(), snap());
  t.state.failWith = new RemoteError('Sem conexão', 0);
  t.sync.start();
  await t.sync.idle();

  writeSnapshot(t.storage, snap({ favorites: [track(1)] }));
  t.sync.notifyChanged();
  assert.equal(readSyncFlag(t.storage), 'local', 'marcada na hora, antes da espera');
  await t.sync.idle();
  await new Promise((r) => setTimeout(r, 5));
  await t.sync.idle();
  assert.deepEqual(ids(t.state.account), []);

  t.state.failWith = null;
  t.sync.refresh();
  await t.sync.idle();
  assert.deepEqual(ids(t.state.account), ['deezer-1']);
  assert.equal(readSyncFlag(t.storage), null);
});

test('uma alteração feita enquanto a conta era lida não é sobrescrita', async () => {
  const t = setup(snap(), snap({ favorites: [track(2)] }));
  t.state.onFetch = () => writeSnapshot(t.storage, snap({ favorites: [track(1)] }));
  t.sync.start();
  await t.sync.idle();
  assert.deepEqual(ids(t.state.account), ['deezer-1']);
  assert.deepEqual(ids(readSnapshot(t.storage)), ['deezer-1']);
});

test('depois de sincronizado, as mudanças são enviadas sem reenviar o resto', async () => {
  const t = setup(snap({ favorites: [track(1)] }), snap({ favorites: [track(1)] }));
  t.sync.start();
  await t.sync.idle();

  writeSnapshot(t.storage, snap({ favorites: [track(1), track(3)] }));
  t.sync.notifyChanged();
  await new Promise((r) => setTimeout(r, 5));
  await t.sync.idle();
  assert.equal(t.state.pushes.length, 1);
  assert.deepEqual(t.state.pushes[0].favoriteUpserts.map((x) => x.id), ['deezer-3']);
  assert.equal(readSyncFlag(t.storage), null);
});

test('refresh traz novidades de outro aparelho quando este não tem pendências', async () => {
  const t = setup(snap(), snap());
  t.sync.start();
  await t.sync.idle();
  t.state.account = snap({ favorites: [track(4)] });
  t.sync.refresh();
  await t.sync.idle();
  assert.deepEqual(ids(readSnapshot(t.storage)), ['deezer-4']);
});

test('uma recusa definitiva da conta (limite) devolve ao aparelho o que a conta tem', async () => {
  const t = setup(snap(), snap({ favorites: [track(2)] }));
  t.sync.start();
  await t.sync.idle();

  writeSnapshot(t.storage, snap({ favorites: [track(2), track(9)] }));
  t.state.failWith = new RemoteError('Falha 400', 400);
  const originalFetch = t.remote.fetchAll;
  t.remote.fetchAll = async () => (t.state.account);
  t.sync.notifyChanged();
  await new Promise((r) => setTimeout(r, 5));
  await t.sync.idle();
  t.remote.fetchAll = originalFetch;
  assert.deepEqual(ids(readSnapshot(t.storage)), ['deezer-2']);
  assert.equal(readSyncFlag(t.storage), null);
});

// ------------------------------------------------------------------ cliente REST

function recordingFetch(respond: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return respond(url, init);
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}
const config = { url: 'https://p.supabase.co', key: 'anon' };
const SHOW = { id: '42', title: 'Despertar Zen', author: 'Monja Coen', coverUrl: 'https://x.example/c.jpg' };
const user = async () => ({ id: 'user-1', token: 'jwt' });

test('fetchAll lê as cinco tabelas com o token do usuário e junta as faixas às playlists', async () => {
  const { calls, fetchImpl } = recordingFetch((url) => {
    const body = url.includes('/podcast_follows?')
      ? [{ show: SHOW }]
      : url.includes('/favorites?')
      ? [{ track: track(1) }]
      : url.includes('/playlists?')
      ? [{ id: 'p1', name: 'Estrada', created_at: '2026-01-01T00:00:00Z' }]
      : url.includes('/playlist_tracks?')
      ? [{ playlist_id: 'p1', track: track(2), position: 0 }]
      : [{ track_id: 'deezer-1', video_id: 'AAAAAAAAAAA' }];
    return new Response(JSON.stringify(body));
  });
  const data = await createRemote(config, user, fetchImpl).fetchAll();
  assert.equal(calls.length, 5);
  assert.ok(calls.every((c) => (c.init.headers as Record<string, string>).Authorization === 'Bearer jwt'));
  assert.deepEqual(data.podcasts, [SHOW]);
  assert.deepEqual(ids(data), ['deezer-1']);
  assert.deepEqual(data.playlists.map((p) => [p.id, p.name, p.tracks.map((t) => t.id)]), [['p1', 'Estrada', ['deezer-2']]]);
  assert.equal(data.playlists[0].createdAt, Date.parse('2026-01-01T00:00:00Z'));
  assert.deepEqual(data.choices, { 'deezer-1': 'AAAAAAAAAAA' });
});

test('fetchAll pagina além de mil linhas', async () => {
  const rows = Array.from({ length: 1000 }, (_, i) => ({ track: track(i) }));
  const { calls, fetchImpl } = recordingFetch((url) => {
    if (!url.includes('/favorites?')) return new Response('[]');
    return new Response(JSON.stringify(url.includes('offset=0') ? rows : [{ track: track(5000) }]));
  });
  const data = await createRemote(config, user, fetchImpl).fetchAll();
  assert.equal(data.favorites.length, 1001);
  assert.equal(calls.filter((c) => c.url.includes('/favorites?')).length, 2);
});

test('push envia upserts antes e remoções depois, com o dono preenchido', async () => {
  const { calls, fetchImpl } = recordingFetch(() => new Response(null, { status: 204 }));
  await createRemote(config, user, fetchImpl).push({
    favoriteUpserts: [track(1)],
    favoriteRemovals: ['deezer-9'],
    playlistUpserts: [{ id: 'p', name: 'X', createdAt: 0 }],
    playlistRemovals: ['old'],
    playlistTrackUpserts: [{ playlistId: 'p', track: track(1), position: 0 }],
    playlistTrackRemovals: [],
    choiceUpserts: [],
    choiceRemovals: [],
    podcastUpserts: [SHOW],
    podcastRemovals: ['9']
  });
  const summary = calls.map((c) => `${c.init.method} ${c.url.replace(config.url + '/rest/v1', '').split('?')[0]}`);
  assert.deepEqual(summary, ['POST /playlists', 'POST /playlist_tracks', 'POST /favorites', 'POST /podcast_follows', 'DELETE /favorites', 'DELETE /podcast_follows', 'DELETE /playlists']);
  const favoriteBody = JSON.parse(calls[2].init.body as string);
  assert.equal(favoriteBody[0].user_id, 'user-1');
  assert.equal(JSON.parse(calls[3].init.body as string)[0].show_id, '42');
  assert.ok(calls[4].url.includes('track_id=in.'));
});

test('erros do servidor viram RemoteError, repetíveis ou não', async () => {
  const failing = (status: number) => createRemote(config, user, recordingFetch(() => new Response('{}', { status })).fetchImpl).fetchAll();
  await assert.rejects(failing(503), (e: RemoteError) => e.retryable && e.status === 503);
  await assert.rejects(failing(400), (e: RemoteError) => !e.retryable);
  const offline = createRemote(config, user, (async () => { throw new Error('offline'); }) as unknown as typeof fetch);
  await assert.rejects(offline.fetchAll(), (e: RemoteError) => e.retryable && e.status === 0);
});

test('INV-POD-06: sem as tabelas de podcast (migração ainda não aplicada) o resto continua sincronizando e a lista local não é apagada nem reenviada', async () => {
  // The account answers 404 for the podcast tables only
  const { calls, fetchImpl } = recordingFetch((url) => (url.includes('podcast_') ? new Response('{}', { status: 404 }) : new Response('[]')));
  const remote = createRemote(config, user, fetchImpl);
  const data = await remote.fetchAll();
  assert.equal(data.podcastsMissing, true);
  assert.deepEqual(data.podcasts, []);

  // Pushing podcasts is skipped from now on, without failing what else is pushed
  calls.length = 0;
  await remote.push({ ...emptyDiff(), favoriteUpserts: [track(1)], podcastUpserts: [SHOW] });
  assert.deepEqual(calls.map((c) => c.url.replace(config.url + '/rest/v1', '').split('?')[0]), ['/favorites']);

  // The sync keeps the device's followed shows instead of taking the (missing) account's empty list
  const storage = memoryStorage();
  storage.setItem(PODCAST_FOLLOWS_KEY, JSON.stringify([SHOW]));
  const sync = new UserDataSync({ storage, remote, onApplied: () => undefined, debounceMs: 0 });
  sync.start();
  await sync.idle();
  assert.deepEqual(JSON.parse(storage.getItem(PODCAST_FOLLOWS_KEY) ?? '[]'), [SHOW]);
});

function emptyDiff() {
  return { favoriteUpserts: [], favoriteRemovals: [], playlistUpserts: [], playlistRemovals: [], playlistTrackUpserts: [], playlistTrackRemovals: [], choiceUpserts: [], choiceRemovals: [], podcastUpserts: [], podcastRemovals: [] };
}

// ------------------------------------------------------- playlists que saíram da conta (COLAB-3)

const playlist = (id: string, tracks: number[], name = id) => ({ id, name, createdAt: 1, tracks: tracks.map(track) });
const shape = (s: UserDataSnapshot) => s.playlists.map((p) => [p.id, p.tracks.map((t) => t.id.replace('deezer-', '')).join()]);
const unsent = (storage: ReturnType<typeof memoryStorage>) => loadUnsent(storage).map((p) => [p.id, p.tracks.map((t) => t.id.replace('deezer-', '')).join()]);
const settle = async (sync: UserDataSync) => {
  await new Promise((r) => setTimeout(r, 5));
  await sync.idle();
};

/** An account like the real one: the push goes table by table, stops at the first refusal, and a track needs its playlist. */
function account(initial: UserDataSnapshot) {
  const state = { data: structuredClone(initial), moved: [] as string[], refuse: null as ((diff: SnapshotDiff) => boolean) | null, pushes: 0, offline: false };
  const remote: Remote = {
    async fetchAll() {
      if (state.offline) throw new RemoteError('Sem conexão', 0);
      return structuredClone(state.data);
    },
    async moved(ids) {
      return ids.filter((id) => state.moved.includes(id));
    },
    async push(diff) {
      state.pushes += 1;
      const { data } = state;
      for (const p of diff.playlistUpserts) {
        const there = data.playlists.find((x) => x.id === p.id);
        if (there) there.name = p.name;
        else data.playlists.push({ ...p, tracks: [] });
      }
      if (diff.playlistTrackUpserts.some((t) => !data.playlists.some((p) => p.id === t.playlistId))) throw new RemoteError('Falha 403', 403);
      if (state.refuse?.(diff)) throw new RemoteError('Falha 400', 400);
      for (const t of diff.playlistTrackUpserts) {
        const p = data.playlists.find((x) => x.id === t.playlistId)!;
        p.tracks = p.tracks.filter((x) => x.id !== t.track.id);
        p.tracks.splice(t.position, 0, t.track);
      }
      data.favorites.push(...diff.favoriteUpserts);
      for (const r of diff.playlistTrackRemovals) {
        const p = data.playlists.find((x) => x.id === r.playlistId);
        if (p) p.tracks = p.tracks.filter((t) => !r.trackIds.includes(t.id));
      }
      data.favorites = data.favorites.filter((t) => !diff.favoriteRemovals.includes(t.id));
      data.playlists = data.playlists.filter((p) => !diff.playlistRemovals.includes(p.id));
    }
  };
  return { state, remote };
}

async function synced(initial: UserDataSnapshot) {
  const storage = memoryStorage();
  writeSnapshot(storage, initial);
  const { state, remote } = account(initial);
  const open = () => new UserDataSync({ storage, remote, onApplied: () => undefined, debounceMs: 0 });
  const sync = open();
  sync.start();
  await sync.idle();
  return { storage, state, sync, open };
}

test('COLAB-3 INV-COLAB-08 N-1: aparelho parado, sem pendência, não guarda nada da playlist que saiu da conta', async () => {
  const t = await synced(snap({ playlists: [playlist('p', [1, 2])] }));
  t.state.data.playlists = [];
  t.state.moved = ['p'];
  t.sync.refresh();
  await t.sync.idle();
  assert.deepEqual(shape(readSnapshot(t.storage)), []);
  assert.deepEqual(unsent(t.storage), []);
});

test('COLAB-3 INV-COLAB-08 INV-DATA-02 N-2: a recusa de uma playlist que saiu da conta não descarta a outra playlist nem o favorito', async () => {
  const t = await synced(snap({ favorites: [track(1)], playlists: [playlist('p', [1, 2]), playlist('q', [1])] }));
  // Elsewhere: "p" was moved, and another device put a track in "q" and a favorite
  t.state.data.playlists = [playlist('q', [1, 7])];
  t.state.data.favorites.push(track(8));
  t.state.moved = ['p'];

  writeSnapshot(t.storage, snap({ favorites: [track(1), track(9)], playlists: [playlist('p', [1, 2, 3]), playlist('q', [1, 4])] }));
  t.sync.notifyChanged();
  await settle(t.sync);

  assert.deepEqual(shape(t.state.data), [['q', '1,4,7']]);
  assert.deepEqual(ids(t.state.data), ['deezer-1', 'deezer-8', 'deezer-9']);
  assert.deepEqual(shape(readSnapshot(t.storage)), [['q', '1,4,7']]);
  assert.deepEqual(ids(readSnapshot(t.storage)), ['deezer-1', 'deezer-8', 'deezer-9']);
  assert.deepEqual(unsent(t.storage), [['p', '3']], 'só a faixa que a conta não recebeu fica à parte');
  assert.equal(readSyncFlag(t.storage), null);
});

test('COLAB-3 INV-COLAB-08 N-1: reaberto com pendência, o aparelho não recria a playlist movida e guarda só o que não enviou', async () => {
  const t = await synced(snap({ playlists: [playlist('p', [1, 2])] }));
  t.sync.dispose();
  t.state.data.playlists = [];
  t.state.moved = ['p'];
  writeSnapshot(t.storage, snap({ favorites: [track(9)], playlists: [playlist('p', [2, 3])] }));
  writeSyncFlag(t.storage, 'local');
  const again = t.open();
  again.start();
  await again.idle();
  assert.deepEqual(shape(t.state.data), []);
  assert.deepEqual(ids(t.state.data), ['deezer-9']);
  assert.deepEqual(unsent(t.storage), [['p', '3']]);
  assert.deepEqual(shape(readSnapshot(t.storage)), []);
});

test('COLAB-3 INV-COLAB-08 N-1: renomear a playlist já movida não a recria na conta', async () => {
  const t = await synced(snap({ playlists: [playlist('p', [1, 2])] }));
  t.state.data.playlists = [];
  t.state.moved = ['p'];
  writeSnapshot(t.storage, snap({ playlists: [playlist('p', [1, 2], 'Outro nome')] }));
  t.sync.notifyChanged();
  await settle(t.sync);
  assert.equal(t.state.pushes, 0);
  assert.deepEqual(shape(readSnapshot(t.storage)), []);
  assert.deepEqual(unsent(t.storage), []);
});

test('COLAB-3 INV-DATA-02 N-2: sem rede depois da recusa, nada sai do aparelho e a marca fica até a próxima tentativa', async () => {
  const t = await synced(snap({ playlists: [playlist('p', [1])] }));
  t.state.data.playlists = [];
  t.state.moved = ['p'];
  t.state.offline = true;
  writeSnapshot(t.storage, snap({ favorites: [track(9)], playlists: [playlist('p', [1, 3])] }));
  t.sync.notifyChanged();
  await settle(t.sync);
  assert.equal(readSyncFlag(t.storage), 'local');
  assert.deepEqual(shape(readSnapshot(t.storage)), [['p', '1,3']]);

  t.state.offline = false;
  t.sync.refresh();
  await t.sync.idle();
  assert.deepEqual(ids(t.state.data), ['deezer-9']);
  assert.deepEqual(unsent(t.storage), [['p', '3']]);
});

test('COLAB-3 N-2: uma recusa por limite, depois de separar a playlist que saiu, ainda termina no estado da conta', async () => {
  const t = await synced(snap({ playlists: [playlist('p', [1])] }));
  t.state.data.playlists = [];
  t.state.moved = ['p'];
  t.state.refuse = (diff) => diff.favoriteUpserts.length > 0;
  writeSnapshot(t.storage, snap({ favorites: [track(9)], playlists: [playlist('p', [1, 3])] }));
  t.sync.notifyChanged();
  await settle(t.sync);
  assert.deepEqual(ids(readSnapshot(t.storage)), []);
  assert.deepEqual(unsent(t.storage), [['p', '3']]);
  assert.equal(readSyncFlag(t.storage), null);
  assert.equal(t.state.pushes, 2);
});

test('COLAB-3 INV-COLAB-08: sem registro do que foi enviado (versão anterior do app), só há o que adotar se há pendência', () => {
  const storage = memoryStorage();
  assert.deepEqual([...sentTracks(storage, playlist('p', [1]))], ['deezer-1']);
  writeSyncFlag(storage, 'local');
  assert.deepEqual([...sentTracks(storage, playlist('p', [1]))], []);
});

test('COLAB-3 INV-COLAB-08: moved diz quais playlists já são compartilhadas (com convite feito); sem a migração, nenhuma', async () => {
  const at = '2026-12-24T00:00:00Z';
  const rows = [
    { id: 'a', status: 'pending', created_at: at, updated_at: at },
    { id: 'b', status: 'solo', created_at: at, updated_at: at },
    { id: 'c', status: 'solo', created_at: at, updated_at: '2026-12-25T00:00:00Z' }
  ];
  const { fetchImpl } = recordingFetch(() => new Response(JSON.stringify(rows)));
  assert.deepEqual(await createRemote(config, user, fetchImpl).moved!(['a', 'b', 'c']), ['a', 'c']);
  const answering = (status: number) => createRemote(config, user, recordingFetch(() => new Response('{}', { status })).fetchImpl).moved!(['a']);
  assert.deepEqual(await answering(404), []);
  await assert.rejects(answering(503), (e: RemoteError) => e.retryable);
});
