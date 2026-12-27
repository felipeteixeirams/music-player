import { expect, type Page, type Route } from '@playwright/test';
import { STORAGE_KEY, testUser } from './supabaseMock';

/** A 1x1 cover, inline, so no test reaches for the network. */
const COVER = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="%23e8344b"/></svg>';

export interface FakeTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  coverUrl: string;
  style: string;
  categoryId: string;
  sources: { localUrl: string; previewUrl?: string };
}

export function track(id: number, title: string, artist: string, album = 'Álbum de Teste'): FakeTrack {
  return {
    id: `deezer-${id}`,
    title,
    artist,
    album,
    duration: 180,
    coverUrl: COVER,
    style: 'Teste',
    categoryId: 'web',
    sources: { localUrl: '' }
  };
}

const page = (tracks: FakeTrack[], total = tracks.length, nextIndex: number | null = null) => ({ tracks, total, nextIndex });

const topTrack = (n: number) => track(1000 + n, `Mais Tocada ${String(n).padStart(2, '0')}`, 'Artista Teste');
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => topTrack(from + i));

/**
 * The artist 1783 with 45 most played tracks in pages of 20, as the server sends them (ARTISTA-1). The second page
 * repeats the last track of the first one. Call it after `stubApi` (the later route wins). `failOnce` is the index of a
 * page that fails the first time it is asked. Returns the indexes asked, in order.
 */
export async function pagedArtistTop(target: Page, options: { failOnce?: number } = {}): Promise<number[]> {
  const pages: Record<number, { tracks: FakeTrack[]; nextIndex: number | null }> = {
    0: { tracks: range(1, 20), nextIndex: 20 },
    20: { tracks: range(20, 39), nextIndex: 40 },
    40: { tracks: range(40, 45), nextIndex: null }
  };
  const asked: number[] = [];
  let failures = options.failOnce === undefined ? 0 : 1;
  await target.route(
    (url) => url.pathname === '/api/search' && url.searchParams.get('artist') === '1783',
    (route) => {
      const index = Number(new URL(route.request().url()).searchParams.get('index') ?? 0);
      asked.push(index);
      if (index === options.failOnce && failures > 0) {
        failures -= 1;
        return route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"falha"}' });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          artist: { id: '1783', name: 'Artista Teste', pictureUrl: COVER, fans: 1234567 },
          albums: [{ id: '777', title: 'Álbum Teste', coverUrl: COVER, year: 2001, artist: 'Artista Teste' }],
          related: [{ id: '2222', name: 'Artista Parecido', pictureUrl: COVER, fans: 10 }],
          top: page(pages[index].tracks, 45, pages[index].nextIndex)
        })
      });
    }
  );
  return asked;
}

/** Top Hits has 6 tracks served in two pages of 3, to exercise pagination; the other collections have 3. */
export const TOP_HITS = [
  track(1, 'Primeira Faixa', 'Artista Um'),
  track(2, 'Segunda Faixa', 'Artista Um'),
  track(3, 'Terceira Faixa', 'Artista Dois', 'Outro Álbum'),
  track(4, 'Quarta Faixa', 'Artista Dois', 'Outro Álbum'),
  track(5, 'Quinta Faixa', 'Artista Três'),
  track(6, 'Sexta Faixa', 'Artista Três')
];

