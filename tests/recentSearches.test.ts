import assert from 'node:assert/strict';
import test from 'node:test';
import { scopedStorage, type KeyValueStorage } from '../src/utils/scopedStorage';
import {
  addRecent,
  createSearchCache,
  discardLegacyTerms,
  loadRecent,
  orderSuggestions,
  removeRecent,
  saveRecent,
  type RecentItem,
  type SearchFetchers
} from '../src/utils/recentSearches';

function memory(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

const artist = (id: string, name = `Artista ${id}`): RecentItem => ({ type: 'artist', data: { id, name, pictureUrl: '', fans: 0 } });
const album = (id: string, title: string): RecentItem => ({ type: 'album', data: { id, title, coverUrl: '', year: 0, artist: 'X' } });

test('AC6 INV-SEARCH-06: as recentes guardam até 10 itens, sem repetir, o mais novo em cima, e cada um pode sair', () => {
  let list: RecentItem[] = [];
  for (let i = 1; i <= 12; i += 1) list = addRecent(list, artist(String(i)));
  assert.equal(list.length, 10);
  assert.equal(list[0].data.id, '12');
  list = addRecent(list, artist('5'));
  assert.equal(list.length, 10);
  assert.deepEqual(list.slice(0, 2).map((item) => item.data.id), ['5', '12']);
  // The same id of another kind is another item
  assert.equal(addRecent(list, album('5', 'Álbum'))[1].data.id, '5');
  assert.equal(removeRecent(list, artist('5')).some((item) => item.data.id === '5'), false);
});

test('AC6 INV-SEARCH-06: as recentes ficam separadas por conta no aparelho e os termos antigos são descartados', () => {
  const backing = memory();
  const ana = scopedStorage('ana', backing);
  const bia = scopedStorage('bia', backing);
  saveRecent(ana, [artist('1')]);
  assert.deepEqual(loadRecent(ana).map((item) => item.data.id), ['1']);
  assert.deepEqual(loadRecent(bia), []);
  saveRecent(ana, []);
  assert.deepEqual(loadRecent(ana), []);

  backing.setItem('aurastream_recent_searches', '["rock"]');
  discardLegacyTerms(backing);
  assert.equal(backing.getItem('aurastream_recent_searches'), null);
  // Rubbish in the store is an empty list, not an error
  ana.setItem('aurastream_recent_items', '{"nada":1}');
  assert.deepEqual(loadRecent(ana), []);
  ana.setItem('aurastream_recent_items', '[null,{"type":"x"}]');
  assert.deepEqual(loadRecent(ana), []);
});

test('AC2 INV-SEARCH-02: os artistas vêm primeiro e, depois, o nome que casa melhor', () => {
  const list = orderSuggestions('Zén', {
    tracks: [{ id: 't1', title: 'Outra coisa' } as never, { id: 't2', title: 'Zen' } as never],
    albums: [{ id: 'a1', title: 'Meu zen', coverUrl: '', year: 0, artist: '' }, { id: 'p1', title: 'Zen total', coverUrl: '', year: 0, artist: '', kind: 'playlist' }],
    artists: [{ id: '9', name: 'Ninguém', pictureUrl: '', fans: 0 }],
    podcasts: [{ id: 's1', title: 'Despertar', author: '', coverUrl: '' }]
  });
  assert.deepEqual(list.map((item) => item.data.id), ['9', 't2', 'p1', 'a1', 't1', 's1']);
  assert.deepEqual(list.map((item) => item.type), ['artist', 'track', 'playlist', 'album', 'track', 'podcast']);
});

function fetchers(log: string[], fail: { page?: boolean } = {}): SearchFetchers {
  return {
    page: async (query) => {
      log.push(`page:${query}`);
      if (fail.page) throw new Error('falhou');
      return { tracks: [], total: 0, nextIndex: null, albums: [] };
    },
    artists: async (query) => { log.push(`artists:${query}`); return []; },
    podcasts: async (query) => { log.push(`podcasts:${query}`); return []; }
  };
}

test('AC3 INV-SEARCH-03: o mesmo texto não repete o pedido; um pedido que falhou ou foi cancelado pode ser refeito', async () => {
  const log: string[] = [];
  const fail = { page: false };
  const cache = createSearchCache(fetchers(log, fail));
  await cache.get('abba').all;
  await cache.get('abba').all;
  assert.equal(log.length, 3);
  assert.ok(cache.get('abba').results);

  fail.page = true;
  await assert.rejects(cache.get('queen').all);
  fail.page = false;
  await cache.get('queen').all;
  assert.equal(log.filter((line) => line === 'page:queen').length, 2);

  const old = cache.get('velho');
  cache.cancel('velho');
  assert.equal(old.signal.aborted, true);
  assert.notEqual(cache.get('velho'), old);

  // A search that was submitted is kept when the typed text changes
  const kept = cache.get('enter');
  cache.pin('enter');
  cache.cancel('enter');
  assert.equal(kept.signal.aborted, false);
});
