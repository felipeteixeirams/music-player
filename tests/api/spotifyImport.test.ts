import assert from 'node:assert/strict';
import test from 'node:test';
import {
  matchSpotifyTracksToCatalog,
  parseSpotifyEmbedHtml,
  parseSpotifyPlaylistId,
  spotifyImportEndpoint
} from '../../api/_spotifyImport';

test('parseSpotifyPlaylistId extrai o id de links públicos e URIs do Spotify', () => {
  assert.equal(parseSpotifyPlaylistId('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=12345'), '37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(
    parseSpotifyPlaylistId('https://open.spotify.com/playlist/1XagkV8jd0drVXs7yrcHDf?si=cApgbr_iSfeZlI9lXNVu7w&utm_source=copy-link&pi=7Tg1XUjxRZOr8'),
    '1XagkV8jd0drVXs7yrcHDf'
  );
  assert.equal(parseSpotifyPlaylistId('https://open.spotify.com/intl-pt/playlist/1XagkV8jd0drVXs7yrcHDf'), '1XagkV8jd0drVXs7yrcHDf');
  assert.equal(parseSpotifyPlaylistId('https://open.spotify.com/embed/playlist/abc123XYZ00'), 'abc123XYZ00');
  assert.equal(parseSpotifyPlaylistId('spotify:playlist:myplaylistid99'), 'myplaylistid99');
  assert.equal(parseSpotifyPlaylistId('https://google.com/playlist/123'), null);
  assert.equal(parseSpotifyPlaylistId(''), null);
});

test('parseSpotifyEmbedHtml extrai título, capa e faixas do __NEXT_DATA__ do embed e ignora episódios', () => {
  const payload = {
    props: {
      pageProps: {
        state: {
          data: {
            entity: {
              name: 'For 10/10',
              title: 'For 10/10',
              coverArt: { sources: [{ url: 'https://image-cdn-ak.spotifycdn.com/image/cover1' }] },
              trackList: [
                { title: 'Um Minuto Para O Fim Do Mundo', subtitle: 'CPM 22', duration: 198000, entityType: 'track' },
                { title: 'I Don’t Wanna Live Forever', subtitle: 'ZAYN,\u00a0Taylor Swift', duration: 247160, entityType: 'track' },
                { title: 'Episódio Falado', subtitle: 'Podcast Qualquer', duration: 900000, entityType: 'episode' }
              ]
            }
          }
        }
      }
    }
  };
  const html = `<html><head></head><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(payload)}</script></body></html>`;
  const parsed = parseSpotifyEmbedHtml(html, '1XagkV8jd0drVXs7yrcHDf');

  assert.equal(parsed.title, 'For 10/10');
  assert.equal(parsed.coverUrl, 'https://image-cdn-ak.spotifycdn.com/image/cover1');
  assert.equal(parsed.tracks.length, 2);
  assert.deepEqual(parsed.tracks[0], { title: 'Um Minuto Para O Fim Do Mundo', artist: 'CPM 22', durationMs: 198000 });
  assert.deepEqual(parsed.tracks[1], { title: 'I Don’t Wanna Live Forever', artist: 'ZAYN, Taylor Swift', durationMs: 247160 });
  assert.equal(parsed.truncated, false);
});

test('matchSpotifyTracksToCatalog mapeia faixas encontradas, desduplica e separa não encontradas', async () => {
  const fakeFetch = (async (url: string) => {
    const u = String(url);
    if (u.includes('api.deezer.com/search')) {
      const q = new URL(u).searchParams.get('q') ?? '';
      if (q.includes('CPM 22')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 4704278,
                title: 'Um Minuto Para O Fim Do Mundo',
                duration: 198,
                preview: 'https://cdns-preview.dzcdn.net/1.mp3',
                artist: { name: 'CPM 22' },
                album: { title: 'Felicidade Instantânea', cover_medium: 'https://e-cdns-images.dzcdn.net/images/cover/1/250x250.jpg' }
              }
            ],
            total: 1
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ data: [], total: 0 }), { status: 200 });
    }
    if (u.includes('itunes.apple.com/search')) {
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;

  const res = await matchSpotifyTracksToCatalog(
    [
      { title: 'Um Minuto Para O Fim Do Mundo', artist: 'CPM 22', durationMs: 198000 },
      { title: 'Música Inexistente', artist: 'Artista Fantasma', durationMs: 180000 }
    ],
    'Minha Lista',
    undefined,
    fakeFetch
  );

  assert.equal(res.matched.length, 1);
  assert.equal(res.matched[0].id, 'deezer-4704278');
  assert.equal(res.unmatched.length, 1);
  assert.equal(res.unmatched[0].title, 'Música Inexistente');
});

test('spotifyImportEndpoint valida entrada inválida e retorna 400', async () => {
  const badUrl = await spotifyImportEndpoint({ action: 'read', url: 'https://example.com/nope' });
  assert.equal(badUrl.status, 400);

  const emptyBatch = await spotifyImportEndpoint({ action: 'match', items: [] });
  assert.equal(emptyBatch.status, 400);
});
