import assert from 'node:assert/strict';
import test from 'node:test';
import { playlistSuggestionsEndpoint, sampleSeedTracks } from '../../api/_playlistSuggestions.js';
import type { Track } from '../../src/types/music';
import { addTrackToPlaylist, type Playlist } from '../../src/utils/playlists.js';

function createDeezerSearchStub(): typeof fetch {
  return async (input) => {
    const url = String(input);
    if (url.includes('/search/album') || url.includes('/search/playlist') || url.includes('apple.com')) {
      return new Response(JSON.stringify({ data: [], results: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }

    if (url.includes('/search/artist')) {
      return new Response(
        JSON.stringify({
          data: [{ id: 55, name: 'Legião Urbana', picture_medium: 'https://cdn.example/a.jpg', nb_fan: 50000 }]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    if (url.includes('/artist/55/radio')) {
      return new Response(
        JSON.stringify({
          data: [
            {
              id: 201,
              title: 'Pais e Filhos',
              artist: { name: 'Legião Urbana' },
              album: { title: 'As Quatro Estações' },
              duration: 306,
              preview: 'https://cdns-preview-d.dzcdn.net/201.mp3'
            },
            {
              id: 202,
              title: 'Eduardo e Mônica',
              artist: { name: 'Legião Urbana' },
              album: { title: 'Dois' },
              duration: 270,
              preview: 'https://cdns-preview-d.dzcdn.net/202.mp3'
            },
            {
              id: 203,
              title: 'Exagerado',
              artist: { name: 'Cazuza' },
              album: { title: 'Exagerado' },
              duration: 220,
              preview: 'https://cdns-preview-d.dzcdn.net/203.mp3'
            },
            {
              id: 204,
              title: 'Flores',
              artist: { name: 'Titãs' },
              album: { title: 'Õ Blésq Blom' },
              duration: 210,
              preview: 'https://cdns-preview-d.dzcdn.net/204.mp3'
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    if (url.includes('/playlist/')) {
      return new Response(
        JSON.stringify({
          data: [
            {
              id: 301,
              title: 'Hit Popular Um',
              artist: { name: 'Estrela Pop' },
              album: { title: 'Sucessos' },
              duration: 195,
              preview: 'https://cdns-preview-d.dzcdn.net/301.mp3'
            },
            {
              id: 302,
              title: 'Hit Popular Dois',
              artist: { name: 'Banda Famosa' },
              album: { title: 'Top Brasil' },
              duration: 205,
              preview: 'https://cdns-preview-d.dzcdn.net/302.mp3'
            }
          ],
          total: 2
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    const q = decodeURIComponent(new URL(url).searchParams.get('q') ?? '');
    if (q.includes('Sem Prévia')) {
      return new Response(
        JSON.stringify({
          data: [
            {
              id: 401,
              title: 'Sem Prévia',
              artist: { name: 'Artista A' },
              album: { title: 'Disco' },
              duration: 180
            },
            {
              id: 402,
              title: 'Com Prévia',
              artist: { name: 'Artista B' },
              album: { title: 'Disco' },
              duration: 185,
              preview: 'https://cdns-preview-d.dzcdn.net/402.mp3'
            }
          ],
          total: 2
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        data: [
          {
            id: 500 + q.length,
            title: q,
            artist: { name: 'Artista Sugerido' },
            album: { title: 'Álbum' },
            duration: 210,
            preview: 'https://cdns-preview-d.dzcdn.net/500.mp3'
          }
        ],
        total: 1
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };
}

test('usa motor híbrido e exclui faixas já presentes na playlist ou em exclude', async () => {
  const res = await playlistSuggestionsEndpoint(
    {
      mode: 'suggestions',
      playlistTracks: [{ id: 'deezer-201', title: 'Pais e Filhos', artist: 'Legião Urbana' }],
      exclude: [{ id: 'deezer-203', title: 'Exagerado', artist: 'Cazuza' }],
      targetCount: 6
    },
    {
      fetchImpl: createDeezerSearchStub(),
      generateCandidates: async () => [
        // Already in playlist (same title + artist even with different ID)
        { artist: 'Legião Urbana', title: 'Pais e Filhos', searchQuery: 'Pais e Filhos' },
        // Candidate resolved via Deezer radio / catalog
        { artist: 'Artista B', title: 'Com Prévia', searchQuery: 'Sem Prévia' }
      ]
    }
  );

  assert.equal(res.status, 200);
  if ('tracks' in res.body) {
    assert.equal(res.body.source, 'playlist');
    assert.equal(res.body.engine, 'hybrid');
    assert.ok(res.body.tracks.every((t) => t.id !== 'deezer-201' && t.id !== 'deezer-203'));
    // Prioritized track with previewUrl over track without previewUrl
    assert.ok(res.body.tracks.some((t) => t.id === 'deezer-402' && t.sources.previewUrl));
  }
});

test('playlist vazia usa histórico/favoritas do usuário quando disponível e músicas populares se tudo estiver vazio', async () => {
  const withHistory = await playlistSuggestionsEndpoint(
    {
      mode: 'suggestions',
      playlistTracks: [],
      fallbackSeedTracks: [{ id: 'deezer-201', title: 'Pais e Filhos', artist: 'Legião Urbana' }],
      targetCount: 6
    },
    {
      fetchImpl: createDeezerSearchStub(),
      generateCandidates: async () => []
    }
  );
  assert.equal(withHistory.status, 200);
  if ('tracks' in withHistory.body) {
    assert.equal(withHistory.body.source, 'history');
    assert.ok(withHistory.body.tracks.length > 0);
  }

  const allEmpty = await playlistSuggestionsEndpoint(
    {
      mode: 'suggestions',
      playlistTracks: [],
      fallbackSeedTracks: [],
      targetCount: 6
    },
    {
      fetchImpl: createDeezerSearchStub(),
      generateCandidates: async () => []
    }
  );
  assert.equal(allEmpty.status, 200);
  if ('tracks' in allEmpty.body) {
    assert.equal(allEmpty.body.source, 'popular');
    assert.ok(allEmpty.body.tracks.some((t) => t.id === 'deezer-301'));
  }
});

test('sampleSeedTracks distribui a amostra ao longo de playlists grandes', () => {
  const big = Array.from({ length: 100 }, (_, i) => ({ title: `Faixa ${i}`, artist: `Artista ${i}` }));
  const sample = sampleSeedTracks(big, 10);
  assert.equal(sample.length, 10);
  assert.equal(sample[0].title, 'Faixa 0');
  assert.equal(sample[9].title, 'Faixa 99');
});

test('addTrackToPlaylist adiciona a música sugerida ao final da playlist aberta sem duplicar', () => {
  const t1: Track = {
    id: 'deezer-1',
    title: 'Faixa 1',
    artist: 'Artista 1',
    album: 'Álbum',
    duration: 180,
    coverUrl: 'https://cdn.example/1.jpg',
    style: 'Pop',
    categoryId: 'web',
    sources: { localUrl: '' }
  };
  const t2: Track = { ...t1, id: 'deezer-2', title: 'Faixa 2' };

  const playlists: Playlist[] = [{ id: 'p1', name: 'Minha', createdAt: 1, tracks: [t1] }];
  const afterAdd = addTrackToPlaylist(playlists, 'p1', t2);
  assert.deepEqual(afterAdd[0].tracks.map((t) => t.id), ['deezer-1', 'deezer-2']);

  const afterDup = addTrackToPlaylist(afterAdd, 'p1', t2);
  assert.deepEqual(afterDup[0].tracks.map((t) => t.id), ['deezer-1', 'deezer-2']);
});
