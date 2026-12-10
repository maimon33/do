import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHttp, eachLimit } from '../fetcher/http.mjs';
import { normalizeItem } from '../shared/schema.js';
import planet, { israelTime } from '../fetcher/adapters/planet.mjs';
import seret, { parseRows, options } from '../fetcher/adapters/seret.mjs';

const http = createHttp({ fixtures: true });
const fixture = (f) => readFile(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

test('schema keeps showtimes sorted, deduped, valid only', () => {
  const it = normalizeItem({ kind: 'movie', title: 'X', showtimes: [{ at: '2026-12-11T18:00:00Z', url: 'javascript:x' }, { at: 'nope' }, { at: '2026-12-11T10:00:00Z', tags: ['IMAX'] }, { at: '2026-12-11T18:00:00Z' }] }, { source: 's' });
  assert.deepEqual(it.showtimes, [{ at: '2026-12-11T10:00:00.000Z', tags: ['imax'] }, { at: '2026-12-11T18:00:00.000Z' }]);
});

test('israelTime handles winter and summer offsets', () => {
  assert.equal(israelTime('2026-12-11T10:30:00'), '2026-12-11T08:30:00.000Z');
  assert.equal(israelTime('2026-07-11T10:30:00'), '2026-07-11T07:30:00.000Z');
});

test('planet: one item per film per cinema, booking links, sold-out has no link, English titles', async () => {
  const items = await planet.fetch({ config: {} }, { http, now: new Date() });
  assert.equal(items.length, 4);
  const fish = items.find((i) => i.id === '7942d2r-1025');
  assert.equal(fish.title, 'THE POUT POUT FISH');
  assert.equal(fish.he.subtitle, 'פלאנט אילון');
  assert.equal(fish.city, 'Ramat Gan');
  assert.ok(fish.categories.includes('family') && fish.audience.includes('kids'));
  assert.ok(fish.showtimes.every((s) => s.url?.startsWith('https://tickets5.planetcinema.co.il/')));
  assert.ok(items.some((i) => i.showtimes.some((s) => !s.url)), 'sold-out screening keeps its time without a link');
});

test('planet: partial failures warn, total failure throws, a changed API is named', async () => {
  const flaky = { json: async (url, o) => { if (url.includes('/1073/')) throw new Error('HTTP 502'); return http.json(url, o); } };
  const warnings = [];
  const items = await planet.fetch({ config: {} }, { http: flaky, now: new Date(), warn: (m) => warnings.push(m) });
  assert.equal(items.length, 2);
  assert.match(warnings[0], /requests failed.*502/);
  const down = { json: async (url, o) => { if (url.includes('film-events')) throw new Error('timeout'); return http.json(url, o); } };
  await assert.rejects(planet.fetch({ config: {} }, { http: down, now: new Date() }), /all Planet requests failed/);
  await assert.rejects(planet.fetch({ config: {} }, { http: { json: async () => ({ cinemas: [] }) }, now: new Date() }), /API may have changed/);
});

test('seret: rows with several cinemas per time, after-midnight marker, options parsing', async () => {
  const rows = parseRows(await fixture('seret-rows.html'));
  const at11 = rows.filter((r) => r.time.join(':') === '11:0');
  assert.ok(new Set(at11.map((r) => r.tid)).size >= 2, 'one row, two cinemas');
  assert.ok(rows.some((r) => r.late && r.time[0] === 0));
  assert.deepEqual(options(await fixture('seret-table.html'), 'f_areaId').map((o) => o.value), ['41', '37']);
});

test('seret: skips Planet, places cinemas by city, English titles from now-playing cards', async () => {
  const warnings = [];
  const items = await seret.fetch({ config: {} }, { http, warn: (m) => warnings.push(m) });
  assert.ok(items.length > 0 && !items.some((i) => /פלאנט/.test(i.subtitle)));
  const lev = items.find((i) => i.subtitle === 'לב תל-אביב');
  assert.equal(lev.city, 'Tel Aviv');
  assert.ok(items.some((i) => i.he.subtitle === 'רב-חן גבעתיים' && i.city === 'Givatayim'));
  assert.ok(items.some((i) => i.title !== i.he.title), 'some English titles');
  assert.deepEqual(warnings, []);
});

test('seret: a broken layout is an error, not an empty success', async () => {
  await assert.rejects(seret.fetch({ config: {} }, { http: { text: async () => '<html>maintenance</html>' } }), /layout changed/);
});

test('eachLimit runs everything, caps concurrency, collects errors', async () => {
  let live = 0, peak = 0;
  const errors = await eachLimit([1, 2, 3, 4, 5, 6], 2, async (x) => { live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 5)); live--; if (x % 3 === 0) throw new Error(`bad ${x}`); });
  assert.equal(peak, 2);
  assert.deepEqual(errors.map((e) => e.x), [3, 6]);
});
