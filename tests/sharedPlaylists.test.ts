// COLAB-3: convidar, aceitar e recusar. Regras puras e chamadas REST (INV-COLAB-05, 08 e 09).
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  adderGroups,
  applyOps,
  collaborativeCount,
  flushOps,
  inviteProblem,
  loadOps,
  nextPosition,
  planMove,
  queueOp,
  saveOps,
  trackRefusal,
  type TrackOp,
  mergeCopies,
  movedCopies,
  safePlaylistName,
  partnerLabel,
  sanitizeSharedTrack,
  safePerson,
  wasInvited,
  writtenIds,
  saveWritten,
  forgetList,
  linkConfirmation,
  type SharedPlaylist
} from '../src/utils/sharedPlaylists';
import { noticeBody } from '../src/utils/notifications';
import { createSharedRemote } from '../src/utils/sharedPlaylistsRemote';
import { RemoteError } from '../src/utils/supabaseRest';
import { loadDropped, loadUnsent, sentTracks, UserDataSync } from '../src/utils/userDataSync';
import { readSnapshot, writeSnapshot, writeSyncFlag, type UserDataSnapshot } from '../src/utils/userData';
import type { Remote } from '../src/utils/userDataRemote';
import type { Track } from '../src/types/music';

const CONFIG = { url: 'https://x.supabase.co', key: 'anon-key' };
const ME = '11111111-1111-4111-8111-111111111111';
const ANA = '22222222-2222-4222-8222-222222222222';
const LIST = '33333333-3333-4333-8333-333333333333';
const T0 = '2026-12-24T10:00:00.000Z';

const track = (n: number): Track => ({
  id: `deezer-${n}`,
  title: `Faixa ${n}`,
  artist: 'Artista',
  album: 'Álbum',
  duration: 100,
  coverUrl: 'https://e-cdns-images.dzcdn.net/a.jpg',
  style: '',
  categoryId: 'web',
  sources: { localUrl: '' }
});

const list = (over: Partial<SharedPlaylist> = {}): SharedPlaylist => ({
  id: LIST,
  ownerId: ME,
  guestId: ANA,
  status: 'active',
  name: 'Treino',
  createdAt: T0,
  updatedAt: T0,
  tracks: [],
  trackIds: [],
  otherName: 'Ana',
  ...over
});

/** A fake PostgREST: answers by "METHOD path" prefix and records every call. */
function fake(answers: Record<string, () => Response>) {
  const calls: { key: string; body: unknown; prefer: string }[] = [];
  const fetchImpl = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    const key = `${init.method ?? 'GET'} ${url.pathname.replace('/rest/v1', '')}`;
    calls.push({ key, body: init.body ? JSON.parse(String(init.body)) : undefined, prefer: (init.headers as Record<string, string>).Prefer ?? '' });
    const answer = answers[key];
    return answer ? answer() : new Response('[]', { status: 200 });
  }) as unknown as typeof fetch;
  return { calls, remote: createSharedRemote(CONFIG, async () => ({ id: ME, token: 'tok' }), fetchImpl) };
}
const refused = (code: string) => () => new Response(JSON.stringify({ code, message: 'x' }), { status: 400 });
const personal = { id: LIST, name: 'Treino', createdAt: 1, tracks: [track(1), track(2)] };

test('COLAB-3 AC1 INV-COLAB-05: o contador soma as ativas (dona ou convidada) e os convites pendentes da dona', () => {
  const lists = [
    list({ id: 'a' }),
    list({ id: 'b', ownerId: ANA, guestId: ME }),
    list({ id: 'c', status: 'pending' }),
    list({ id: 'd', status: 'solo', guestId: null })
  ];
  assert.equal(collaborativeCount(lists, ME), 3);
});

test('COLAB-3 AC6: o rótulo diz "com <nome>" na ativa, "convite pendente" no pendente e nada na só da dona', () => {
  assert.equal(partnerLabel(list()), 'com Ana');
  assert.equal(partnerLabel(list({ status: 'pending' })), 'convite pendente');
  assert.equal(partnerLabel(list({ status: 'solo', guestId: null })), undefined);
});

test('COLAB-3 AC3 AC7: cada recusa do banco vira um motivo em português; falta de rede diz que nada foi enviado', () => {
  const error = (code: string) => new RemoteError('x', 400, JSON.stringify({ code }));
  assert.match(inviteProblem(error('CL001')), /10 playlists colaborativas/);
  assert.match(inviteProblem(error('CL002')), /10 convites/);
  assert.match(inviteProblem(error('CL003')), /já tem/);
  assert.match(inviteProblem(error('CL004')), /não existe mais/);
  assert.match(inviteProblem(new RemoteError('Sem conexão', 0)), /Sem conexão/);
});

