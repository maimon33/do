#!/usr/bin/env node
// Fetch every enabled source, normalize, score health, publish static JSON.
//
//   node fetcher/run.mjs [--fixtures] [--only id,id] [--force] [--out out] [--trigger schedule]
//
// Output (synced to the bucket by .github/workflows/fetch.yml):
//   out/data/manifest.json               public: enabled sources, effective weights, file list
//   out/data/s/<id>.json | <id>.<tile>.json   public: items
//   out/admin/data/health.json           admin only (behind Cloudflare Access): runs, errors, scores, history
//   out/admin/data/adapters.json         admin only: adapter catalog for the source editor
//   out/admin/data/review.json           admin only: AI review of the sources fetched (report only)
// A source that fails keeps its previous items (served stale) and its error shows in the admin.
import { readFile, writeFile, mkdir, rm, readdir } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADAPTERS, describeAdapters } from './adapters/index.mjs';
import { createHttp } from './http.mjs';
import { loadRegistry } from './registry.mjs';
import { scoreHealth, effectiveWeight } from './health.mjs';
import { normalizeItem, completeness } from '../shared/schema.js';
import { cityFor, cityTag } from '../shared/places.js';
import { createAi } from './ai/engine.mjs';
import { translateItems, wantsTranslation, loadCache, saveCache, TRANSLATE_DEFAULTS } from './translate.mjs';
import { reviewSource, REVIEW_DEFAULTS } from './review.mjs';

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), '..'));
const TILE_THRESHOLD = 1500; // above this many geo items, split a source into 0.5° tiles
const TILE = 0.5;

