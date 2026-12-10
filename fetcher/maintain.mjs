#!/usr/bin/env node
// Source maintenance, run by .github/workflows/sources.yml. Each command writes a markdown report (PR / issue body);
// clean and discover may also rewrite sources/sources.json, which the workflow then proposes as a PR.
//
//   node fetcher/maintain.mjs clean    --health out/admin/data/health.json --report report.md [--days 3]
//   node fetcher/maintain.mjs discover --report report.md [--max 8] [--json discover.json]
//   node fetcher/maintain.mjs review   --review out/admin/data/review.json --report report.md
//
// Prints changed=true|false (to $GITHUB_OUTPUT when set): whether sources.json was rewritten / the report has findings.
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADAPTERS } from './adapters/index.mjs';
import { createHttp } from './http.mjs';
import { ID_RE, validateRegistry } from './registry.mjs';
import { createAi } from './ai/engine.mjs';
import { extractJson } from './ai/json.mjs';
import { normalizeItem } from '../shared/schema.js';

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), '..'));
const REGISTRY = join(ROOT, 'sources', 'sources.json');
const DISCOVERABLE = ['ical', 'json'];
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : 'never');
const cell = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 160);

/** Enabled, server-fetched sources whose last `days` runs all failed or returned nothing, spread over >= days-1 days. */
export function deadSources(registry, health, { days = 3, now = new Date() } = {}) {
  return registry.sources.filter((s) => {
    const h = health.sources?.[s.id];
    if (s.enabled === false || ADAPTERS[s.adapter]?.mode === 'client' || !h?.history) return false;
    const recent = h.history.slice(-days);
    return recent.length >= days && recent.every((r) => !r.ok || !r.count) && now - new Date(recent[0].t) >= (days - 1) * 864e5;
  });
}

export function cleanReport(dead, health, days) {
  if (!dead.length) return `No dead sources: every enabled source returned items in at least one of its last ${days} runs.\n`;
  const rows = dead.map((s) => { const h = health.sources[s.id]; return `| \`${s.id}\` | ${cell(s.name)} | ${day(h.lastSuccess)} | ${cell(h.error || 'returned no items')} |`; });
  return `These enabled sources failed or returned nothing in each of their last ${days} runs. This PR disables them (\`enabled: false\`); their config is kept, so re-enabling is one line.\n\n| source | name | last success | last error |\n|---|---|---|---|\n${rows.join('\n')}\n`;
}

export function promptDiscover(registry, { today, max }) {
  const schemas = Object.fromEntries(DISCOVERABLE.map((id) => [id, { kinds: ADAPTERS[id].kinds, config: ADAPTERS[id].configSchema }]));
  const known = registry.sources.map((s) => ({ id: s.id, name: s.name, homepage: s.homepage, url: s.config?.url }));
  return {
    system: 'You find machine-readable public data feeds for a bilingual Hebrew/English things-to-do app in Israel. Use web search to verify every URL you return. Reply with JSON only.',
    user: `Today is ${today}. Find up to ${max} NEW public feeds of events or activities in Israel that the app does not have yet.
Good candidates: municipal event calendars, museums, theatres, music venues, universities, libraries, nature/parks authorities, tourism boards, community groups — anything that publishes an iCal/ICS feed or a JSON API.
Rules:
- The URL must return the feed itself (an .ics or JSON document), be free, and need no API key, login or scraping.
- Prefer feeds with upcoming dated events in Israel; Hebrew or English both fine.
- Skip anything already in KNOWN (same site or URL).
- For "json" sources, fill the config's field mapping so items get a title (and start date for events).
Return {"candidates": [{"id": "lowercase-dashes", "name": "...", "adapter": "ical|json", "kind": "event|place|food|idea", "config": {...}, "homepage": "https://...", "attribution": "...", "why": "one short sentence"}]}.
ADAPTERS:
${JSON.stringify(schemas)}
KNOWN:
${JSON.stringify(known)}`,
  };
}

/** Fetch a candidate through its adapter and normalize: -> { items, error } */
export async function tryCandidate(src, { http, ai, env, now, area }) {
  try {
    const raw = await ADAPTERS[src.adapter].fetch(src, { http, ai, env, now, area, root: ROOT, peek: () => [], log: () => {} });
    return { items: raw.map((r) => normalizeItem(r, { source: src.id })).filter(Boolean) };
  } catch (e) {
    return { items: [], error: String(e.message || e).slice(0, 200) };
  }
}

/** Discover results for the admin page (admin/data/discover.json). */
export function discoverJson({ added, rejected, usage, now }) {
  return {
    generatedAt: now.toISOString(),
    added: added.map(({ src, items }) => ({ id: src.id, name: src.name, adapter: src.adapter, kind: src.kind, url: src.config.url, homepage: src.homepage, notes: src.notes, items: items.length, sample: items.slice(0, 3).map((i) => ({ title: i.title, start: i.start })) })),
    rejected: rejected.map(({ c, why }) => ({ name: c.name || c.id, url: c.config?.url, why })),
    ai: { calls: usage.calls, tokensIn: usage.tokensIn, tokensOut: usage.tokensOut, cost: usage.cost, byModel: usage.byModel },
  };
}