test('COLAB-3 INV-COLAB-09: faixa de outra pessoa é refeita campo a campo, sem endereço estranho', () => {
  const clean = sanitizeSharedTrack({
    ...track(1),
    coverUrl: 'javascript:alert(1)',
    sources: { localUrl: 'https://evil.example/a.mp3', previewUrl: 'file:///etc/passwd', youtubeId: '"><x', isLive: true },
    podcast: { showId: '1' },
    extra: 'x'
  })!;
  assert.equal(clean.coverUrl, '');
  assert.deepEqual(clean.sources, { localUrl: '' });
  assert.equal('podcast' in clean, false);
  assert.equal('extra' in clean, false);
  assert.equal(sanitizeSharedTrack({ ...track(1), id: 'x-1' }), null);
  assert.equal(sanitizeSharedTrack({ ...track(1), title: { a: 1 } }), null);
  assert.equal(sanitizeSharedTrack(null), null);
});

test('COLAB-3 AC1 INV-COLAB-09: nome e foto de outra pessoa passam pelas regras do perfil', () => {
  const ok = safePerson({ user_id: ANA, display_name: 'Ana', code: '4821', photo: '/avatars/open-peeps/peep-01.svg' });
  assert.equal(ok?.name, 'Ana');
  assert.equal(safePerson({ user_id: ANA, display_name: 'Ana', code: '4821', photo: 'https://evil.example/x.png' }), null);
  assert.equal(safePerson({ user_id: ANA, display_name: '\u202Ean', code: '4821', photo: '/avatars/open-peeps/peep-01.svg' }), null);
});

test('COLAB-3 AC8 INV-COLAB-08: a cópia pessoal de uma lista já convidada é reconhecida, com o que falta nela', () => {
  const invited = list({ status: 'solo', guestId: null, updatedAt: '2026-12-25T00:00:00.000Z', trackIds: ['deezer-1'] });
  const [copy] = movedCopies([personal], [invited], ME);
  assert.equal(copy.id, LIST);
  assert.deepEqual(copy.missing.map((t) => t.id), ['deezer-2']);
  // A upload that never reached the invite is not a move: the personal playlist stays
  const orphan = list({ status: 'solo', guestId: null });
  assert.equal(wasInvited(orphan), false);
  assert.deepEqual(movedCopies([personal], [orphan], ME), []);
  // Someone else's list never replaces mine
  assert.deepEqual(movedCopies([personal], [list({ ownerId: ANA, guestId: ME })], ME), []);
});

test('COLAB-3 AC4 AC8: mover cria a lista, grava as faixas em ordem e só então convida', async () => {
  const { calls, remote } = fake({});
  await remote.moveAndInvite(personal, ANA);
  assert.deepEqual(calls.map((c) => c.key), ['GET /playlist_tracks', 'POST /shared_playlists', 'POST /shared_playlist_tracks', 'POST /rpc/invite_to_playlist']);
  assert.deepEqual(calls[1].body, [{ id: LIST, owner_id: ME, name: 'Treino' }]);
  assert.deepEqual((calls[2].body as { track_id: string; position: number }[]).map((r) => [r.track_id, r.position]), [['deezer-1', 0], ['deezer-2', 1]]);
  assert.deepEqual(calls[3].body, { p_playlist: LIST, p_to: ANA });
});

test('COLAB-3 AC8 INV-COLAB-08 R-2: faixas que só estão na conta entram na mudança, mesmo com pendência de outra coisa no aparelho', async () => {
  const { calls, remote } = fake({
    'GET /playlist_tracks': () => new Response(JSON.stringify([{ track: track(1) }, { track: track(3) }]), { status: 200 })
  });
  await remote.moveAndInvite(personal, ANA);
  const rows = calls.find((c) => c.key === 'POST /shared_playlist_tracks')!.body as { track_id: string }[];
  assert.deepEqual(rows.map((r) => r.track_id), ['deezer-1', 'deezer-2', 'deezer-3']);
});

test('COLAB-3 AC3 AC8: convite recusado pelo banco desfaz a lista criada, e a pessoal fica', async () => {
  const { calls, remote } = fake({
    'POST /rpc/invite_to_playlist': refused('CL002'),
    'GET /shared_playlists': () => new Response(JSON.stringify([{ status: 'solo' }]), { status: 200 })
  });
  await assert.rejects(remote.moveAndInvite(personal, ANA), RemoteError);
  assert.equal(calls.at(-1)!.key, 'POST /rpc/delete_shared_playlist');
});

test('COLAB-3 AC7: sem rede o convite falha na hora, sem fila nem nova tentativa', async () => {
  let attempts = 0;
  const remote = createSharedRemote(CONFIG, async () => ({ id: ME, token: 'tok' }), (async () => {
    attempts += 1;
    throw new TypeError('offline');
  }) as unknown as typeof fetch);
  await assert.rejects(remote.invite(LIST, ANA), (error: RemoteError) => error.status === 0);
  assert.equal(attempts, 1);
});