const COLLECTIONS: Record<string, FakeTrack[]> = {
  'top-hits': TOP_HITS,
  'classic-rock': [track(11, 'Rock Um', 'Banda A'), track(12, 'Rock Dois', 'Banda A'), track(13, 'Rock Três', 'Banda B')],
  'alternative-pop': [track(21, 'Indie Um', 'Banda C'), track(22, 'Indie Dois', 'Banda C'), track(23, 'Indie Três', 'Banda D')],
  'lofi-chill': [track(31, 'Lofi Um', 'Produtor X'), track(32, 'Lofi Dois', 'Produtor X'), track(33, 'Lofi Três', 'Produtor Y')],
  synthwave: [track(41, 'Synth Um', 'Duo Z'), track(42, 'Synth Dois', 'Duo Z'), track(43, 'Synth Três', 'Duo W')],
  // The "Para o momento" card takes its collection from the hour of the day (mpb in the morning, pop-internacional in the
  // afternoon, top-hits at night, lofi-chill at dawn): all four must exist here or the home test fails at some hours
  mpb: [track(51, 'MPB Um', 'Cantor M'), track(52, 'MPB Dois', 'Cantor M'), track(53, 'MPB Três', 'Cantora N')],
  'pop-internacional': [track(61, 'Pop Um', 'Star P'), track(62, 'Pop Dois', 'Star P'), track(63, 'Pop Três', 'Star Q')],
  'rock-brasil': [track(71, 'Rock Brasil Um', 'Banda Nacional'), track(72, 'Rock Brasil Dois', 'Banda Nacional'), track(73, 'Rock Brasil Três', 'Banda Tupi')],
  reggaeton: [track(81, 'Reggaeton Um', 'Artista Latino'), track(82, 'Reggaeton Dois', 'Artista Latino'), track(83, 'Reggaeton Três', 'Artista Caribe')],
  'pop-brasil': [track(91, 'Pop Brasil Um', 'Cantora B'), track(92, 'Pop Brasil Dois', 'Cantora B'), track(93, 'Pop Brasil Três', 'Grupo C')]
};

