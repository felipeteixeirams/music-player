import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { categoryEndpoint, feedEndpoint, radioEndpoint, searchEndpoint } from './api/_endpoints';
import { AudioProxyError, fetchAllowedAudio, fetchAllowedImage } from './api/_mediaProxy';
import { resolveRoute } from './api/_resolveEndpoint';
import { healthBody } from './api/_healthEndpoint';
import { reportStartupOnce } from './api/_config';
import { authorizeReport, authorizeRequest, POLICIES, type GuardPolicy } from './api/_guard';
import { adminEndpoint } from './api/_adminEndpoint';
import { reportEndpoint } from './api/_reportEndpoint';
import { smartPlaylistEndpoint } from './api/_smartPlaylist';
import { playlistSuggestionsEndpoint } from './api/_playlistSuggestions';
import { spotifyImportEndpoint } from './api/_spotifyImport';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Same protection as the Vercel functions: same-origin pages only, a per-address rate limit and a signed-in user
const policyFor = (path: string, query: Record<string, unknown>): GuardPolicy | null =>
  path.startsWith('/health') || path.startsWith('/report') ? null
  : path.startsWith('/resolve') ? POLICIES.resolve
  : path.startsWith('/media') && query.kind === 'image' ? POLICIES.media
  : path.startsWith('/media') || path.startsWith('/audio') ? POLICIES.audio
  : POLICIES.catalog;
app.use('/api', async (req, res, next) => {
  const policy = policyFor(req.path, req.query);
  if (!policy) return next();
  const decision = await authorizeRequest(req.headers, policy, { method: req.method, url: req.originalUrl });
  if (decision.requestId) res.setHeader('X-Request-Id', decision.requestId);
  if (decision.ok) {
    res.locals.user = decision.user ?? null;
    return next();
  }
  if (decision.retryAfterSeconds) res.setHeader('Retry-After', String(decision.retryAfterSeconds));
  return res.status(decision.status).json({ error: decision.message, ...(decision.code ? { code: decision.code } : {}) });
});

// Endpoint: POST /api/report: the app reports an error it could not handle (no login needed: it may be on the login screen)
app.post('/api/report', async (req, res) => {
  const decision = await authorizeReport(req.headers, { method: req.method, url: req.originalUrl });
  if (decision.requestId) res.setHeader('X-Request-Id', decision.requestId);
  if (!decision.ok) {
    if (decision.retryAfterSeconds) res.setHeader('Retry-After', String(decision.retryAfterSeconds));
    return res.status(decision.status).json({ error: decision.message });
  }
  const { status, body } = reportEndpoint(req.body);
  return status === 204 ? res.status(204).end() : res.status(status).json(body);
});

// In-memory cache for the home feed
let liveFeedCache: { data: unknown; expiresAt: number } | null = null;

// Endpoint: GET /api/feed
// First page of every home category
app.get('/api/feed', async (req, res) => {
  if (liveFeedCache && liveFeedCache.expiresAt > Date.now()) {
    return res.json(liveFeedCache.data);
  }

  const { status, body } = await feedEndpoint();
  if (status === 200) {
    liveFeedCache = { data: body, expiresAt: Date.now() + 2 * 60 * 60 * 1000 }; // 2 hours
  }
  return res.status(status).json(body);
});

// Endpoint: GET /api/category?id=&index=&limit=
// One page of a home category
app.get('/api/category', async (req, res) => {
  const { status, body } = await categoryEndpoint(req.query);
  return res.status(status).json(body);
});

// Endpoint: GET /api/radio and GET /api/radio?id=
// Curated stations by genre, or a fresh batch of tracks from one station
app.get('/api/radio', async (req, res) => {
  const { status, body } = await radioEndpoint(req.query);
  return res.status(status).json(body);
});

// Endpoint: GET /api/search?q={query}&index=&limit=
// One page of search results from the catalog
app.get('/api/search', async (req, res) => {
  const { status, body } = await searchEndpoint(req.query);
  return res.status(status).json(body);
});

// Endpoint: POST /api/smart-playlist
// Generates an AI-curated playlist from natural language, or contextual suggestions for a library playlist
app.post('/api/smart-playlist', async (req, res) => {
  const reqBody = req.body as Record<string, unknown> | undefined;
  if (reqBody?.mode === 'suggestions') {
    const { status, body } = await playlistSuggestionsEndpoint(req.body);
    return res.status(status).json(body);
  }
  const { status, body } = await smartPlaylistEndpoint(req.body);
  return res.status(status).json(body);
});

// Endpoint: POST /api/spotify-import
// Imports a public Spotify playlist by link and matches tracks against catalog
app.post('/api/spotify-import', async (req, res) => {
  const { status, body } = await spotifyImportEndpoint(req.body);
  return res.status(status).json(body);
});

// Endpoint: GET /api/media?url= (a preview) and GET /api/media?kind=image&url= (a cover); /api/audio is the old name of the first
// Same-origin copies of catalog media, so the browser can store a preview for offline playback and show covers on a network that blocks the CDN
app.get(['/api/media', '/api/audio'], async (req, res) => {
  try {
    if (req.path === '/api/media' && req.query.kind === 'image') {
      const { contentType, body } = await fetchAllowedImage(req.query.url);
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=604800');
      return res.send(body);
    }
    const { contentType, body } = await fetchAllowedAudio(req.query.url);
    res.setHeader('Content-Type', contentType);
    return res.send(body);
  } catch (err: any) {
    const status = err instanceof AudioProxyError ? err.status : 502;
    return res.status(status).json({ error: err?.message || 'Falha ao obter o arquivo' });
  }
});

// Endpoint: GET /api/resolve?id=&artist=&title=&duration= (also ?usage=1 and POST to report a broken video)
// Finds the YouTube videos that play the full recording of a catalog track, through the shared cache and the daily quota
app.all('/api/resolve', async (req, res) => {
  const { status, body, cacheControl } = await resolveRoute(req, res.locals.user ?? null);
  if (cacheControl && status === 200) res.setHeader('Cache-Control', cacheControl);
  return res.status(status).json(body);
});

// Endpoint: GET /api/admin (?me=1: is the caller an administrator): the administrator panel's data
app.get('/api/admin', async (req, res) => {
  const { status, body } = await adminEndpoint(req.query, res.locals.user ?? null);
  res.setHeader('Cache-Control', 'private, no-store');
  return res.status(status).json(body);
});

// Endpoint: GET /api/health (and ?deep=1: also asks the services whether the configuration works)
app.get('/api/health', async (req, res) => {
  res.json(await healthBody(req.query.deep !== undefined, { uptimeSeconds: Math.floor(process.uptime()) }));
});

async function start() {
  reportStartupOnce();
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  } else {
    // In dev: mount Vite middleware for instant compilation
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        host: '0.0.0.0',
        hmr: process.env.DISABLE_HMR !== 'true',
        watch: process.env.DISABLE_HMR === 'true' ? null : {}
      },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  }

  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`AuraStream Full-Stack Server listening on http://0.0.0.0:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