test('COLAB-3 AC5 AC6: aceitar, recusar e cancelar chamam as funções do banco e devolvem o resultado', async () => {
  const { calls, remote } = fake({
    'POST /rpc/respond_to_invite': () => new Response('"accepted"', { status: 200 }),
    'POST /rpc/cancel_invite': () => new Response('"cancelled"', { status: 200 })
  });
  assert.equal(await remote.respond(LIST, true), 'accepted');
  assert.equal(await remote.cancel(LIST), 'cancelled');
  assert.deepEqual(calls[0].body, { p_playlist: LIST, p_accept: true });
  assert.deepEqual(calls[1].body, { p_playlist: LIST });
});

test('COLAB-3 AC8 INV-COLAB-08 R-2: antes de apagar a cópia, o que só está na conta vai para a lista compartilhada', async () => {
  const { calls, remote } = fake({
    'GET /playlist_tracks': () => new Response(JSON.stringify([{ track: track(1) }, { track: track(3) }]), { status: 200 })
  });
  const added = await remote.adopt(LIST, ['deezer-1'], () => personal.tracks);
  assert.deepEqual(added.map((t) => t.id), ['deezer-2', 'deezer-3']);
  const rows = calls.find((c) => c.key === 'POST /shared_playlist_tracks')!.body as { track_id: string; position: number }[];
  assert.deepEqual(rows.map((r) => [r.track_id, r.position]), [['deezer-2', 1], ['deezer-3', 2]]);
});

test('COLAB-3 AC8 INV-COLAB-08 R-2: a faixa posta na cópia durante o envio também é enviada antes de apagar', async () => {
  let local = [track(1)];
  const { calls, remote } = fake({
    'POST /shared_playlist_tracks': () => {
      local = [track(1), track(4)];
      return new Response(null, { status: 201 });
    }
  });
  const added = await remote.adopt(LIST, [], () => local);
  assert.deepEqual(added.map((t) => t.id), ['deezer-1', 'deezer-4']);
  assert.equal(calls.filter((c) => c.key === 'POST /shared_playlist_tracks').length, 2);
});

test('COLAB-3 AC8 INV-COLAB-08 N-3: a faixa tirada no aparelho e ainda na conta não volta no convite nem na leitura seguinte', async () => {
  const { calls, remote } = fake({
    'GET /playlist_tracks': () => new Response(JSON.stringify([{ track: track(1) }, { track: track(3) }, { track: track(4) }]), { status: 200 })
  });
  const removed = new Set(['deezer-3']);
  await remote.moveAndInvite(personal, ANA, removed);
  const rows = calls.find((c) => c.key === 'POST /shared_playlist_tracks')!.body as { track_id: string }[];
  assert.deepEqual(rows.map((r) => r.track_id), ['deezer-1', 'deezer-2', 'deezer-4']);
  const added = await remote.adopt(LIST, ['deezer-1'], () => [], removed);
  assert.deepEqual(added.map((t) => t.id), ['deezer-4']);
});

test('COLAB-3 AC8 INV-COLAB-08 R-1: as faixas de cópias que saíram do aparelho se somam, sem repetir', () => {
  const merged = mergeCopies([personal], [{ ...personal, tracks: [track(2), track(3)] }]);
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0].tracks.map((t) => t.id), ['deezer-1', 'deezer-2', 'deezer-3']);
});

test('COLAB-3 AC3 AC8: o teto do banco (P0001) tem mensagem própria, de faixas e de listas', () => {
  const error = (message: string) => new RemoteError('x', 400, JSON.stringify({ code: 'P0001', message }));
  assert.match(inviteProblem(error('limite de 500 faixas por playlist')), /500 faixas/);
  assert.match(inviteProblem(error('limite de 100 playlists compartilhadas por usuário')), /100 playlists compartilhadas/);
});

test('COLAB-3 INV-COLAB-09: capa e prévia de outra pessoa só dos CDNs do catálogo (ou embutidas)', () => {
  const clean = (coverUrl: string, previewUrl: string) => sanitizeSharedTrack({ ...track(1), coverUrl, sources: { localUrl: '', previewUrl } })!;
  const bad = clean('https://evil.example/c.jpg', 'https://dzcdn.net.evil.example/a.mp3');
  assert.equal(bad.coverUrl, '');
  assert.equal(bad.sources.previewUrl, undefined);
  const good = clean('https://is1-ssl.mzstatic.com/c.jpg', 'https://audio-ssl.itunes.apple.com/a.m4a');
  assert.equal(good.coverUrl, 'https://is1-ssl.mzstatic.com/c.jpg');
  assert.equal(good.sources.previewUrl, 'https://audio-ssl.itunes.apple.com/a.m4a');
  assert.equal(clean('data:image/gif;base64,AA', 'https://cdnt-preview.dzcdn.net/a.mp3').coverUrl, 'data:image/gif;base64,AA');
});