export async function run(opts = {}) {
  const {
    fixtures = false, only = null, force = false, out = join(ROOT, 'out'), trigger = 'manual',
    now = new Date(), env = process.env, registryPath = join(ROOT, 'sources', 'sources.json'), log = console.log,
  } = opts;
  const t0 = Date.now();
  const registry = await loadRegistry(registryPath);
  // Fixtures mode also runs the demo-only sources (sample events feed etc.) so the local app has content.
  if (fixtures) for (const s of (await readJson(join(ROOT, 'test', 'fixtures', 'demo-sources.json')))?.sources || []) {
    if (!registry.sources.some((x) => x.id === s.id)) registry.sources.push({ enabled: true, weight: 50, everyHours: 0, config: {}, ...s });
  }
  const http = createHttp({ fixtures, now, log });
  const ai = opts.ai || createAi({ env, fixtures, log: (m) => log(`  ${m}`) });
  const dataDir = join(out, 'data');
  const adminDir = join(out, 'admin', 'data');
  await mkdir(join(dataDir, 's'), { recursive: true });
  await mkdir(adminDir, { recursive: true });

  const prevHealth = await readJson(join(adminDir, 'health.json')) || { sources: {} };
  const prevManifest = await readJson(join(dataDir, 'manifest.json')) || { sources: [] };
  const prevFiles = Object.fromEntries((prevManifest.sources || []).map((s) => [s.id, s]));
  const health = { generatedAt: now.toISOString(), run: { startedAt: now.toISOString(), trigger, fixtures }, sources: {} };
  const manifest = { version: 1, generatedAt: now.toISOString(), area: registry.defaults.area, timezone: registry.defaults.timezone, sources: [] };
  const produced = new Map(); // id -> items (for peek)
  const peek = (kind) => [...produced.values()].flat().filter((i) => i.kind === kind);

  // Holidays first so the AI adapter can see them.
  const ordered = [...registry.sources].sort((a, b) => (a.adapter === 'hebcal' ? -1 : 0) - (b.adapter === 'hebcal' ? -1 : 0) || (a.adapter === 'ai') - (b.adapter === 'ai'));

  for (const src of ordered) {
    const prev = prevHealth.sources?.[src.id];
    const adapter = ADAPTERS[src.adapter];
    const h = { status: 'ok', lastRun: prev?.lastRun, lastSuccess: prev?.lastSuccess, count: prev?.count ?? 0, durationMs: prev?.durationMs, error: null, warnings: [], completeness: prev?.completeness ?? null, history: prev?.history || [] };

    if (!src.enabled) { health.sources[src.id] = { ...h, status: 'disabled', ...scoreHealth(h, now, src) }; continue; }
    const selected = !only || only.includes(src.id);
    const fresh = prev?.lastSuccess && now - new Date(prev.lastSuccess) < (src.everyHours ?? 6) * 3600e3 && prevFiles[src.id];
    if (!selected || (fresh && !force && !only)) {
      // not due: republish previous files as they are
      if (prevFiles[src.id]) manifest.sources.push({ ...prevFiles[src.id], ...publicMeta(src), weight: effectiveWeight(src, prev) });
      health.sources[src.id] = { ...h, status: prev?.status === 'error' ? 'error' : 'skipped', error: prev?.error || null, ...scoreHealth(h, now, src) };
      const reused = await loadItems(dataDir, prevFiles[src.id]);
      produced.set(src.id, reused);
      continue;
    }

    const started = Date.now();
    let items = [];
    try {
      if (!adapter) throw new Error(`unknown adapter "${src.adapter}"`);
      const missing = (adapter.needsEnv || []).filter((k) => !k.split('|').some((x) => env[x]));
      if (missing.length && !fixtures) throw new Error(`missing secret ${missing.join(', ')}`);
      if (adapter.needsAi && !ai.available()) throw new Error('no AI provider configured (set ANTHROPIC_API_KEY)');
      const raw = await adapter.fetch(src, { http, ai, env, now, area: src.area || registry.defaults.area, root: ROOT, peek, log: (m) => log(`  [${src.id}] ${m}`), warn: (m) => h.warnings.push(m) });
      const seen = new Set();
      let outside = 0;
      for (const r of raw) {
        const it = normalizeItem(r, { source: src.id, defaults: src.defaults });
        if (!it) continue;
        if (!inWindow(it, now, registry.defaults.horizonDays) || !inArea(it, registry.defaults.area)) { outside++; continue; }
        if (it.kind === 'event') withCity(it);
        if (seen.has(it.id)) continue;
        seen.add(it.id);
        items.push(it);
      }
      const dropped = raw.length - items.length - outside;
      if (dropped > 0) h.warnings.push(`${dropped} of ${raw.length} records dropped (no title or duplicate)`);
      if (outside > 0) h.warnings.push(`${outside} of ${raw.length} records outside the ${registry.defaults.horizonDays}-day window or the area`);
      if (!items.length && adapter.mode !== 'client') h.warnings.push('returned no items');
      h.count = items.length;
      h.completeness = items.length ? round(items.reduce((s, i) => s + completeness(i), 0) / items.length) : null;
      h.lastSuccess = now.toISOString();
      h.status = items.length || adapter.mode === 'client' ? 'ok' : 'empty';
      const files = await writeItems(dataDir, src.id, items, prevFiles[src.id]);
      manifest.sources.push({ ...publicMeta(src, adapter), count: items.length, updatedAt: now.toISOString(), files });
      produced.set(src.id, items);
    } catch (e) {
      h.status = 'error';
      h.error = String(e.message || e).slice(0, 500);
      log(`✗ ${src.id}: ${h.error}`);
      if (prevFiles[src.id]) { // keep serving what we had
        manifest.sources.push({ ...prevFiles[src.id], ...publicMeta(src, adapter), stale: true });
        produced.set(src.id, await loadItems(dataDir, prevFiles[src.id]));
      }
    }
    h.durationMs = Date.now() - started;
    h.lastRun = now.toISOString();
    h.history = [...h.history, { t: now.toISOString(), ok: h.status !== 'error', count: h.count, ms: h.durationMs, ...(h.error ? { err: h.error.slice(0, 120) } : {}) }].slice(-40);
    Object.assign(h, scoreHealth(h, now, src));
    health.sources[src.id] = h;
    const m = manifest.sources.find((s) => s.id === src.id);
    if (m) m.weight = effectiveWeight(src, h);
    log(`${h.status === 'error' ? '✗' : '✓'} ${src.id.padEnd(24)} ${String(h.count).padStart(6)} items  ${h.durationMs} ms  score ${h.autoScore}`);
  }

  // ---- AI translation: fill the missing language (cached; capped per run) ----
  const tr = { ...TRANSLATE_DEFAULTS, ...registry.defaults.translate };
  const trTotals = { translated: 0, cached: 0, pending: 0, failed: 0, skipped: 0 };
  if (tr.enabled && ai.available()) {
    const cachePath = join(adminDir, 'translations.json');
    const cache = await loadCache(cachePath);
    const budget = { left: Number(tr.maxItemsPerRun) || 0 };
    const today = now.toISOString().slice(0, 10);
    for (const entry of manifest.sources) {
      const src = registry.sources.find((s) => s.id === entry.id);
      const items = produced.get(entry.id);
      if (!src || !items?.length || !wantsTranslation(src)) continue;
      const st = await translateItems(items, { ai, cache, budget, batchSize: tr.batchSize, tier: tr.tier, today, log: (m) => log(`  [${entry.id}] ${m}`) });
      if (st.changed) entry.files = await writeItems(dataDir, entry.id, items, entry);
      if (health.sources[entry.id]) health.sources[entry.id].translation = { translated: st.translated, cached: st.cached, pending: st.pending, failed: st.failed, skipped: st.skipped };
      for (const k of Object.keys(trTotals)) trTotals[k] += st[k];
      if (st.translated || st.pending || st.failed) log(`  ↳ ${entry.id}: translated ${st.translated}, from cache ${st.cached}, waiting ${st.pending}${st.failed ? `, failed ${st.failed}` : ''}`);
    }
    await saveCache(cachePath, cache, now, tr.cacheDays);
  }

  // ---- AI review: flag suspicious items in the sources fetched this run (report only; capped per run) ----
  const rv = { ...REVIEW_DEFAULTS, ...registry.defaults.review };
  const review = await readJson(join(adminDir, 'review.json')) || { sources: {} };
  const rvTotals = { reviewed: 0, flagged: 0, failed: 0 };
  if (rv.enabled && ai.available()) {
    const budget = { left: Number(rv.maxItemsPerRun) || 0 };
    for (const entry of manifest.sources) {
      const src = registry.sources.find((s) => s.id === entry.id);
      const items = produced.get(entry.id);
      if (!src || health.sources[entry.id]?.status !== 'ok' || !items?.length || budget.left <= 0) continue;
      try {
        const r = await reviewSource(src, items, { ai, budget, perSource: rv.perSource, tier: rv.tier, today: now.toISOString().slice(0, 10) });
        if (!r) continue;
        review.sources[entry.id] = { at: now.toISOString(), ...r };
        rvTotals.reviewed += r.reviewed; rvTotals.flagged += r.flags.length;
        log(`  ↳ ${entry.id}: reviewed ${r.reviewed}, flagged ${r.flags.length}, score ${r.score ?? '—'}`);
      } catch (e) {
        rvTotals.failed++;
        log(`  [${entry.id}] review: ${e.message}`);
      }
    }
  }
  for (const id of Object.keys(review.sources)) if (!registry.sources.some((s) => s.id === id)) delete review.sources[id];
  review.generatedAt = now.toISOString();
  await writeFile(join(adminDir, 'review.json'), JSON.stringify(review, null, 1));
  health.run.ai = { ...ai.status(), usage: ai.usage(), translate: { ...trTotals, enabled: !!tr.enabled, maxItemsPerRun: tr.maxItemsPerRun }, review: { ...rvTotals, enabled: !!rv.enabled, maxItemsPerRun: rv.maxItemsPerRun } };

  // Remove item files no longer referenced (deleted/disabled sources, re-tiled sources).
  const keep = new Set(manifest.sources.flatMap((s) => (s.files || []).map((f) => f.path.split('/').pop())));
  for (const f of await readdir(join(dataDir, 's')).catch(() => [])) if (!keep.has(f)) await rm(join(dataDir, 's', f), { force: true });

  health.run.durationMs = Date.now() - t0;
  health.run.totals = { sources: registry.sources.length, enabled: registry.sources.filter((s) => s.enabled).length, items: manifest.sources.reduce((n, s) => n + (s.count || 0), 0), errors: Object.values(health.sources).filter((s) => s.status === 'error').length };
  await writeFile(join(dataDir, 'manifest.json'), JSON.stringify(manifest));
  await writeFile(join(adminDir, 'health.json'), JSON.stringify(health, null, 1));
  await writeFile(join(adminDir, 'adapters.json'), JSON.stringify(describeAdapters(), null, 1));
  log(`done in ${health.run.durationMs} ms · ${health.run.totals.items} items · ${health.run.totals.errors} errors`);
  return { manifest, health };
}