/** A podcast show with three episodes (newest first); their audio is a silent 20 s clip on a host that tests answer. */
export const PODCAST_SHOW = { id: '4242', title: 'Despertar Zen', author: 'Monja Coen', coverUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' };
export const PODCAST_EPISODES = [
  { id: 'pod-4242-aaaaaaaaaa', title: 'Palestra Três', publishedAt: '2020-05-25T10:00:00.000Z', durationSeconds: 20, audioUrl: 'https://podcast.example/3.mp3', description: '', coverUrl: '' },
  { id: 'pod-4242-bbbbbbbbbb', title: 'Palestra Dois', publishedAt: '2020-05-18T10:00:00.000Z', durationSeconds: 20, audioUrl: 'https://podcast.example/2.mp3', description: '', coverUrl: '' },
  { id: 'pod-4242-cccccccccc', title: 'Palestra Um', publishedAt: '2020-05-11T10:00:00.000Z', durationSeconds: 20, audioUrl: 'https://podcast.example/1.mp3', description: '', coverUrl: '' }
];

const PAGE_SIZE = 3;

function collectionPage(id: string, index: number) {
  const all = COLLECTIONS[id] ?? [];
  const tracks = all.slice(index, index + PAGE_SIZE);
  const next = index + PAGE_SIZE;
  return page(tracks, all.length, next < all.length ? next : null);
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** A silent half-second clip, so a track can have a catalog preview without any request leaving the machine. */
export const SILENT_PREVIEW =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

/** A preview address whose signature expired long ago, and the new one the server hands out. */
export const STALE_PREVIEW = 'https://cdn-preview.example/t.mp3?hdnea=exp=1000000000~acl=/t.mp3*~hmac=old';
export const FRESH_PREVIEW = 'https://cdn-preview.example/t.mp3?hdnea=exp=9999999999~acl=/t.mp3*~hmac=new&fresh=1';

/** What a stubbed track plays: a preview URL, and optionally a short length (so a "play" is over in seconds). */
export interface PlayableOverride {
  previewUrl: string;
  durationSeconds?: number;
}

/** Gives every track in a response a preview URL (and length). */
function withPreview<T>(value: T, override: PlayableOverride): T {
  if (Array.isArray(value)) return value.map((item) => withPreview(item, override)) as T;
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    if ('sources' in object && object.sources && typeof object.sources === 'object') {
      return {
        ...object,
        ...(override.durationSeconds ? { duration: override.durationSeconds } : {}),
        sources: { ...(object.sources as object), previewUrl: override.previewUrl }
      } as T;
    }
    return Object.fromEntries(Object.entries(object).map(([key, item]) => [key, withPreview(item, override)])) as T;
  }
  return value;
}

/** A silent clip of the given length (8 kHz, 8-bit mono), as a data URL: it really plays, with no request. */
export function silentClip(seconds: number): string {
  const samples = 8000 * seconds;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(8000, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples, 40);
  const body = Buffer.alloc(samples, 128);
  return `data:audio/wav;base64,${Buffer.concat([header, body]).toString('base64')}`;
}

/** Stubs every catalog route of the app. Returns the list of API requests the page made. */
export async function stubApi(target: Page, options: { videoIds?: string[]; signedIn?: boolean; user?: ReturnType<typeof testUser>; quotaExceeded?: boolean; warmSkipped?: boolean; usedToday?: number; admin?: boolean; lyrics?: boolean; podcastAudioUrls?: string[]; dzcdnCovers?: 'open' | 'blocked'; proxiedCovers?: string[]; otherVideoIds?: string[]; avoids?: string[]; reports?: string[]; previewUrl?: string; stalePreview?: boolean; shortTracks?: boolean; cachedVideos?: Record<string, string[]>; lookups?: string[][]; warms?: string[]; notices?: Record<string, unknown>[]; noticeReads?: string[] } = {}): Promise<string[]> {
  const requests: string[] = [];

  // Signed in by default, as a person of its own (so parallel tests never share an account). Seeded once per tab, so signing out (and reloading) stays signed out
  if (options.signedIn !== false) {
    await target.addInitScript(
      ([key, session]) => {
        if (sessionStorage.getItem('e2e-seeded')) return;
        sessionStorage.setItem('e2e-seeded', '1');
        localStorage.setItem(key, session);
      },
      [STORAGE_KEY, JSON.stringify((options.user ?? testUser()).session)]
    );
  }

  await target.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    const override: PlayableOverride | null = options.stalePreview
      ? { previewUrl: STALE_PREVIEW }
      : options.shortTracks
      ? { previewUrl: silentClip(4), durationSeconds: 4 }
      : options.previewUrl
      ? { previewUrl: options.previewUrl }
      : null;
    // With `dzcdnCovers` every track cover is an address on the Deezer image CDN (a different one each), reachable or blocked
    let coverCount = 0;
    const withCdnCovers = (body: unknown) =>
      options.dzcdnCovers ? JSON.parse(JSON.stringify(body).split(JSON.stringify(COVER)).join('"@@COVER@@"').replace(/@@COVER@@/g, () => `https://e-cdns-images.dzcdn.net/images/cover/${(coverCount += 1)}/250x250.jpg`)) : body;
    const reply = (route: Route, body: unknown) => json(route, withCdnCovers(override ? withPreview(body, override) : body));
    requests.push(`${url.pathname}${url.search}`);

    if (url.pathname === '/api/report') return route.fulfill({ status: 204 });
    if (url.pathname === '/api/media' && url.searchParams.get('kind') === 'image') {
      options.proxiedCovers?.push(url.searchParams.get('url') ?? '');
      return route.fulfill({ status: 200, contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64') });
    }
    if (url.pathname === '/api/admin') {
      if (url.searchParams.has('me')) return json(route, { admin: options.admin === true });
      if (!options.admin) return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"Acesso restrito"}' });
      return json(route, {
        day: '2026-10-29',
        youtube: { search: 'suspended', reason: 'quota', until: Date.parse('2026-10-29T07:00:00Z'), searchesToday: 12, unitsUpperBound: 1200 },
        limits: { dailyNewTracks: 30 },
        // What the people sent from Ajustes (INV-ADMIN-04), newest first
        feedback: [
          { id: 2, kind: 'bug', message: 'A busca some ao girar o aparelho', version: '1.4.0', createdAt: '2026-10-29T12:00:00Z', email: 'ana@example.com' },
          { id: 1, kind: 'idea', message: 'Um modo noturno para o carro', version: '1.3.9', createdAt: '2026-10-28T09:00:00Z', email: 'felipe@example.com' }
        ],
        people: { counted: 2, accounts: 3, perPerson: [{ email: 'ana@example.com', used: 9 }, { email: 'felipe@example.com', used: 3 }] },
        activity: {
          window: 30,
          today: '2026-10-29',
          people: [
            { email: 'ana@example.com', days7: 6, days30: 21, last: '2026-10-29', streak: 4 },
            { email: 'felipe@example.com', days7: 2, days30: 5, last: '2026-10-27', streak: 0 }
          ],
          // The last 14 days, oldest first: ana and felipe opened the app on the 27th, 28th and 29th
          dailyCounts: Array.from({ length: 14 }, (_, i) => {
            const day = new Date(Date.parse('2026-10-29T12:00:00Z') - (13 - i) * 86_400_000).toISOString().slice(0, 10);
            const count = day >= '2026-10-27' ? 2 : 0;
            return { day, count };
          })
        },
        cache: { tracks: 120 },
        config: [{ id: 'service-key', level: 'warn', message: 'chave de serviço ausente' }],
        database: 'ok'
      });
    }
    if (url.pathname === '/api/feed') {
      const categories = Object.fromEntries(Object.keys(COLLECTIONS).map((id) => [id, collectionPage(id, 0)]));
      return reply(route, { categories, featured: TOP_HITS[0] });
    }
    if (url.pathname === '/api/category') {
      return reply(route, collectionPage(url.searchParams.get('id') ?? '', Number(url.searchParams.get('index') ?? 0)));
    }
    if (url.pathname === '/api/search' && url.searchParams.has('preview')) {
      return json(route, { id: url.searchParams.get('preview'), previewUrl: FRESH_PREVIEW });
    }
    if (url.pathname === '/api/search' && url.searchParams.has('podcasts')) {
      const q = (url.searchParams.get('podcasts') ?? '').toLowerCase();
      return json(route, { shows: q.includes('zen') || q.includes('monja') ? [PODCAST_SHOW] : [] });
    }
    if (url.pathname === '/api/search' && url.searchParams.has('podcast')) {
      return json(route, { show: { ...PODCAST_SHOW, description: 'Palestras sobre o Zen.' }, episodes: PODCAST_EPISODES });
    }
    if (url.pathname === '/api/search' && url.searchParams.has('artists')) {
      return json(route, { artists: [{ id: '1783', name: 'Artista Teste', pictureUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', fans: 1234567 }] });
    }
    if (url.pathname === '/api/search' && url.searchParams.has('album')) {
      const albumId = url.searchParams.get('album') ?? '';
      if (albumId.startsWith('pl-')) {
        return reply(route, {
          album: { id: albumId, title: 'Playlist Verão', coverUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', year: 0, artist: 'Dona da Lista', kind: 'playlist', trackCount: 30 },
          tracks: page([track(501, 'Faixa da Playlist Um', 'Cantor A', 'Vários'), track(502, 'Faixa da Playlist Dois', 'Cantor B', 'Vários')])
        });
      }
      if (albumId.startsWith('it-')) {
        return reply(route, {
          album: { id: albumId, title: 'Summer Eletrohits 2020', coverUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', year: 2020, artist: 'Vários Artistas', kind: 'album', trackCount: 14 },
          tracks: page([track(601, 'Faixa Oficial Um', 'Vários Artistas', 'Summer Eletrohits 2020')])
        });
      }
      return reply(route, {
        album: { id: albumId, title: 'Álbum Teste', coverUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', year: 2001, artist: 'Artista Teste' },
        tracks: page([track(401, 'Faixa do Álbum Um', 'Artista Teste', 'Álbum Teste'), track(402, 'Faixa do Álbum Dois', 'Artista Teste', 'Álbum Teste')])
      });
    }
    if (url.pathname === '/api/search' && url.searchParams.has('artist')) {
      const id = url.searchParams.get('artist');
      if (id === '2222') {
        return reply(route, {
          artist: { id, name: 'Artista Parecido', pictureUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', fans: 10 },
          top: page([track(311, 'Sucesso do Parecido', 'Artista Parecido')]),
          albums: [],
          related: []
        });
      }
      return reply(route, {
        related: [{ id: '2222', name: 'Artista Parecido', pictureUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', fans: 10 }],
        artist: { id, name: 'Artista Teste', pictureUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', fans: 1234567 },
        albums: [{ id: '777', title: 'Álbum Teste', coverUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', year: 2001, artist: 'Artista Teste' }],
        top: page([track(301, 'Hit Número Um', 'Artista Teste'), track(302, 'Hit Número Dois', 'Artista Teste'), track(303, 'Hit Número Três', 'Artista Teste')])
      });
    }
    if (url.pathname === '/api/search') {
      const q = url.searchParams.get('q') ?? '';
      const cover = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
      const collections = /eletrohits/i.test(q)
        ? [
            { id: 'it-1495409741', title: 'Summer Eletrohits 2020', coverUrl: cover, year: 2020, artist: 'Vários Artistas', kind: 'album', trackCount: 14 },
            { id: 'pl-9123981402', title: 'Playlist Verão', coverUrl: cover, year: 0, artist: 'Dona da Lista', kind: 'playlist', trackCount: 30 }
          ]
        : [];
      return reply(route, { ...page([track(101, `${q} - Ao Vivo`, 'Intérprete Busca'), track(102, `${q} - Acústico`, 'Intérprete Busca')]), albums: collections });
    }
    if (url.pathname === '/api/radio' && url.searchParams.has('click')) return json(route, { ok: true });
    if (url.pathname === '/api/radio' && url.searchParams.has('live')) {
      const style = url.searchParams.get('live');
      if (!style) return json(route, { styles: [{ id: 'rock', name: 'Rock' }, { id: 'jazz', name: 'Jazz' }] });
      return json(route, { style, stations: [{ id: 'rb-00000000-0000-4000-8000-000000000001', name: `Rádio ${style} Teste`, location: 'São Paulo', streamUrl: 'https://stream.example/1' }] });
    }
    if (url.pathname === '/api/radio') {
      if (url.searchParams.has('id')) return reply(route, page([track(201, 'Faixa da Rádio', 'Artista Rádio')]));
      // The radio of an artist: a batch on every call (INV-RAD-01)
      if (url.searchParams.has('artist')) return reply(route, page([track(301, 'Faixa do Rádio do Artista', 'Artista Teste')]));
      return reply(route, {
        genres: [{ id: 'pop', name: 'Pop', stations: [{ id: 1, name: 'Estação Pop', picture: null }, { id: 2, name: 'Estação Hits', picture: null }] }]
      });
    }
    // The same-origin copy of a catalog preview, for the Downloads
    if (url.pathname === '/api/audio') {
      return route.fulfill({ status: 200, contentType: 'audio/wav', body: Buffer.from(SILENT_PREVIEW.split(',')[1], 'base64') });
    }
    if (url.pathname === '/api/resolve') {
      if (route.request().method() === 'POST') {
        // The app asks which tracks the shared cache already has a video for (no search, no quota)
        const body = route.request().postDataJSON() as { lookup?: { id: string }[]; videoId?: string } | null;
        if (body?.lookup) {
          options.lookups?.push(body.lookup.map((item) => item.id));
          const found = Object.fromEntries(body.lookup.filter((item) => options.cachedVideos?.[item.id]).map((item) => [item.id, options.cachedVideos![item.id]]));
          return json(route, { found });
        }
        // "Não é esta música" / a video that would not play: the video is reported
        if ((body as { videoId?: string } | null)?.videoId) options.reports?.push((body as { videoId: string }).videoId);
        return json(route, { ok: true });
      }
      if (url.searchParams.has('avoid')) {
        options.avoids?.push(url.searchParams.get('avoid') ?? '');
        return json(route, { videoIds: options.otherVideoIds ?? [] });
      }
      if (url.searchParams.has('usage')) return json(route, { enabled: true, used: options.usedToday ?? 4, limit: 30 });
      if (url.searchParams.get('warm') === '1') {
        options.warms?.push(url.searchParams.get('id') ?? '');
        return json(route, options.warmSkipped ? { videoIds: [], warm: 'skipped' } : { videoIds: options.videoIds ?? [], warm: 'searched' });
      }
      if (options.quotaExceeded) return json(route, { videoIds: [], quota: { used: 30, limit: 30, exceeded: true } });
      return json(route, { videoIds: options.videoIds ?? [] });
    }
    if (url.pathname === '/api/smart-playlist') {
      const body = JSON.parse(route.request().postData() ?? '{}') as {
        mode?: string;
        playlistTracks?: { id?: string }[];
        exclude?: { id: string }[];
        targetCount?: number;
      };
      const excluded = new Set((body.exclude ?? []).map((item) => item.id));
      for (const item of body.playlistTracks ?? []) {
        if (item.id) excluded.add(item.id);
      }
      const pool = [
        track(801, 'Bohemian Rhapsody', 'Queen', 'A Night at the Opera'),
        track(802, 'Hotel California', 'Eagles', 'Hotel California'),
        track(803, 'Stairway to Heaven', 'Led Zeppelin', 'Led Zeppelin IV'),
        track(804, 'Sweet Child O Mine', 'Guns N Roses', 'Appetite for Destruction'),
        track(805, 'Smoke on the Water', 'Deep Purple', 'Machine Head'),
        track(806, 'Back in Black', 'AC/DC', 'Back in Black'),
        track(807, 'Born to Run', 'Bruce Springsteen', 'Born to Run'),
        track(808, 'Hey Jude', 'The Beatles', 'Hey Jude'),
        track(809, 'Imagine', 'John Lennon', 'Imagine'),
        track(810, 'Layla', 'Derek and the Dominos', 'Layla'),
        track(811, 'Hells Bells', 'AC/DC', 'Back in Black'),
        track(812, 'Paradise City', 'Guns N Roses', 'Appetite for Destruction'),
        track(813, 'Dreams', 'Fleetwood Mac', 'Rumours'),
        track(814, 'Money', 'Pink Floyd', 'The Dark Side of the Moon'),
        track(815, 'Sultans of Swing', 'Dire Straits', 'Dire Straits'),
        track(816, 'Under Pressure', 'Queen', 'Hot Space'),
        track(817, 'Rebel Rebel', 'David Bowie', 'Diamond Dogs'),
        track(818, 'Africa', 'Toto', 'Toto IV'),
        track(819, 'Livin on a Prayer', 'Bon Jovi', 'Slippery When Wet'),
        track(820, 'Jump', 'Van Halen', '1984')
      ];
      if (body.mode === 'suggestions') {
        const tracks = pool
          .filter((t) => !excluded.has(t.id))
          .slice(0, body.targetCount ?? 14)
          .map((t) => ({ ...t, sources: { ...t.sources, previewUrl: SILENT_PREVIEW } }));
        return json(route, withCdnCovers({
          tracks,
          source: (body.playlistTracks?.length ?? 0) > 0 ? 'playlist' : 'popular',
          engine: 'hybrid'
        }));
      }
      // "Adicionar mais" asks with `exclude`: the stub answers with new tracks only (the server never repeats the list)
      const tracks = pool.filter((t) => !excluded.has(t.id)).slice(0, body.targetCount ?? 10);
      return reply(route, {
        title: 'Seleção Rock Clássico',
        description: 'Playlist personalizada com os maiores hinos do rock',
        prompt: 'Rock Clássico',
        tracks,
        validation: {
          passed: true,
          criteriaMet: [
            'Faixas musicais individuais verificadas no catálogo',
            'Exclusão estrita de podcasts e listas prontas',
            'Máximo de 2 faixas por artista respeitado',
            'Quantidade atendida: 3 faixas'
          ],
          confidenceScore: 98,
          varietyScore: 100,
          deliveredCount: 3,
          excludedTypes: ['podcast', 'curated_playlist', 'audiobook']
        }
      });
    }
    if (url.pathname === '/api/spotify-import') {
      const body = JSON.parse(route.request().postData() ?? '{}') as { action?: string; items?: { title: string; artist: string }[] };
      if (body.action === 'read') {
        return json(route, {
          playlistId: '37i9dQZF1DXcBWIGoYBM5M',
          title: 'Minha Playlist do Spotify',
          totalCount: 3,
          truncated: false,
          tracks: [
            { title: 'Música Spotify Um', artist: 'Artista Spotify', durationMs: 180000 },
            { title: 'Música Spotify Dois', artist: 'Artista Spotify', durationMs: 180000 },
            { title: 'Música Rara Indisponível', artist: 'Artista Desconhecido', durationMs: 180000 }
          ]
        });
      }
      if (body.action === 'match') {
        return reply(route, {
          matched: [
            track(901, 'Música Spotify Um', 'Artista Spotify'),
            track(902, 'Música Spotify Dois', 'Artista Spotify')
          ],
          unmatched: [
            { title: 'Música Rara Indisponível', artist: 'Artista Desconhecido' }
          ]
        });
      }
      return reply(route, {
        title: 'Minha Playlist do Spotify',
        matched: [
          track(901, 'Música Spotify Um', 'Artista Spotify'),
          track(902, 'Música Spotify Dois', 'Artista Spotify')
        ],
        unmatched: [
          { title: 'Música Rara Indisponível', artist: 'Artista Desconhecido' }
        ]
      });
    }
    return route.continue();
  });

  // Preview links signed by the catalog: the expired one is refused (as the real CDN does), the new one plays
  // The notice box (INV-NOT-01, INV-NOT-02): the notices the test seeds, and every "read" the page sends
  // Without seeded notices the mock server answers: its collaboration functions write real ones (COLAB-3)
  await target.route('**/rest/v1/user_notifications*', (route) => {
    if (!options.notices && !options.noticeReads) return route.continue();
    if (route.request().method() === 'PATCH') {
      options.noticeReads?.push(route.request().url());
      return route.fulfill({ status: 204, body: '' });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(options.notices ?? []) });
  });
  await target.route('https://cdn-preview.example/**', (route) =>
    route.request().url().includes('fresh=1')
      ? route.fulfill({ status: 200, contentType: 'audio/wav', body: Buffer.from(silentClip(20).split(',')[1], 'base64') })
      : route.fulfill({ status: 403, body: 'expired' })
  );

  // The Deezer image CDN, when a test gives covers addresses on it
  await target.route('https://*.dzcdn.net/**', (route) =>
    options.dzcdnCovers === 'blocked'
      ? route.abort('blockedbyclient')
      : route.fulfill({ status: 200, contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64') })
  );

  // The audio files of the podcast episodes: a silent 20 s clip
  await target.route('https://podcast.example/**', (route) => {
    options.podcastAudioUrls?.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'audio/wav', body: Buffer.from(silentClip(20).split(',')[1], 'base64') });
  });

  // The live stations the directory stub names: a silent stream, so playing one needs no network
  await target.route('https://stream.example/**', (route) =>
    route.fulfill({ status: 200, contentType: 'audio/wav', body: Buffer.from(silentClip(20).split(',')[1], 'base64') })
  );

  // Lyrics are looked up on a third-party service when the full-screen player opens
  await target.route('https://lrclib.net/**', (route) =>
    options.lyrics
      ? route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify([{ syncedLyrics: '[00:00.00]Primeira linha\n[00:02.00]Segunda linha\n[00:08.00]Terceira linha\n[00:12.00]Quarta linha' }])
        })
      : route.fulfill({ status: 404, body: '[]' })
  );

  return requests;
}

/**
 * The Library tab, whether the bottom bar is expanded or collapsed. A click on a track scrolls the page, and a scrolled
 * page collapses the bar, where the tab is not a labelled button: reveal the bar first (INV-PLAY-01 notes the same case).
 */
export async function openLibrary(target: Page): Promise<void> {
  const library = nav(target, 'Biblioteca');
  const reveal = target.getByRole('button', { name: 'Mostrar a navegação' });
  await expect(library.or(reveal).first()).toBeVisible();
  if (await reveal.isVisible()) await reveal.click();
  await library.click();
}

export const nav = (target: Page, tab: 'Início' | 'Rádio' | 'Biblioteca' | 'Buscar') =>
  target.locator(`nav[aria-label="Navegação Principal"] button[aria-label="${tab}"]`);

/**
 * A stand-in for the YouTube iframe API (the real one never answers a test): `window.__yt` records what the app
 * asked of it. `window.__ytMode = 'blocked'` makes a loaded video stay cued, like an iPhone that refuses the
 * automatic start, until `window.__ytAllow = true` (then the next `playVideo()` plays it).
 */
export async function fakeYouTube(target: Page): Promise<void> {
  await target.route(/youtube\.com\/embed\//, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '' }));
  await target.route('https://www.youtube.com/iframe_api', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: `
        window.__yt = { created: 0, loads: [], plays: 0, cues: [], log: [] };
        class Player {
          constructor(el, options) {
            this.events = options.events; this.state = -1; this.id = ''; this.startedAt = 0; this.base = 0;
            window.__yt.created += 1;
            window.__ytPlayer = this;
            setTimeout(() => this.events.onReady(), 30);
          }
          set(state) {
            if (state === 1) { this.startedAt = performance.now(); } else if (this.state === 1) { this.base = this.getCurrentTime(); }
            this.state = state; this.events.onStateChange({ data: state });
          }
          loadVideoById(id) {
            window.__yt.log.push('load:' + id);
            this.id = id; this.base = 0; this.loadedAt = performance.now(); window.__yt.loads.push(id); this.set(3);
            // __ytErrors: { videoId: code } makes that video fail like the real player (150: embedding not allowed, 5: passing error)
            const failure = window.__ytErrors && window.__ytErrors[id];
            if (failure) {
              if (!(failure.once && window.__ytFailed && window.__ytFailed[id])) {
                window.__ytFailed = Object.assign(window.__ytFailed || {}, { [id]: true });
                setTimeout(() => this.events.onError({ data: failure.code }), 60);
                return;
              }
            }
            setTimeout(() => this.set(window.__ytMode === 'blocked' && !window.__ytAllow ? 5 : 1), 60);
          }
          cueVideoById(id) { this.id = id; this.base = 0; window.__yt.cues.push(id); this.set(5); }
          playVideo() { window.__yt.log.push('play'); window.__yt.plays += 1; if (this.id && !(window.__ytMode === 'blocked' && !window.__ytAllow)) this.set(1); }
          mute() { window.__yt.log.push('mute'); }
          unMute() { window.__yt.log.push('unmute'); }
          pauseVideo() { this.set(2); }
          stopVideo() { this.id = ''; this.set(5); }
          seekTo(s) { this.base = s; this.startedAt = performance.now(); }
          setVolume() {}
          getCurrentTime() { return this.base + (this.state === 1 ? (performance.now() - this.startedAt) / 1000 : 0); }
          // __ytStaleLength: right after a load the player still answers with the length of the video before (19 s, the reserve one)
          getDuration() { if (this.id && window.__ytBogusLength && this.state === 1 && this.getCurrentTime() > 1) return Math.max(8, Math.floor(this.getCurrentTime())); return this.id ? (window.__ytStaleLength && performance.now() - (this.loadedAt || 0) < 1500 ? 19 : 180) : 0; }
          getPlayerState() { return this.state; }
        }
        window.YT = { Player };
        if (window.onYouTubeIframeAPIReady) window.onYouTubeIframeAPIReady();
      `
    })
  );
}

/** The video the app last loaded into the (fake) YouTube player. Use with `expect.poll`. */
export const loadedVideo = (target: Page) => target.evaluate(() => (window as unknown as { __yt?: { loads: string[] } }).__yt?.loads.at(-1) ?? '');