export function reviewReport(review) {
  const flagged = Object.entries(review?.sources || {}).filter(([, v]) => v.flags?.length).sort(([, a], [, b]) => b.flags.length - a.flags.length);
  if (!flagged.length) return '';
  return `AI review of the latest fetch (${day(review.generatedAt)}): sampled items that look wrong. Report only; published data is unchanged.\n\n${flagged.map(([id, v]) => `### \`${id}\` — ${v.flags.length} flagged of ${v.reviewed}, score ${v.score ?? '—'}\n${v.summary ? `_${cell(v.summary)}_\n` : ''}\n${v.flags.map((f) => `- **${cell(f.title)}** — ${f.issue}: ${cell(f.reason)}`).join('\n')}\n`).join('\n')}`;
}

async function main(cmd, args) {
  const val = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  const raw = JSON.parse(await readFile(REGISTRY, 'utf8'));
  const now = new Date();
  let report = '', changed = false;

  if (cmd === 'clean') {
    const days = Number(val('--days', 3));
    const health = JSON.parse(await readFile(val('--health'), 'utf8'));
    const dead = deadSources(raw, health, { days, now });
    for (const s of dead) s.enabled = false;
    report = cleanReport(dead, health, days);
    changed = dead.length > 0;
  } else if (cmd === 'discover') {
    const max = Number(val('--max', 8));
    const ai = createAi({ log: console.log });
    if (!ai.available()) throw new Error('discover needs an AI provider (set ANTHROPIC_API_KEY)');
    const out = extractJson(await ai.complete(promptDiscover(raw, { today: day(now), max }), {
      task: 'discover', tier: 'premium', maxTokens: 16000, tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 15 }],
    }));
    const http = createHttp({ now, log: () => {} });
    const ids = new Set(raw.sources.map((s) => s.id));
    const urls = new Set(raw.sources.map((s) => s.config?.url).filter(Boolean));
    const added = [], rejected = [];
    for (const c of (out.candidates || []).slice(0, max)) {
      const src = { id: String(c.id || ''), name: String(c.name || ''), adapter: c.adapter, kind: c.kind, enabled: false, weight: 50, everyHours: 24, config: c.config || {}, homepage: c.homepage, attribution: c.attribution, notes: `Discovered ${day(now)} by AI: ${cell(c.why)}` };
      const why = !DISCOVERABLE.includes(src.adapter) ? `adapter "${src.adapter}" not allowed`
        : !ID_RE.test(src.id) || ids.has(src.id) ? `id "${src.id}" invalid or taken`
          : !src.config.url || urls.has(src.config.url) ? 'no url, or already a source' : null;
      if (why) { rejected.push({ c, why }); continue; }
      const { items, error } = await tryCandidate(src, { http, env: process.env, now, area: raw.defaults?.area });
      if (!items.length) { rejected.push({ c, why: error || 'returned no items' }); continue; }
      ids.add(src.id); urls.add(src.config.url);
      raw.sources.push(src);
      added.push({ src, items });
    }
    const errors = validateRegistry(raw);
    if (errors.length) throw new Error(`discover produced an invalid registry:\n${errors.join('\n')}`);
    report = `${added.length ? `Found ${added.length} new feed${added.length === 1 ? '' : 's'} that returned real items. They are added **disabled**: enable the ones you want after merging.\n\n${added.map(({ src, items }) => `### \`${src.id}\` — ${cell(src.name)} (${src.adapter}, ${src.kind})\n${src.config.url}\n${src.notes}\n\n${items.length} items, e.g.:\n${items.slice(0, 3).map((i) => `- ${cell(i.title)}${i.start ? ` · ${i.start.slice(0, 10)}` : ''}`).join('\n')}\n`).join('\n')}` : 'No new working feeds found this time.\n'}${rejected.length ? `\n<details><summary>${rejected.length} candidate${rejected.length === 1 ? '' : 's'} rejected</summary>\n\n${rejected.map(({ c, why }) => `- ${cell(c.name || c.id)} — ${cell(c.config?.url)}: ${cell(why)}`).join('\n')}\n</details>\n` : ''}`;
    const u = ai.usage();
    report += `\n_AI: ${u.calls} call(s), ~$${u.cost.toFixed(4)}._\n`;
    if (val('--json')) await writeFile(val('--json'), `${JSON.stringify(discoverJson({ added, rejected, usage: u, now }), null, 1)}\n`);
    changed = added.length > 0;
  } else if (cmd === 'review') {
    report = reviewReport(JSON.parse(await readFile(val('--review'), 'utf8').catch(() => 'null')));
    changed = !!report;
  } else {
    throw new Error(`unknown command "${cmd}" (clean | discover | review)`);
  }

  if (changed && cmd !== 'review') await writeFile(REGISTRY, `${JSON.stringify(raw, null, 2)}\n`);
  await writeFile(val('--report'), report || 'Nothing to report.\n');
  console.log(report);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
  else console.log(`changed=${changed}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv[2], process.argv.slice(3));
}