/** Dated items start within `days` from now and (except movies, whose start is the release date) are not over yet. */
export function inWindow(it, now, days) {
  if (!it.start) return true;
  const start = new Date(it.start);
  if (start > new Date(now.getTime() + days * 864e5)) return false;
  if (it.kind === 'movie') return true;
  const end = it.end ? new Date(it.end) : it.allDay ? new Date(start.getTime() + 864e5) : start;
  return end >= now;
}

/** Items with coordinates must be inside the area's bbox [south, west, north, east]. */
export function inArea(it, area) {
  const b = area?.bbox;
  if (!b || it.lat == null || it.lon == null) return true;
  return it.lat >= b[0] && it.lat <= b[2] && it.lon >= b[1] && it.lon <= b[3];
}

/** Every event carries its city: canonical name in `city`, Hebrew in `he.city`, and as a tag. */
export function withCity(it) {
  const c = cityFor(it);
  if (!c) return it;
  it.city = c.en;
  (it.he ||= {}).city = c.he;
  const tag = cityTag(c);
  it.tags = [...new Set([...(it.tags || []), tag])];
  return it;
}

function publicMeta(src, adapter = ADAPTERS[src.adapter]) {
  const meta = { id: src.id, name: src.name, adapter: src.adapter, kind: src.kind, attribution: src.attribution, homepage: src.homepage };
  if (adapter?.mode === 'client') meta.client = { role: src.config?.role || 'weather', urlTemplate: src.config?.urlTemplate };
  return meta;
}

