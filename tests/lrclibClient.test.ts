import assert from 'node:assert/strict';
import test from 'node:test';
import { clearLyricsCache, fetchSyncedLyrics, pickBestLyricsResult } from '../src/utils/lrclibClient';

test('pickBestLyricsResult prefere letras sincronizadas e duração mais próxima', () => {
  const picked = pickBestLyricsResult(
    [
      { duration: 300, plainLyrics: 'Apenas texto\nLinha 2' },
      { duration: 120, syncedLyrics: '[00:01.00]Versão curta' },
      { duration: 215, syncedLyrics: '[00:01.00]Versão exata\n[00:04.00]Segunda linha' }
    ],
    214
  );

  assert.ok(picked);
  assert.equal(picked.syncedLines[0].text, 'Versão exata');
  assert.equal(picked.syncedLines.length, 2);
});

test('fetchSyncedLyrics consulta /api/get com artist_name, track_name e duration, repete em 503 e guarda em cache', async () => {
  clearLyricsCache();
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  let attempt = 0;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    attempt += 1;
    if (attempt === 1) {
      return new Response('unavailable', { status: 503 });
    }
    return new Response(
      JSON.stringify({
        duration: 182,
        syncedLyrics: '[00:02.00]Linha sincronizada'
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const first = await fetchSyncedLyrics('Queen', 'Don’t Stop Me Now', 182);
    assert.equal(first.syncedLines[0]?.text, 'Linha sincronizada');
    assert.equal(calls.length, 2);
    assert.match(calls[0], /\/api\/get\?artist_name=Queen&track_name=Don%E2%80%99t%20Stop%20Me%20Now&duration=182/);

    // Second call hits memory cache (no extra fetch)
    const second = await fetchSyncedLyrics('Queen', 'Don’t Stop Me Now', 182);
    assert.equal(second.syncedLines[0]?.text, 'Linha sincronizada');
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
    clearLyricsCache();
  }
});

test('fetchSyncedLyrics cai para /api/search quando /api/get responde 404 e não guarda erro de rede no cache', async () => {
  clearLyricsCache();
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  let failNetwork = true;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (failNetwork) {
      throw new Error('offline');
    }
    if (url.includes('/api/get')) {
      return new Response('not found', { status: 404 });
    }
    return new Response(
      JSON.stringify([
        { duration: 240, syncedLyrics: '[00:05.00]Busca por duração' },
        { duration: 180, syncedLyrics: '[00:03.00]Outro tempo' }
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const failed = await fetchSyncedLyrics('Artista', 'Faixa Teste', 241);
    assert.equal(failed.syncedLines.length, 0);

    // After transient failure, next call retries instead of reading cached empty result
    failNetwork = false;
    const recovered = await fetchSyncedLyrics('Artista', 'Faixa Teste', 241);
    assert.equal(recovered.syncedLines[0]?.text, 'Busca por duração');
    assert.ok(calls.some((u) => u.includes('/api/search?q=')));
  } finally {
    globalThis.fetch = originalFetch;
    clearLyricsCache();
  }
});