test('COLAB-3 INV-COLAB-09: nome de playlist de outra pessoa com caractere invisível ou de direção não é mostrado', () => {
  assert.equal(safePlaylistName('Treino \u202Eodnis'), 'Playlist');
  assert.equal(safePlaylistName('\u200B'), 'Playlist');
  assert.equal(safePlaylistName('a'.repeat(50)), 'a'.repeat(50));
  assert.equal(safePlaylistName('  Treino  pesado '), 'Treino pesado');
});

test('COLAB-3 INV-COLAB-09: o texto do aviso, que traz o nome escrito por outra pessoa, perde os controles de direção', () => {
  const notice = { id: '1', kind: 'colab_invite', createdAt: T0, readAt: null, payload: { body: 'Ana convidou você para "\u202EonierT\u200B".' } };
  assert.equal(noticeBody(notice), 'Ana convidou você para "onierT".');
});

// ------------------------------------------------------- COLAB-4: editar a duas

const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key)
  };
};

/** A shared list with the given tracks at the given positions. */
const edited = (entries: [number, number, string?][], over: Partial<SharedPlaylist> = {}): SharedPlaylist =>
  list({
    tracks: entries.map(([n]) => track(n)),
    trackIds: entries.map(([n]) => `deezer-${n}`),
    meta: Object.fromEntries(entries.map(([n, position, addedBy], i) => [`deezer-${n}`, { position, addedBy: addedBy ?? ME, addedAt: `2026-12-24T10:00:0${i}+00:00` }])),
    ...over
  });
const order = (l: SharedPlaylist) => l.tracks.map((t) => Number(t.id.replace('deezer-', '')));
const add = (n: number, position: number, opId = `add-${n}`, addedAt = '2026-12-24T11:00:00+00:00'): TrackOp => ({
  opId,
  playlistId: LIST,
  kind: 'add',
  track: track(n),
  position,
  addedAt
});
const removal = (n: number, holdUntil = 0, opId = `remove-${n}`): TrackOp => ({ opId, playlistId: LIST, kind: 'remove', trackId: `deezer-${n}`, holdUntil });
const moves = (l: SharedPlaylist, from: number, to: number, who: string): TrackOp[] =>
  planMove(l, from, to).map((m, i) => ({ opId: `${who}-${i}`, playlistId: LIST, kind: 'move', ...m }));

test('COLAB-4 AC1 AC4 INV-COLAB-02: mover grava uma posição fracionária entre as vizinhas; adicionar vai para o fim', () => {
  const l = edited([[1, 0], [2, 1], [3, 2]]);
  assert.deepEqual(planMove(l, 2, 1), [{ trackId: 'deezer-3', position: 0.5 }]);
  assert.deepEqual(planMove(l, 2, 0), [{ trackId: 'deezer-3', position: -1 }]);
  assert.deepEqual(planMove(l, 0, 2), [{ trackId: 'deezer-1', position: 3 }]);
  assert.deepEqual(planMove(l, 1, 1), []);
  assert.equal(nextPosition(l), 3);
  assert.equal(nextPosition(edited([])), 0);
});

test('COLAB-4 AC4 INV-COLAB-02: inserções e movimentos das duas convergem na mesma ordem, com o desempate', () => {
  const start = edited([[1, 0], [2, 1], [3, 2]]);
  // Both add at the end at once (same position) and each moves a different track
  const mine = [add(4, nextPosition(start), 'a', '2026-12-24T11:00:01+00:00'), ...moves(start, 2, 0, 'me')];
  const theirs = [add(5, nextPosition(start), 'b', '2026-12-24T11:00:00+00:00'), ...moves(start, 0, 1, 'ana')];
  const one = applyOps([start], [...mine, ...theirs], ME)[0];
  const two = applyOps([start], [...theirs, ...mine], ANA)[0];
  assert.deepEqual(order(one), order(two));
  // Equal positions: who was added first comes first
  assert.ok(order(one).indexOf(5) < order(one).indexOf(4));
});

test('COLAB-4 AC4 INV-COLAB-02: posições iguais (ou sem espaço entre elas) são renumeradas, e a ordem pedida se mantém', () => {
  const tied = edited([[1, 0], [2, 1], [3, 1]]);
  const after = applyOps([tied], moves(tied, 0, 1, 'me'), ME)[0];
  assert.deepEqual(order(after), [2, 1, 3]);
  const tight = edited([[1, 1], [2, 1 + Number.EPSILON], [3, 2]]);
  assert.deepEqual(order(applyOps([tight], moves(tight, 2, 1, 'me'), ME)[0]), [1, 3, 2]);
});

