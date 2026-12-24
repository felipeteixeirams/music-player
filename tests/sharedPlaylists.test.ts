// COLAB-3: convidar, aceitar e recusar. Regras puras e chamadas REST (INV-COLAB-05, 08 e 09).
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collaborativeCount,
  inviteProblem,
  mergeCopies,
  movedCopies,
  safePlaylistName,
  partnerLabel,
  sanitizeSharedTrack,
  safePerson,
  wasInvited,
  type SharedPlaylist
} from '../src/utils/sharedPlaylists';
import { noticeBody } from '../src/utils/notifications';
import { createSharedRemote } from '../src/utils/sharedPlaylistsRemote';
import { RemoteError } from '../src/utils/supabaseRest';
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
