#!/usr/bin/env node
// Production build -> dist/ (synced to the S3 bucket by .github/workflows/deploy.yml).
//   DATA_BASE_URL   default /data           where the app reads the catalog
//   APP_VERSION     default content hash
//   MAP_API_KEY     CARTO basemaps key → window.DO_CONFIG.mapKey (optional; without it tiles carry a watermark)
//   ADMIN_REPO      default $GITHUB_REPOSITORY or maimon33/do   (admin commits sources here)
//   ADMIN_BRANCH    default main
//   --with-data     also copy out/ (fetcher output) into dist/ for a full static preview
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile, readdir } from 'node:fs/promises';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeAdapters } from '../fetcher/adapters/index.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'web');
const OUT = join(ROOT, 'dist');
const env = process.env;

await rm(OUT, { recursive: true, force: true });
await mkdir(join(OUT, 'assets'), { recursive: true });
await mkdir(join(OUT, 'admin', 'assets'), { recursive: true });

const bundle = async (entryPoints, outdir) => {
  const r = await build({
    entryPoints, bundle: true, minify: true, format: 'esm', target: ['es2020', 'safari15'], sourcemap: true,
    splitting: true, chunkNames: 'chunk-[hash]', assetNames: '[name]-[hash]', loader: { '.png': 'file' }, // Leaflet: lazy chunk + its CSS images
    outdir, entryNames: '[name]-[hash]', metafile: true, write: true, logLevel: 'warning', legalComments: 'none',
  });
  return Object.keys(r.metafile.outputs).filter((p) => !p.endsWith('.map')).map((p) => relative(OUT, resolve(p)).split('\\').join('/'));
};

// ---- app ----
const appOut = await bundle({ app: join(WEB, 'js/boot.js'), styles: join(WEB, 'app.css') }, join(OUT, 'assets'));
const js = appOut.find((p) => /^assets\/app-.*\.js$/.test(p));
const css = appOut.find((p) => /^assets\/styles-.*\.css$/.test(p));
let html = await readFile(join(WEB, 'index.html'), 'utf8');
html = html.replace('href="app.css"', `href="/${css}"`).replace('<script type="module" src="js/boot.js"></script>', `<script type="module" src="/${js}"></script>`)
  .replace('src="config.js"', 'src="/config.js"').replace('href="manifest.webmanifest"', 'href="/manifest.webmanifest"').replace(/href="icons\//g, 'href="/icons/');
await writeFile(join(OUT, 'index.html'), html);
await cp(join(WEB, 'icons'), join(OUT, 'icons'), { recursive: true });
await cp(join(WEB, 'manifest.webmanifest'), join(OUT, 'manifest.webmanifest'));
await writeFile(join(OUT, 'robots.txt'), 'User-agent: *\nDisallow: /admin/\n');

const version = env.APP_VERSION || createHash('sha256').update(appOut.join()).digest('hex').slice(0, 8);
await writeFile(join(OUT, 'config.js'), `window.DO_CONFIG=${JSON.stringify({ dataBase: env.DATA_BASE_URL || '/data', version, mapKey: env.MAP_API_KEY || '' })};\n`);

const icons = (await readdir(join(OUT, 'icons'))).map((f) => `/icons/${f}`);
const precache = ['/', '/index.html', '/config.js', '/manifest.webmanifest', `/${js}`, `/${css}`, ...icons];
let sw = await readFile(join(WEB, 'sw.js'), 'utf8');
sw = sw.replace(/const VERSION = '[^']*';/, `const VERSION = '${version}';`).replace(/const PRECACHE = \[[^\]]*\];/, `const PRECACHE = ${JSON.stringify(precache)};`);
await writeFile(join(OUT, 'sw.js'), sw);

// ---- admin (served behind Cloudflare Access) ----
const adminOut = await bundle({ admin: join(WEB, 'admin/admin.js'), 'admin-styles': join(WEB, 'admin/admin.css') }, join(OUT, 'admin', 'assets'));
const ajs = adminOut.find((p) => /admin\/assets\/admin-.*\.js$/.test(p));
const acss = adminOut.find((p) => /admin\/assets\/admin-styles-.*\.css$/.test(p));
let ahtml = await readFile(join(WEB, 'admin', 'index.html'), 'utf8');
ahtml = ahtml.replace('href="admin.css"', `href="/${acss}"`).replace('<script type="module" src="admin.js"></script>', `<script type="module" src="/${ajs}"></script>`).replace('src="config.js"', 'src="/admin/config.js"');
await writeFile(join(OUT, 'admin', 'index.html'), ahtml);
const adminCfg = { backend: 'github', repo: env.ADMIN_REPO || env.GITHUB_REPOSITORY || 'maimon33/do', branch: env.ADMIN_BRANCH || 'main', path: 'sources/sources.json', schedule: 'once a day at 03:17 UTC (05:17 or 06:17 Israel time)' };
await writeFile(join(OUT, 'admin', 'config.js'), `window.DO_ADMIN=${JSON.stringify(adminCfg)};\n`);
await writeFile(join(OUT, 'admin', 'adapters.json'), JSON.stringify(describeAdapters()));

if (process.argv.includes('--with-data')) await cp(join(ROOT, 'out'), OUT, { recursive: true });

const size = async (p) => `${((await readFile(join(OUT, p))).length / 1024).toFixed(1)} KB`;
console.log(`dist/ built · v${version} · ${js} ${await size(js)} · ${css} ${await size(css)} · admin ${await size(ajs)}`);
