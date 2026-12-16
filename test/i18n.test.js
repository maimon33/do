import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STRINGS, LABELS, t, setLang, label, loc, gematria, holidayName, bPrefix, fmt, registerLists } from '../web/js/i18n.js';
import { INTERESTS, MOODS, COMPANY, TRANSPORT, WHEN, DURATION, BUDGET } from '../shared/taxonomy.js';
import { run } from '../fetcher/run.mjs';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixtureNow } from './now.js';

const LISTS = { interests: INTERESTS, moods: MOODS, company: COMPANY, transport: TRANSPORT, when: WHEN, duration: DURATION, budget: BUDGET };
registerLists(LISTS);

test('every English string has a Hebrew translation (and the same {params})', () => {
  for (const [k, en] of Object.entries(STRINGS.en)) {
    assert.ok(k in STRINGS.he, `missing he: ${k}`);
    const params = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
    assert.equal(params(STRINGS.he[k]), params(en), `params differ: ${k}`);
  }
  for (const k of Object.keys(STRINGS.he)) assert.ok(k in STRINGS.en, `extra he key: ${k}`);
});

test('every taxonomy id has a Hebrew label', () => {
  for (const [list, items] of Object.entries(LISTS)) for (const { id } of items) assert.ok(LABELS.he[list]?.[id], `${list}.${id}`);
});

test('t / label / loc follow the language', () => {
  setLang('en');
  assert.equal(t('results.count', { n: 3, s: 2 }), '3 from 2 sources');
  assert.equal(label('interests', 'food'), 'Food');
  setLang('he');
  assert.equal(label('interests', 'food'), 'אוכל');
  assert.equal(t('nav.saved'), 'שמורים');
  assert.equal(loc({ title: 'Museum', he: { title: 'מוזיאון' } }, 'title'), 'מוזיאון');
  assert.equal(loc({ title: 'Museum' }, 'title'), 'Museum', 'falls back to English');
  assert.equal(holidayName('Chanukah'), 'חנוכה');
  assert.equal(bPrefix('סינמטק'), 'בסינמטק');
  assert.equal(bPrefix('Yes Planet'), 'ב-Yes Planet');
  assert.equal(fmt.km(0.45), '450 מ׳');
  assert.equal(fmt.min(75), '1 שע׳ 15 דק׳');
  setLang('en');
  assert.equal(fmt.min(75), '1 h 15 min');
});

test('gematria for Hebrew dates', () => {
  assert.equal(gematria(29), 'כ״ט');
  assert.equal(gematria(15), 'ט״ו');
  assert.equal(gematria(16), 'ט״ז');
  assert.equal(gematria(1), 'א׳');
  assert.equal(gematria(787), 'תשפ״ז');
});

test('Hebrew content flows from sources into items', async () => {
  const out = await mkdtemp(join(tmpdir(), 'do-'));
  await run({ fixtures: true, now: fixtureNow(), out, log: () => {}, force: true });
  const read = async (id) => JSON.parse(await readFile(join(out, `data/s/${id}.json`), 'utf8')).items;
  const museum = (await read('osm-culture')).find((i) => i.title === 'Tel Aviv Museum of Art');
  assert.equal(museum.he.title, 'מוזיאון תל אביב לאמנות');
  const candles = (await read('hebcal-il')).find((i) => i.tags?.includes('candles'));
  assert.match(candles.he.title, /^הדלקת נרות \d\d:\d\d$/);
  const movie = (await read('tmdb-il')).find((i) => i.id === 'tmdb-il:90003');
  assert.equal(movie.he.title, 'פיפ והדרקון מנייר (דוגמה)');
  assert.match(movie.he.subtitle, /אנימציה/);
  const ideas = await read('curated-ideas');
  assert.ok(ideas.every((i) => i.he?.title && i.he?.description), 'all curated ideas translated');
  const ai = await read('ai-ideas');
  assert.ok(ai.every((i) => i.he?.title));
});
