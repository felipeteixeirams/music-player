import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
  AVATARS,
  MAX_PHOTO_CHARS,
  compressPhoto,
  cropSquare,
  formatName,
  imageKind,
  imageProblem,
  isAllowedPhoto,
  isProfileComplete,
  maxZoom,
  nameProblem,
  normalizeName
} from '../src/utils/profile';
import { fetchProfile, saveProfile } from '../src/utils/profileRemote';

const CONFIG = { url: 'https://projeto.supabase.co', key: 'anon' };
const USER = { id: '00000000-0000-0000-0000-00000000000a', token: 'jwt-da-pessoa' };

test('COLAB-2 AC1: o nome de exibição tem de 1 a 40 caracteres (contados como no banco), sem espaços nas pontas', () => {
  assert.equal(normalizeName('  Bruno  '), 'Bruno');
  assert.equal(nameProblem('Bruno'), null);
  assert.equal(nameProblem('😀'.repeat(40)), null);
  assert.match(nameProblem('')!, /nome/i);
  assert.match(nameProblem('    ')!, /nome/i);
  assert.match(nameProblem('a'.repeat(41))!, /40/);
  assert.match(nameProblem('😀'.repeat(41))!, /40/);
  assert.match(nameProblem('Bru\nno')!, /caractere/i);
});

test('COLAB-2 AC1 R-5 INV-PROF-01: caracteres invisíveis ou de direção são recusados, e acentos e emojis passam', () => {
  for (const code of [
    0x00ad, 0x034f, 0x061c, 0x115f, 0x1160, 0x180e, 0x200b, 0x200c, 0x200e, 0x200f, 0x202a, 0x202e, 0x2060, 0x2064,
    0x2066, 0x2069, 0x2800, 0x3164, 0xfeff, 0xffa0, 0xe0041
  ]) {
    assert.match(nameProblem(`Bru${String.fromCodePoint(code)}no`) ?? '', /caractere/i, code.toString(16));
  }
  // The joiner only belongs between emojis (or letters of scripts that use it), never to split a name that looks the same
  for (const name of ['Bru\u200Dno', 'Jo\u200Dão', '\u200DAna', 'Ana\u200D', '👨\u200D\u200D👩', '👨 \u200D👩', '\u200D']) {
    assert.ok(nameProblem(name), JSON.stringify(name));
  }
  for (const name of ['\uFE0F', '\u0301', '\u00A0\u2003', '\uFE0F \u0301']) assert.ok(nameProblem(name), JSON.stringify(name));
  for (const name of ['João Ávila', 'Jose\u0301', '👨‍👩‍👧', '🏳️‍🌈', '👩🏽‍⚕️', '❤️', '🏴\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}', 'क्\u200Dष', '김민지']) {
    assert.equal(nameProblem(name), null, JSON.stringify(name));
  }
});

test('COLAB-2 AC2: o código de 4 dígitos vai junto do nome', () => {
  assert.equal(formatName('Bruno', '4821'), 'Bruno #4821');
  assert.equal(formatName('Ana', '0007'), 'Ana #0007');
});

test('COLAB-2 AC3: o corte é sempre um quadrado dentro da imagem, do centro por padrão', () => {
  assert.deepEqual(cropSquare({ width: 800, height: 600 }, 1, 0, 0), { x: 100, y: 0, side: 600 });
  assert.deepEqual(cropSquare({ width: 600, height: 800 }, 1, 0, -1), { x: 0, y: 0, side: 600 });
  assert.deepEqual(cropSquare({ width: 800, height: 600 }, 1, 1, 0), { x: 200, y: 0, side: 600 });
  const zoomed = cropSquare({ width: 800, height: 600 }, 2, 5, -5);
  assert.deepEqual(zoomed, { x: 500, y: 0, side: 300 });
  // The zoom never takes the crop below 200 pixels of the original
  assert.equal(maxZoom(800, 600), 3);
  assert.equal(maxZoom(200, 200), 1);
  assert.equal(cropSquare({ width: 800, height: 600 }, 50, 0, 0).side, 200);
});

test('COLAB-2 AC3: a foto é comprimida até caber no limite; se nem a menor qualidade cabe, não grava', () => {
  const tried: number[] = [];
  const sized = compressPhoto((quality) => {
    tried.push(quality);
    return 'x'.repeat(quality > 0.6 ? MAX_PHOTO_CHARS + 1 : 10);
  });
  assert.equal(sized, 'x'.repeat(10));
  assert.deepEqual(tried, [...tried].sort((a, b) => b - a), 'da melhor qualidade para a pior');
  assert.equal(compressPhoto(() => 'x'.repeat(MAX_PHOTO_CHARS + 1)), null);
});

test('COLAB-2 AC4: só JPEG, PNG e WebP (pelo conteúdo, não pela extensão), com pelo menos 200 px de lado', () => {
  const bytes = (...values: number[]) => new Uint8Array([...values, ...new Array(12).fill(0)].slice(0, 12));
  const ascii = (text: string) => new TextEncoder().encode(text.padEnd(12, ' '));
  assert.equal(imageKind(bytes(0xff, 0xd8, 0xff, 0xe0)), 'jpeg');
  assert.equal(imageKind(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), 'png');
  assert.equal(imageKind(ascii('RIFF1234WEBP')), 'webp');
  assert.equal(imageKind(ascii('GIF89a')), null);
  assert.equal(imageKind(ascii('<svg xmlns=')), null);
  assert.equal(imageKind(ascii('RIFF1234WAVE')), null);

  assert.match(imageProblem(null, 800, 800)!, /JPEG, PNG ou WebP/);
  assert.match(imageProblem('png', 199, 800)!, /200/);
  assert.match(imageProblem('jpeg', 800, 199)!, /200/);
  assert.equal(imageProblem('webp', 200, 200), null);
});