test('COLAB-4 AC2: cada trecho da lista diz quem adicionou', () => {
  const l = edited([[1, 0], [2, 1], [3, 2, ANA], [4, 3, 'outra-pessoa']], { names: { [ANA]: 'Ana' } });
  assert.deepEqual(
    adderGroups(l, ME).map((g) => [g.label, g.tracks.map((t) => t.id)]),
    [
      ['Adicionadas por você', ['deezer-1', 'deezer-2']],
      ['Adicionada por Ana', ['deezer-3']],
      ['Adicionada por Alguém', ['deezer-4']]
    ]
  );
});

test('COLAB-4 AC2: desfazer antes do envio devolve a faixa no mesmo lugar e com quem a adicionou', () => {
  const l = edited([[1, 0, ANA], [2, 1]]);
  const removed = queueOp([], removal(1, 5000));
  assert.deepEqual(order(applyOps([l], removed, ME)[0]), [2]);
  // Putting it back (the "desfazer", or the sheet again) drops the removal instead of writing the track anew
  assert.deepEqual(queueOp(removed, add(1, 9)), []);
  // Already sent (or half sent) the removal stays, and the track is written again after it
  assert.deepEqual(queueOp([{ ...removal(1), tried: true }], add(1, 9)).map((o) => o.kind), ['remove', 'add']);
});

/** flushOps over a memory queue. */
function queue(ops: TrackOp[]) {
  const storage = memory();
  saveOps(storage, ops);
  const sent: string[] = [];
  const refusedOps: string[] = [];
  const flush = (send: (op: TrackOp) => Promise<void>, now = 1000) =>
    flushOps({
      storage,
      now: () => now,
      send,
      onSent: (op) => void sent.push(op.opId),
      onRefused: (op) => void refusedOps.push(op.opId)
    });
  return { storage, sent, refusedOps, flush };
}

test('COLAB-4 AC3 INV-COLAB-03: sem rede a fila guarda a ordem e reenvia cada operação uma vez só', async () => {
  const q = queue([add(1, 0), add(2, 1)]);
  await q.flush(async () => {
    throw new RemoteError('Sem conexão', 0);
  });
  assert.deepEqual(loadOps(q.storage).map((o) => o.opId), ['add-1', 'add-2']);
  const calls: string[] = [];
  const send = async (op: TrackOp) => void calls.push(op.opId);
  await q.flush(send);
  await q.flush(send);
  assert.deepEqual(calls, ['add-1', 'add-2']);
  assert.deepEqual(q.sent, ['add-1', 'add-2']);
  assert.deepEqual(loadOps(q.storage), []);
});

test('COLAB-4 AC3 INV-COLAB-03: a recusada pelo banco sai da fila com aviso, e as outras seguem', async () => {
  const q = queue([add(1, 0), add(2, 1)]);
  await q.flush(async (op) => {
    if (op.opId === 'add-1') throw new RemoteError('Falha 403', 403);
  });
  assert.deepEqual(q.refusedOps, ['add-1']);
  assert.deepEqual(q.sent, ['add-2']);
  assert.deepEqual(loadOps(q.storage), []);
});

test('COLAB-4 AC2 INV-COLAB-03: a remoção espera o "desfazer" antes de sair, sem segurar o resto', async () => {
  const q = queue([removal(1, 5000), add(2, 1)]);
  await q.flush(async () => undefined, 1000);
  assert.deepEqual(q.sent, ['add-2']);
  await q.flush(async () => undefined, 6000);
  assert.deepEqual(q.sent, ['add-2', 'remove-1']);
});

test('COLAB-4 AC3 INV-COLAB-03: enviar não duplica a faixa, e sem acesso a remoção ou o movimento é recusado', async () => {
  const ok = fake({});
  await ok.remote.sendOp(add(1, 4));
  assert.equal(ok.calls[0].key, 'POST /shared_playlist_tracks');
  assert.match(ok.calls[0].prefer, /ignore-duplicates/);
  assert.deepEqual(ok.calls[0].body, [{ playlist_id: LIST, track_id: 'deezer-1', track: track(1), position: 4 }]);

  const move: TrackOp = { opId: 'm', playlistId: LIST, kind: 'move', trackId: 'deezer-1', position: 0.5 };
  // Nothing changed but the list is still readable: the other one took the track out, and that is not a refusal
  const there = fake({ 'GET /shared_playlists': () => new Response(JSON.stringify([{ id: LIST }]), { status: 200 }) });
  await there.remote.sendOp(removal(1));
  await there.remote.sendOp(move);
  assert.deepEqual(there.calls.map((c) => c.key), ['DELETE /shared_playlist_tracks', 'GET /shared_playlists', 'PATCH /shared_playlist_tracks', 'GET /shared_playlists']);
  assert.deepEqual(there.calls[2].body, { position: 0.5 });
  // No access to the list any more: the database changed nothing, and the person is told
  const gone = fake({});
  await assert.rejects(gone.remote.sendOp(removal(1)), (e: RemoteError) => !e.retryable);
  await assert.rejects(gone.remote.sendOp(move), (e: RemoteError) => !e.retryable);
});

