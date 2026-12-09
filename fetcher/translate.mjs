// AI translation: fill the language a source didn't give us.
//   English-only text → item.he.{title,subtitle,description}
//   Hebrew-only text  → item.{title,subtitle,description}   (Hebrew sources: normalizeItem keeps the Hebrew in item.he)
//
// Every translated string is cached by (target language, text) in admin/data/translations.json, so a listing is
// paid for once and re-runs are free. A per-run item cap bounds cost; what doesn't fit waits for the next run.
// Failures never break a run: untranslated items are published as they are and the app falls back.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { isHebrew } from '../shared/schema.js';
import { extractJson } from './ai/json.mjs';

export const FIELDS = ['title', 'subtitle', 'description', 'address'];
const MAX = { title: 160, subtitle: 160, description: 600, address: 200 };
export const DEFAULT_KINDS = ['event', 'idea', 'movie', 'holiday']; // places/food: proper names, huge lists — opt-in per source

export const TRANSLATE_DEFAULTS = { enabled: true, maxItemsPerRun: 300, batchSize: 25, tier: 'free', cacheDays: 120 };

/** Does this source want translation? src.translate: 'auto' (by kind) | true | false */
export const wantsTranslation = (src) => (src.translate === true || src.translate === 'on' ? true : src.translate === false || src.translate === 'off' ? false : DEFAULT_KINDS.includes(src.kind));

const key = (to, text) => createHash('sha1').update(`${to}\u0000${text}`).digest('base64url').slice(0, 20);

export async function loadCache(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return { version: 1, entries: {} }; }
}

export async function saveCache(path, cache, now, days) {
  const cutoff = new Date(now.getTime() - days * 864e5).toISOString().slice(0, 10);
  for (const [k, e] of Object.entries(cache.entries)) if (e.at < cutoff) delete cache.entries[k];
  await writeFile(path, JSON.stringify(cache));
}

/** What each item is missing: [{ item, to, fields: { title: 'source text', … } }] */
export function missing(items) {
  const jobs = [];
  for (const item of items) {
    const he = {}, en = {};
    for (const f of FIELDS) {
      const main = item[f], heb = item.he?.[f];
      if (main && !isHebrew(main) && !heb) he[f] = main;
      else if (heb && (!main || isHebrew(main))) en[f] = heb;
    }
    if (Object.keys(he).length) jobs.push({ item, to: 'he', fields: he });
    if (Object.keys(en).length) jobs.push({ item, to: 'en', fields: en });
  }
  return jobs;
}

function apply(job, f, value) {
  const v = String(value).replace(/\s+/g, ' ').trim().slice(0, MAX[f]);
  if (!v) return false;
  if (job.to === 'he') {
    if (!isHebrew(v)) return false; // the model answered in the wrong language
    (job.item.he ||= {})[f] = v;
  } else {
    if (isHebrew(v) && (v.match(/[֐-׿]/g) || []).length > v.length / 3) return false;
    job.item[f] = v;
  }
  return true;
}

export function promptTranslate(batch, to) {
  const lang = to === 'he' ? 'Hebrew — natural, everyday Israeli Hebrew, no niqqud' : 'English — natural and concise';
  return {
    system: 'You translate short listings (events, places, movies, activity ideas) for a bilingual Hebrew/English things-to-do app in Israel. Reply with JSON only.',
    user: `Translate every field of every item into ${lang}.
Rules:
- Addresses: translate street and city names the way locals write them (e.g. "Jaffa Port, Tel Aviv-Yafo" ↔ "נמל יפו, תל אביב-יפו"); keep house numbers.
- Names of venues, places, brands and people: use the established name in the target language if one exists (e.g. "Tel Aviv Museum of Art" ↔ "מוזיאון תל אביב לאמנות"); otherwise transliterate. Never translate a name word by word into something odd.
- Movie titles: use the official title in the target language if you know it.
- Keep numbers, times, dates, prices, URLs, emoji and "(sample)"-style markers. Do not add or drop information. Keep it about as short as the source.
- Return {"items": [{"id": "...", <the same fields, translated>}]} with the same ids.
TARGET: ${to}
ITEMS:
${JSON.stringify(batch)}`,
  };
}

/**
 * Translate what's missing in `items` (mutated in place).
 * @returns {{ translated, cached, pending, failed, skipped, changed }} counts (items for translated/pending/failed, fields for cached/skipped)
 */
export async function translateItems(items, { ai, cache, budget, batchSize = 25, tier = 'free', today, log = () => {} }) {
  const stats = { translated: 0, cached: 0, pending: 0, failed: 0, skipped: 0, changed: false };
  const queue = { he: [], en: [] };
  for (const job of missing(items)) {
    const left = {};
    for (const [f, text] of Object.entries(job.fields)) {
      const hit = cache.entries[key(job.to, text)];
      if (hit?.v) { if (apply(job, f, hit.v)) { stats.cached++; stats.changed = true; } hit.at = today; }
      else if (hit?.miss >= 2) { hit.at = today; stats.skipped++; } // the model gave up on this one twice: stop paying for it
      else left[f] = text;
    }
    if (Object.keys(left).length) queue[job.to].push({ ...job, fields: left });
  }

  for (const to of ['he', 'en']) {
    const jobs = queue[to];
    while (jobs.length) {
      if (budget.left <= 0) { stats.pending += jobs.length; break; }
      const take = jobs.splice(0, Math.min(batchSize, budget.left));
      budget.left -= take.length;
      const batch = take.map((j, i) => ({ id: String(i), kind: j.item.kind, ...j.fields }));
      try {
        const out = extractJson(await ai.complete(promptTranslate(batch, to), { task: 'translate', tier, maxTokens: 8000 }));
        const byId = new Map((out.items || []).map((r) => [String(r.id), r]));
        take.forEach((job, i) => {
          const r = byId.get(String(i));
          let ok = false;
          for (const [f, text] of Object.entries(job.fields)) {
            const k = key(to, text);
            if (r?.[f] && apply(job, f, r[f])) { cache.entries[k] = { v: to === 'he' ? job.item.he[f] : job.item[f], at: today }; ok = true; }
            else cache.entries[k] = { v: null, at: today, miss: (cache.entries[k]?.miss || 0) + 1 };
          }
          if (ok) { stats.translated++; stats.changed = true; } else stats.failed++;
        });
      } catch (e) {
        log(`translate ${to}: ${e.message}`);
        stats.failed += take.length;
        stats.pending += jobs.length; // stop this language for this run; try again next time
        break;
      }
    }
  }
  return stats;
}
