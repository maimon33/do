#!/usr/bin/env node
// Local dev server: the unbundled app, the admin, and the fetcher output — plus a tiny dev-only API so
// the admin can save sources/sources.json and run the fetcher without GitHub.
//
//   npm run dev                 fixtures (offline sample data) — default
//   LIVE=1 npm run dev          real APIs (needs network + keys in .env)
//   PORT=5173
//   In Docker the server runs under `node --watch-path=…` (scripts/, fetcher/, shared/): edits there restart it
//   and rebuild the sample data; web/ files are read fresh on every request.
import { createServer } from 'node:http';
import { readFile, writeFile, stat, rm } from 'node:fs/promises';
import { join, extname, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../fetcher/run.mjs';
import { validateRegistry } from '../fetcher/registry.mjs';
import { describeAdapters } from '../fetcher/adapters/index.mjs';

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), '..'));
const PORT = Number(process.env.PORT) || 5173;
const LIVE = /^(1|true)$/i.test(process.env.LIVE || '');
const OUT = join(ROOT, 'out');
const REGISTRY = join(ROOT, 'sources', 'sources.json');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.map': 'application/json', '.ico': 'image/x-icon' };

try { process.loadEnvFile?.(join(ROOT, '.env')); } catch { /* no .env */ }

const MOUNTS = [
  ['/shared/', join(ROOT, 'shared')],
  ['/node_modules/leaflet/', join(ROOT, 'node_modules', 'leaflet')], // the unbundled app imports Leaflet (js + css) from here
  ['/data/', join(OUT, 'data')],
  ['/admin/data/', join(OUT, 'admin', 'data')],
  ['/admin/', join(ROOT, 'web', 'admin')],
  ['/', join(ROOT, 'web')],
];

let running = null;
const fetchNow = (opts = {}) => (running ||= run({ fixtures: !LIVE, trigger: 'dev', log: (m) => console.log(`  ${m}`), ...opts }).finally(() => { running = null; }));

async function serveFile(res, file) {
  try {
    const st = await stat(file);
    if (st.isDirectory()) return serveFile(res, join(file, 'index.html'));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
  }
}

const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
async function body(req) { const c = []; for await (const x of req) c.push(x); return JSON.parse(Buffer.concat(c).toString('utf8') || '{}'); }

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const path = decodeURIComponent(url.pathname);
  try {
    // ---- dev-only admin API (the production admin is read-only) ----
    if (path === '/__dev/sources' && req.method === 'GET') return json(res, 200, { content: JSON.parse(await readFile(REGISTRY, 'utf8')) });
    if (path === '/__dev/sources' && req.method === 'PUT') {
      const { content } = await body(req);
      const errors = validateRegistry(content);
      if (errors.length) return json(res, 400, { errors });
      await writeFile(REGISTRY, `${JSON.stringify(content, null, 2)}\n`);
      return json(res, 200, { ok: true });
    }
    if (path === '/__dev/run' && req.method === 'POST') {
      const { only, force } = await body(req).catch(() => ({}));
      const r = await fetchNow({ only, force: force ?? true });
      return json(res, 200, { ok: true, totals: r.health.run.totals });
    }
    if (path === '/admin/data/adapters.json') return json(res, 200, describeAdapters());
    if (path === '/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(`window.DO_CONFIG=${JSON.stringify({ dataBase: '/data', version: 'dev', dev: true, mapKey: process.env.MAP_API_KEY || '' })};`); }
    if (path === '/admin/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(`window.DO_ADMIN=${JSON.stringify({ backend: 'dev' })};`); }

    for (const [prefix, dir] of MOUNTS) {
      if (!path.startsWith(prefix)) continue;
      const file = normalize(join(dir, path.slice(prefix.length)));
      if (!file.startsWith(dir)) return json(res, 400, { error: 'bad path' });
      return serveFile(res, file);
    }
  } catch (e) {
    console.error(e);
    json(res, 500, { error: e.message });
  }
}).listen(PORT, async () => {
  console.log(`do dev server → http://localhost:${PORT}  (admin: /admin/)  data: ${LIVE ? 'LIVE APIs' : 'fixtures'}`);
  // Sample data is cheap: rebuild it on every start so it always matches the current code.
  // Live mode only fetches what's due (or everything when there is no data yet).
  let have = true;
  try { await stat(join(OUT, 'data', 'manifest.json')); } catch { have = false; }
  // Sample mode starts from a clean translation cache too, so the stand-in model's dictionary always applies.
  if (!LIVE) await rm(join(OUT, 'admin', 'data', 'translations.json'), { force: true });
  if (!LIVE || !have) { console.log(LIVE ? 'no data yet — fetching…' : 'refreshing sample data…'); await fetchNow({ force: !LIVE }); }
  else await fetchNow({ force: false });
});