export async function writeItems(dataDir, id, items, prev) {
  await mkdir(join(dataDir, 's'), { recursive: true });
  for (const f of prev?.files || []) await rm(join(dataDir, 's', f.path.split('/').pop()), { force: true });
  if (!items.length) return [];
  const geo = items.filter((i) => i.lat != null);
  if (items.length < TILE_THRESHOLD || geo.length < items.length * 0.8) {
    await writeFile(join(dataDir, 's', `${id}.json`), JSON.stringify({ items }));
    return [{ path: `s/${id}.json`, count: items.length }];
  }
  const tiles = new Map();
  for (const it of items) {
    const key = it.lat == null ? 'x' : `${Math.floor(it.lat / TILE)}_${Math.floor(it.lon / TILE)}`;
    if (!tiles.has(key)) tiles.set(key, []);
    tiles.get(key).push(it);
  }
  const files = [];
  for (const [key, list] of tiles) {
    const name = `${id}.t${key.replace(/-/g, 'm')}.json`;
    await writeFile(join(dataDir, 's', name), JSON.stringify({ items: list }));
    const f = { path: `s/${name}`, count: list.length };
    if (key !== 'x') { const [a, b] = key.split('_').map(Number); f.bbox = [a * TILE, b * TILE, (a + 1) * TILE, (b + 1) * TILE]; }
    files.push(f);
  }
  return files;
}

async function loadItems(dataDir, entry) {
  const all = [];
  for (const f of entry?.files || []) { const d = await readJson(join(dataDir, f.path)); if (d?.items) all.push(...d.items); }
  return all;
}

async function readJson(p) { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return null; } }
const round = (n) => Math.round(n * 100) / 100;

// CLI
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const val = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const res = await run({
    fixtures: args.includes('--fixtures'),
    force: args.includes('--force'),
    only: val('--only')?.split(',').map((s) => s.trim()).filter(Boolean) || null,
    out: val('--out') ? resolve(val('--out')) : undefined,
    trigger: val('--trigger') || (process.env.GITHUB_EVENT_NAME || 'manual'),
  });
  // Fail the CI job only when everything failed; single-source errors are reported in the admin.
  const t = res.health.run.totals;
  if (t.enabled && t.errors >= t.enabled) process.exit(1);
}