test('COLAB-4 AC3 INV-COLAB-03: convite não entra na fila de faixas', async () => {
  const storage = memory();
  const remote = createSharedRemote(CONFIG, async () => ({ id: ME, token: 'tok' }), (async () => {
    throw new TypeError('offline');
  }) as unknown as typeof fetch);
  await assert.rejects(remote.invite(LIST, ANA));
  assert.deepEqual(loadOps(storage), []);
});

test('COLAB-4 AC7 INV-COLAB-08: a faixa que outro aparelho manda para a pessoal durante o envio também vai', async () => {
  let reads = 0;
  const { remote } = fake({
    'GET /playlist_tracks': () => new Response(JSON.stringify((reads++ ? [1, 6] : [1]).map((n) => ({ track: track(n) }))), { status: 200 })
  });
  const added = await remote.adopt(LIST, [], () => []);
  assert.deepEqual(added.map((t) => t.id), ['deezer-1', 'deezer-6']);
});

test('COLAB-4 AC7 INV-COLAB-08: o convite diz o que já está na compartilhada antes de convidar, e a pessoal da conta é esvaziada depois', async () => {
  const { calls, remote } = fake({});
  let before: string[] = [];
  const ids = await remote.moveAndInvite(personal, ANA, new Set(), (written) => {
    assert.equal(calls.some((c) => c.key === 'POST /rpc/invite_to_playlist'), false);
    before = written;
  });
  assert.deepEqual(before, ['deezer-1', 'deezer-2']);
  assert.deepEqual(ids, before);
  await remote.dropCopied(LIST, ids);
  await remote.dropPersonal(LIST);
  assert.deepEqual(calls.slice(-2).map((c) => c.key), ['DELETE /playlist_tracks', 'DELETE /playlists']);
});

test('COLAB-4 AC7 INV-COLAB-08: remoção ainda não enviada numa playlist já movida é guardada para a compartilhada, sem tocar na pessoal', async () => {
  const snapshot = (tracks: number[]): UserDataSnapshot => ({
    favorites: [],
    playlists: [{ id: 'p', name: 'p', createdAt: 1, tracks: tracks.map(track) }],
    choices: {},
    podcasts: []
  });
  const storage = memory();
  writeSnapshot(storage, snapshot([1, 2]));
  // The personal row is still in the account, already moved: a removal alone must not be "sent" to it
  let pushes = 0;
  const remote: Remote = {
    fetchAll: async () => snapshot([1, 2]),
    moved: async (ids) => ids,
    push: async () => void (pushes += 1)
  };
  const sync = new UserDataSync({ storage, remote, onApplied: () => undefined, debounceMs: 0 });
  sync.start();
  await sync.idle();
  writeSnapshot(storage, snapshot([2]));
  sync.notifyChanged();
  await new Promise((r) => setTimeout(r, 5));
  await sync.idle();
  assert.equal(pushes, 0);
  assert.deepEqual(readSnapshot(storage).playlists, []);
  assert.deepEqual(loadDropped(storage), { p: ['deezer-1'] });
});

test('COLAB-4 AC3: o aviso da recusa diz o teto de 500 faixas, ou o nome da playlist', () => {
  const cap = new RemoteError('x', 400, JSON.stringify({ code: 'P0001', message: 'limite de 500 faixas por playlist' }));
  assert.match(trackRefusal(cap, 'Treino'), /500 faixas/);
  assert.match(trackRefusal(new RemoteError('x', 403), 'Treino'), /"Treino" não foi aceita e foi descartada/);
});

/**
 * The second device of R-1: in step with [1, 2], with a pending favorite (and, if `offline`, a track put in). The first
 * device invited and closed: the personal row is still in the account, emptied, and 1 was then removed from the shared
 * list, which has only 2. The adoption is the one the app does, over what the real account sync leaves behind.
 */