test('COLAB-2 AC5: os avatares Open Peeps estão no repositório, com o texto da licença CC0', () => {
  assert.ok(AVATARS.length >= 12);
  assert.deepEqual(
    AVATARS.map((path) => path.split('/').pop()).sort(),
    readdirSync('public/avatars/open-peeps').sort(),
    'a lista do app e a pasta têm os mesmos arquivos'
  );
  for (const path of AVATARS) {
    assert.ok(existsSync(`public${path}`), path);
    assert.ok(isAllowedPhoto(path), path);
    const svg = readFileSync(`public${path}`, 'utf8');
    assert.doesNotMatch(svg, /<script|<image|<foreignObject|\son\w+=/i, path);
  }
  const license = readFileSync('public/avatars/LICENSE-open-peeps.txt', 'utf8');
  assert.match(license, /Open Peeps/);
  assert.match(license, /Pablo Stanley/);
  assert.match(license, /CC0 1\.0/);
});

test('COLAB-2 AC6: sem foto escolhida o perfil não é completo (a imagem genérica não conta)', () => {
  const base = { userId: USER.id, name: 'Bruno', code: '4821' };
  assert.equal(isProfileComplete(null), false);
  assert.equal(isProfileComplete({ ...base, photo: null }), false);
  assert.equal(isProfileComplete({ ...base, name: ' ', photo: AVATARS[0] }), false);
  assert.equal(isProfileComplete({ ...base, photo: AVATARS[0] }), true);
});

test('COLAB-2 AC3 INV-PROF-03: a foto é um avatar do app ou um JPEG embutido, nunca um endereço nem SVG enviado', () => {
  assert.ok(isAllowedPhoto('data:image/jpeg;base64,/9j/4AAQSkZJRg=='));
  for (const value of [
    'https://exemplo.test/foto.jpg',
    '//exemplo.test/foto.jpg',
    '/avatars/open-peeps/../../icon.svg',
    '/avatars/open-peeps/peep-99.svg',
    'data:image/svg+xml;base64,PHN2Zz4=',
    'data:image/jpeg;base64,PHN2Zz4=',
    `data:image/jpeg;base64,/9j/${'A'.repeat(MAX_PHOTO_CHARS)}`,
    ''
  ]) {
    assert.equal(isAllowedPhoto(value), false, value.slice(0, 60));
  }
});

/** Records the calls and answers them in order. */
function rest(...answers: { status: number; body?: unknown }[]) {
  const calls: { method: string; url: string; headers: Record<string, string>; body: unknown }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    calls.push({
      method: init.method ?? 'GET',
      url,
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(String(init.body)) : undefined
    });
    const answer = answers.shift() ?? { status: 200, body: [] };
    return new Response(JSON.stringify(answer.body ?? []), { status: answer.status });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const ROW = { user_id: USER.id, display_name: 'Bruno', code: '4821', photo: null };

test('COLAB-2 AC7 INV-PROF-01: o app lê do perfil só id, nome, código e foto, com o token da pessoa', async () => {
  const { fetchImpl, calls } = rest({ status: 200, body: [ROW] });
  assert.deepEqual(await fetchProfile(CONFIG, USER, fetchImpl), { userId: USER.id, name: 'Bruno', code: '4821', photo: null });
  const url = new URL(calls[0].url);
  assert.equal(url.pathname, '/rest/v1/profiles');
  assert.equal(url.searchParams.get('select'), 'user_id,display_name,code,photo');
  assert.equal(url.searchParams.get('user_id'), `eq.${USER.id}`);
  assert.equal(calls[0].headers.Authorization, `Bearer ${USER.token}`);
  assert.equal(await fetchProfile(CONFIG, USER, rest({ status: 200, body: [] }).fetchImpl), null);
});

test('COLAB-2 AC2 INV-PROF-02: gravar o perfil nunca envia o código; cria a linha só quando ainda não existe', async () => {
  const update = rest({ status: 200, body: [ROW] });
  await saveProfile(CONFIG, USER, { name: ' Bruno ', photo: null }, update.fetchImpl);
  assert.deepEqual(update.calls.map((c) => c.method), ['PATCH']);
  assert.deepEqual(update.calls[0].body, { display_name: 'Bruno', photo: null });

  const create = rest({ status: 200, body: [] }, { status: 201, body: [ROW] });
  const saved = await saveProfile(CONFIG, USER, { name: 'Bruno', photo: AVATARS[0] }, create.fetchImpl);
  assert.equal(saved.code, '4821');
  assert.deepEqual(create.calls.map((c) => c.method), ['PATCH', 'POST']);
  assert.deepEqual(create.calls[1].body, [{ user_id: USER.id, display_name: 'Bruno', photo: AVATARS[0] }]);
  assert.ok(!create.calls.some((c) => JSON.stringify(c.body).includes('code')));
});

test('COLAB-2 AC1: o app não envia nome ou foto inválidos ao banco', async () => {
  const { fetchImpl, calls } = rest();
  await assert.rejects(saveProfile(CONFIG, USER, { name: '  ', photo: null }, fetchImpl));
  await assert.rejects(saveProfile(CONFIG, USER, { name: 'Bruno', photo: 'https://exemplo.test/a.jpg' }, fetchImpl));
  assert.equal(calls.length, 0);
});
