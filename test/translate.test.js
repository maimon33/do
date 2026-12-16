import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { missing, translateItems, wantsTranslation } from '../fetcher/translate.mjs';
import { createAi } from '../fetcher/ai/engine.mjs';
import { extractJson } from '../fetcher/ai/json.mjs';
import { normalizeItem } from '../shared/schema.js';
import { run } from '../fetcher/run.mjs';
import { fixtureNow } from './now.js';

// A fake model: answers translate prompts by prefixing, optionally in the wrong language or dropping ids.
function fakeAi({ mode = 'ok' } = {}) {
  const calls = [];
  return {
    calls,
    available: () => true,
    async complete({ user }) {
      calls.push(user);
      const to = /TARGET: (he|en)/.exec(user)[1];
      const items = JSON.parse(user.slice(user.indexOf('ITEMS:') + 6));
      if (mode === 'throw') throw new Error('overloaded');
      return JSON.stringify({ items: items.filter(() => mode !== 'drop').map((it) => ({ id: it.id, ...Object.fromEntries(['title', 'description'].filter((f) => it[f]).map((f) => [f, mode === 'wrong' || to === 'en' ? `EN ${it[f].length}` : `עב ${it[f]}`])) })) });
    },
  };
}
const today = '2026-12-09';

test('missing(): English-only → he, Hebrew-only → en, complete → nothing', () => {
  const en = normalizeItem({ kind: 'event', title: 'Jazz night', description: 'Open jam' }, { source: 's' });
  const he = normalizeItem({ kind: 'event', title: 'ערב ג׳אז' }, { source: 's' });
  const both = normalizeItem({ kind: 'event', title: 'Jazz', he: { title: 'ג׳אז' } }, { source: 's' });
  assert.equal(he.he.title, 'ערב ג׳אז', 'Hebrew main text is mirrored into he by normalizeItem');
  const jobs = missing([en, he, both]);
  assert.deepEqual(jobs.map((j) => [j.to, Object.keys(j.fields)]), [['he', ['title', 'description']], ['en', ['title']]]);
});

test('translateItems fills he and en, caches, and re-runs are free', async () => {
  const ai = fakeAi();
  const cache = { entries: {} };
  const items = [normalizeItem({ kind: 'event', title: 'Jazz night' }, { source: 's' }), normalizeItem({ kind: 'event', title: 'ערב ג׳אז' }, { source: 's' })];
  const st = await translateItems(items, { ai, cache, budget: { left: 100 }, today });
  assert.equal(st.translated, 2);
  assert.equal(items[0].he.title, 'עב Jazz night');
  assert.match(items[1].title, /^EN /);
  const again = [normalizeItem({ kind: 'event', title: 'Jazz night' }, { source: 's' })];
  const st2 = await translateItems(again, { ai, cache, budget: { left: 100 }, today });
  assert.equal(st2.cached, 1);
  assert.equal(ai.calls.length, 2, 'no new model call for a cached string');
  assert.equal(again[0].he.title, 'עב Jazz night');
});

test('budget caps a run; the rest waits', async () => {
  const items = Array.from({ length: 10 }, (_, i) => normalizeItem({ kind: 'idea', title: `Idea ${i}` }, { source: 's' }));
  const st = await translateItems(items, { ai: fakeAi(), cache: { entries: {} }, budget: { left: 4 }, batchSize: 3, today });
  assert.equal(st.translated, 4);
  assert.equal(st.pending, 6);
  assert.equal(items.filter((i) => i.he?.title).length, 4);
});

test('wrong-language answers are rejected; repeated misses stop being retried', async () => {
  const cache = { entries: {} };
  const mk = () => [normalizeItem({ kind: 'event', title: 'Untranslatable' }, { source: 's' })];
  const ai = fakeAi({ mode: 'wrong' });
  let st = await translateItems(mk(), { ai, cache, budget: { left: 9 }, today });
  assert.equal(st.failed, 1);
  st = await translateItems(mk(), { ai, cache, budget: { left: 9 }, today });
  assert.equal(st.failed, 1);
  st = await translateItems(mk(), { ai, cache, budget: { left: 9 }, today });
  assert.equal(st.skipped, 1, 'after two misses the string is skipped');
  assert.equal(ai.calls.length, 2);
});

test('a model error keeps items untranslated and pending', async () => {
  const items = [normalizeItem({ kind: 'event', title: 'A' }, { source: 's' }), normalizeItem({ kind: 'event', title: 'B' }, { source: 's' })];
  const st = await translateItems(items, { ai: fakeAi({ mode: 'throw' }), cache: { entries: {} }, budget: { left: 9 }, batchSize: 1, today });
  assert.equal(st.failed, 1);
  assert.equal(st.pending, 1);
  assert.ok(!items[0].he);
});

test('wantsTranslation: by kind unless the source says otherwise', () => {
  assert.equal(wantsTranslation({ kind: 'event' }), true);
  assert.equal(wantsTranslation({ kind: 'food' }), false);
  assert.equal(wantsTranslation({ kind: 'food', translate: 'on' }), true);
  assert.equal(wantsTranslation({ kind: 'event', translate: false }), false);
});

test('engine: tiers, defaults and fallbacks', async () => {
  assert.equal(createAi({ env: {} }).available(), false);
  const ai = createAi({ env: { ANTHROPIC_API_KEY: 'k' } });
  assert.deepEqual(ai.status(), { free: { configured: true, provider: 'anthropic', model: 'claude-haiku-5-5' }, premium: { configured: true, provider: 'anthropic', model: 'claude-sonnet-5-5' } });
  const custom = createAi({ env: { AI_FREE_PROVIDER: 'openai', AI_FREE_BASE_URL: 'http://ollama:11434/v1', AI_FREE_MODEL: 'llama3' } });
  assert.equal(custom.status().free.model, 'llama3');
  assert.equal(custom.status().premium.configured, false);
  await assert.rejects(createAi({ env: {} }).complete({ system: '', user: '' }), /No AI provider/);
});

test('extractJson tolerates prose and fences', () => {
  assert.deepEqual(extractJson('Sure! ```json\n{"items":[{"id":"0","title":"a }"}]}\n``` done'), { items: [{ id: '0', title: 'a }' }] });
});

test('fixtures run: Hebrew-only feed gets English, English feeds get Hebrew, usage recorded', async () => {
  const out = await mkdtemp(join(tmpdir(), 'do-'));
  const { health } = await run({ fixtures: true, now: fixtureNow(), out, log: () => {}, force: true });
  const read = async (id) => JSON.parse(await readFile(join(out, `data/s/${id}.json`), 'utf8')).items;
  const he = await read('demo-hebrew-feed');
  const standup = he.find((i) => i.he?.title?.startsWith('ערב סטנדאפ'));
  assert.equal(standup.title, 'Stand-up night in Florentin (sample)');
  assert.equal(standup.description, 'Four comedians, local beer and limited seating.');
  const jazz = (await read('demo-events')).find((i) => i.title.startsWith('Late-night jazz'));
  assert.equal(jazz.he.title, 'ג׳אם סשן לילי (דוגמה)');
  const food = await read('osm-food');
  assert.ok(food.every((i) => !i.he || i.he.title), 'places are not machine-translated by default');
  assert.ok(health.run.ai.usage.calls > 0);
  assert.ok(health.run.ai.translate.translated > 0);
  assert.equal(health.sources['demo-events'].translation.translated, 9);
  const cache = JSON.parse(await readFile(join(out, 'admin/data/translations.json'), 'utf8'));
  assert.ok(Object.keys(cache.entries).length > 10);
});