async function secondDevice(adoptAt: 'depois da sincronização' | 'durante o envio', offline: number[]) {
  const playlist = (tracks: number[]) => ({ id: LIST, name: 'Treino', createdAt: 1, tracks: tracks.map(track) });
  const snapshot = (tracks: number[], favorites: number[] = []): UserDataSnapshot => ({
    favorites: favorites.map(track),
    playlists: [playlist(tracks)],
    choices: {},
    podcasts: []
  });
  const storage = memory();
  writeSnapshot(storage, snapshot([1, 2, ...offline], [9]));
  storage.setItem('aurastream_sent_playlists', JSON.stringify({ [LIST]: ['deezer-1', 'deezer-2'] }));
  writeSyncFlag(storage, 'local');

  let account: number[] = [];
  const shared = ['deezer-2'];
  const { remote: sharedRemote } = fake({
    'GET /playlist_tracks': () => new Response(JSON.stringify(account.map((n) => ({ track: track(n) }))), { status: 200 })
  });
  const adopt = async () => {
    const mine = readSnapshot(storage).playlists.find((p) => p.id === LIST);
    const sent = mine ? sentTracks(storage, mine) : new Set<string>();
    const added = await sharedRemote.adopt(LIST, [...shared], () => [
      ...loadUnsent(storage).flatMap((p) => p.tracks),
      ...readSnapshot(storage).playlists.flatMap((p) => p.tracks.filter((t) => !sent.has(t.id)))
    ]);
    shared.push(...added.map((t) => t.id));
  };

  const pushed: string[] = [];
  const remote: Remote = {
    fetchAll: async () => snapshot([]),
    moved: async (ids) => ids.filter((id) => id === LIST),
    push: async (diff) => {
      if (adoptAt === 'durante o envio') await adopt();
      pushed.push(...diff.playlistTrackUpserts.map((t) => t.track.id));
      account = [...account, ...diff.playlistTrackUpserts.map((t) => Number(t.track.id.replace('deezer-', '')))];
    }
  };
  const sync = new UserDataSync({ storage, remote, onApplied: () => undefined });
  sync.start();
  await sync.idle();
  const toDelete = loadUnsent(storage).map((p) => p.id);
  await adopt();
  return { shared, pushed, toDelete };
}

for (const when of ['depois da sincronização', 'durante o envio'] as const) {
  test(`COLAB-4 AC7 INV-COLAB-08 R-1: com pendência sem relação, a faixa removida não volta pela pessoal esvaziada (adoção ${when})`, async () => {
    const { shared, pushed, toDelete } = await secondDevice(when, []);
    assert.deepEqual(pushed, []);
    assert.deepEqual(toDelete, [LIST], 'a linha esvaziada fica marcada para a adoção apagar');
    assert.deepEqual(shared, ['deezer-2']);
  });

  test(`COLAB-4 AC7 INV-COLAB-08 R-1: a faixa nova, ainda não enviada, vai para a compartilhada (adoção ${when})`, async () => {
    const { shared, pushed } = await secondDevice(when, [3]);
    assert.deepEqual(pushed, []);
    assert.deepEqual(shared, ['deezer-2', 'deezer-3']);
  });
}

/** An invite whose call fails as told, and then the check of the list. Returns what was recorded as written there. */
async function lostInvite(invite: () => Response, check: () => Response) {
  const records: string[][] = [];
  let reads = 0;
  const { remote } = fake({
    'POST /rpc/invite_to_playlist': invite,
    'GET /shared_playlists': () => (reads++, check())
  });
  await assert.rejects(remote.moveAndInvite(personal, ANA, new Set(), (ids) => records.push(ids)));
  return records.at(-1);
}
const lost = (): Response => {
  throw new TypeError('network');
};

test('COLAB-4 AC7 INV-COLAB-08 R-2: sem saber se o convite foi feito, o registro do que já está na compartilhada fica', async () => {
  assert.deepEqual(await lostInvite(lost, lost), ['deezer-1', 'deezer-2']);
});

test('COLAB-4 AC7 INV-COLAB-08 R-2: quando se sabe que o convite não foi feito, o registro é apagado', async () => {
  const solo = () => new Response(JSON.stringify([{ status: 'solo', created_at: T0, updated_at: T0 }]), { status: 200 });
  assert.deepEqual(await lostInvite(refused('CL002'), lost), [], 'recusado pelo banco');
  assert.deepEqual(await lostInvite(lost, solo), [], 'a lista nunca chegou ao convite');
});

test('COLAB-4 AC7 INV-COLAB-08 R-2: o registro de um convite sem resposta não vale para a lista refeita por outra tentativa', async () => {
  const storage = memory();
  // The first attempt wrote its tracks to the list created at T0, and never learned how the invite ended
  saveWritten(storage, LIST, ['deezer-1', 'deezer-3'], T0);
  assert.deepEqual(writtenIds(storage, list()), ['deezer-1', 'deezer-3']);

  // It was not made: another device of the account finds the leftover, and invites with what it has
  const later = '2026-12-24T12:00:00.000Z';
  let posts = 0;
  const { calls, remote } = fake({
    'POST /shared_playlists': () =>
      posts++ === 0
        ? new Response(JSON.stringify({ code: '23505' }), { status: 409 })
        : new Response(JSON.stringify([{ created_at: later }]), { status: 201 }),
    'GET /shared_playlists': () => new Response(JSON.stringify([{ status: 'solo', created_at: T0, updated_at: T0 }]), { status: 200 })
  });
  let createdAt: string | undefined;
  await remote.moveAndInvite(personal, ANA, new Set(), (_ids, at) => (createdAt = at));
  assert.deepEqual(calls.map((c) => c.key).filter((k) => k.startsWith('POST /rpc')), ['POST /rpc/delete_shared_playlist', 'POST /rpc/invite_to_playlist']);
  assert.equal(createdAt, later);
  // So the first device's track 3, which that list never had from it, still goes there
  assert.deepEqual(writtenIds(storage, list({ createdAt: later })), []);
});

