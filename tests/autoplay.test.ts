import assert from 'node:assert/strict';
import test from 'node:test';
import type { Track } from '../src/types/music';
import { filterFreshAutoplayTracks, readAutoplay, saveAutoplay } from '../src/utils/autoplay';

const track = (id: string, title: string, artist = 'Artista'): Track => ({
  id,
  title,
  artist,
  album: 'Álbum',
  duration: 200,
  coverUrl: '',
  style: 'Pop',
  categoryId: 'web',
  sources: { localUrl: '' }
});

test('readAutoplay ativa por padrão e persiste preferência booleana', () => {
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    }
  };
  assert.equal(readAutoplay(storage), true);
  saveAutoplay(storage, false);
  assert.equal(readAutoplay(storage), false);
  saveAutoplay(storage, true);
  assert.equal(readAutoplay(storage), true);
  assert.equal(readAutoplay({ getItem: () => 'invalido{' }), true);
});

test('filterFreshAutoplayTracks remove semente, faixas repetidas na fila e duplicatas por título+artista', () => {
  const seed = track('deezer-1', 'Semente', 'Legião');
  const existing = [seed, track('deezer-2', 'Na Fila', 'Legião')];
  const incoming = [
    track('deezer-1', 'Semente', 'Legião'),
    track('deezer-99', ' na fila ', 'LEGIÃO'),
    track('deezer-3', 'Tempo Perdido', 'Legião'),
    track('deezer-3', 'Tempo Perdido', 'Legião'),
    track('deezer-4', 'Eduardo e Mônica', 'Legião')
  ];

  const fresh = filterFreshAutoplayTracks(existing, incoming, seed, 10);
  assert.deepEqual(fresh.map((t) => t.id), ['deezer-3', 'deezer-4']);
});
