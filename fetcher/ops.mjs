#!/usr/bin/env node
// Run and storage stats for the admin page, written by fetch.yml after publishing:
//   node fetcher/ops.mjs --health out/admin/data/health.json --listing listing.json --out out/admin/data/ops.json
// listing.json = `aws s3api list-objects-v2 --bucket <bucket> --output json`. The previous ops.json (same path,
// downloaded with admin/data/) supplies the run history.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const KEEP = 60;
const area = (key) => (key.startsWith('data/') ? 'data' : key.startsWith('admin/') ? 'admin' : 'app');

export function storage(listing) {
  const objs = (listing?.Contents || []).map((o) => ({ key: o.Key, bytes: o.Size || 0 }));
  const prefixes = {};
  for (const o of objs) { const p = (prefixes[area(o.key)] ||= { objects: 0, bytes: 0 }); p.objects++; p.bytes += o.bytes; }
  return {
    objects: objs.length,
    bytes: objs.reduce((n, o) => n + o.bytes, 0),
    prefixes,
    largest: objs.filter((o) => o.key.startsWith('data/')).sort((a, b) => b.bytes - a.bytes).slice(0, 5),
  };
}

export function ops(health, listing, prev, env = {}) {
  const r = health.run, u = r.ai?.usage || {};
  const url = env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : null;
  const entry = { t: r.startedAt, trigger: r.trigger, ms: r.durationMs, items: r.totals?.items ?? 0, errors: r.totals?.errors ?? 0, aiCalls: u.calls || 0, tokensIn: u.tokensIn || 0, tokensOut: u.tokensOut || 0, aiCost: u.cost || 0, url };
  return {
    generatedAt: new Date().toISOString(),
    run: { url, sha: env.GITHUB_SHA || null, event: env.GITHUB_EVENT_NAME || r.trigger },
    storage: storage(listing),
    history: [...(prev?.history || []).filter((h) => h.t !== entry.t), entry].slice(-KEEP),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const val = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : undefined; };
  const json = (p) => readFile(p, 'utf8').then(JSON.parse).catch(() => null);
  const out = val('--out');
  const result = ops(await json(val('--health')), await json(val('--listing')), await json(out), process.env);
  await writeFile(out, `${JSON.stringify(result, null, 1)}\n`);
  console.log(`ops: ${result.storage.objects} objects, ${(result.storage.bytes / 1e6).toFixed(1)} MB, ${result.history.length} runs in history`);
}