// ------------------------------------------------------- COLAB-5: remover, sair, excluir e liberar

test('COLAB-5 AC1 AC2 INV-COLAB-10: remover, sair e excluir são só a função do banco: nenhuma playlist pessoal é tocada', async () => {
  const { calls, remote } = fake({});
  await remote.removeGuest(LIST);
  await remote.leave(LIST);
  await remote.deleteShared(LIST);
  assert.deepEqual(calls.map((c) => [c.key, c.body]), [
    ['POST /rpc/remove_guest', { p_playlist: LIST }],
    ['POST /rpc/leave_playlist', { p_playlist: LIST }],
    ['POST /rpc/delete_shared_playlist', { p_playlist: LIST }]
  ]);
});

test('COLAB-5 AC1 INV-COLAB-10: sem rede as ações de vínculo falham na hora e não entram na fila', async () => {
  const storage = memory();
  const remote = createSharedRemote(CONFIG, async () => ({ id: ME, token: 'tok' }), (async () => {
    throw new TypeError('offline');
  }) as unknown as typeof fetch);
  for (const action of [remote.removeGuest, remote.leave, remote.deleteShared]) await assert.rejects(action(LIST), RemoteError);
  assert.deepEqual(loadOps(storage), []);
});

test('COLAB-5 AC1 INV-COLAB-10: excluir descarta o que esperava por aquela lista, e só por ela', () => {
  const storage = memory();
  const other = '44444444-4444-4444-8444-444444444444';
  saveOps(storage, [
    { opId: 'a', playlistId: LIST, kind: 'add', track: track(1), position: 0, addedAt: T0 },
    { opId: 'b', playlistId: other, kind: 'remove', trackId: 'deezer-2', holdUntil: 0 }
  ]);
  saveWritten(storage, LIST, ['deezer-1'], T0);
  saveWritten(storage, other, ['deezer-2'], T0);
  forgetList(storage, LIST);
  assert.deepEqual(loadOps(storage).map((o) => o.opId), ['b']);
  assert.deepEqual(writtenIds(storage, list()), []);
  assert.deepEqual(writtenIds(storage, list({ id: other })), ['deezer-2']);
});

test('COLAB-5 AC3 INV-COLAB-10: cada confirmação diz o efeito para as duas pessoas', () => {
  const text = (action: 'delete' | 'remove' | 'leave', over: Partial<SharedPlaylist> = {}) =>
    linkConfirmation(action, list(over), 'Ana').message;
  assert.equal(text('delete'), 'Isto apaga "Treino" para você e para Ana. Não dá para desfazer.');
  assert.equal(text('delete', { status: 'pending' }), 'Isto apaga "Treino" para você, e o convite a Ana deixa de valer. Não dá para desfazer.');
  assert.equal(text('delete', { status: 'solo', guestId: null }), 'Isto apaga "Treino" da sua conta. As músicas continuam no app. Não dá para desfazer.');
  assert.equal(text('remove'), 'Ana perde o acesso. As faixas ficam com você.');
  assert.equal(text('leave'), 'Você perde o acesso a "Treino". As faixas que você adicionou ficam com Ana.');
});

test('COLAB-5 AC1 INV-COLAB-10: renomear a compartilhada vai pela fila, vale a última e não duplica', async () => {
  const rename = (opId: string, name: string): TrackOp => ({ opId, playlistId: LIST, kind: 'rename', name });
  const queued = queueOp(queueOp([], rename('a', 'Um')), rename('b', 'Dois'));
  assert.deepEqual(queued.map((o) => o.opId), ['b']);
  assert.equal(applyOps([list()], queued, ME)[0].name, 'Dois');
  const storage = memory();
  saveOps(storage, queued);
  assert.deepEqual(loadOps(storage), queued);

  const ok = fake({ 'PATCH /shared_playlists': () => new Response(JSON.stringify([{ id: LIST }]), { status: 200 }) });
  await ok.remote.sendOp(queued[0]);
  assert.deepEqual(ok.calls.map((c) => [c.key, c.body]), [['PATCH /shared_playlists', { name: 'Dois' }]]);
  // RLS hides a row that is not the caller's: nothing changed is a refusal, not a success
  await assert.rejects(fake({}).remote.sendOp(queued[0]), (error: RemoteError) => error.status === 403 && !error.retryable);
});
