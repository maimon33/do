import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run, writeItems } from '../fetcher/run.mjs';
import { validateRegistry } from '../fetcher/registry.mjs';
import { parseIcs, icsDate } from '../fetcher/lib/ics.mjs';
import { expandDates } from '../fetcher/http.mjs';
import { parseFilter } from '../fetcher/adapters/overpass.mjs';
import { fixtureNow } from './now.js';

const quiet = () => {};

test('fixtures run publishes every enabled source', async () => {
  const out = await mkdtemp(join(tmpdir(), 'do-'));
  const { manifest, health } = await run({ fixtures: true, now: fixtureNow(), out, log: quiet, force: true });
  assert.equal(health.run.totals.errors, 0);
  const ids = manifest.sources.map((s) => s.id);
  for (const id of ['hebcal-il', 'osm-culture', 'osm-food', 'curated-ideas', 'demo-events']) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes('ticketmaster-il'), 'disabled sources are not published');
  const culture = JSON.parse(await readFile(join(out, 'data/s/osm-culture.json'), 'utf8'));
  assert.ok(culture.items.every((i) => i.kind === 'place'), 'overpass post-filter keeps only requested tags');
  assert.ok(culture.items.some((i) => i.title === 'Tel Aviv Museum of Art'));
  for (const id of ['demo-events', 'demo-ticketmaster', 'demo-hebrew-feed']) {
    const evs = JSON.parse(await readFile(join(out, `data/s/${id}.json`), 'utf8')).items;
    assert.ok(evs.every((e) => e.city && e.he?.city && e.tags.includes(e.city.toLowerCase())), `${id}: every event has a city tag`);
  }
  const weather = manifest.sources.find((s) => s.id === 'open-meteo');
  assert.match(weather.client.urlTemplate, /\{lat\}/);
  const adapters = JSON.parse(await readFile(join(out, 'admin/data/adapters.json'), 'utf8'));
  assert.ok(adapters.find((a) => a.id === 'overpass').configSchema.filters);
});

test('a failing source keeps serving its previous items', async () => {
  const out = await mkdtemp(join(tmpdir(), 'do-'));
  const reg = join(out, 'sources.json');
  const write = (url) => writeFile(reg, JSON.stringify({ sources: [{ id: 'cal', name: 'Cal', adapter: 'ical', kind: 'event', everyHours: 0, config: { url } }] }));
  await write('https://example.com/a.ics');
  await run({ fixtures: true, now: fixtureNow(), out, registryPath: reg, log: quiet });
  await write('');
  const { manifest, health } = await run({ fixtures: true, now: fixtureNow(), out, registryPath: reg, log: quiet });
  assert.equal(health.sources.cal.status, 'error');
  assert.match(health.sources.cal.error, /url is required/);
  const entry = manifest.sources.find((s) => s.id === 'cal');
  assert.equal(entry.stale, true);
  assert.ok(entry.count > 0);
  assert.equal(health.sources.cal.history.length, 2);
  assert.ok(health.sources.cal.autoScore < 100);
});

test('large geo sources are split into tiles', async () => {
  const out = await mkdtemp(join(tmpdir(), 'do-'));
  const items = Array.from({ length: 2000 }, (_, i) => ({ id: `x:${i}`, kind: 'food', title: `F${i}`, lat: 31 + (i % 4) * 0.6, lon: 34.5 + (i % 3) * 0.6 }));
  const files = await writeItems(join(out), 'big', items);
  assert.ok(files.length > 1);
  assert.ok(files.every((f) => f.bbox && f.path.startsWith('s/big.t')));
  assert.equal(files.reduce((n, f) => n + f.count, 0), 2000);
  assert.ok((await readdir(join(out, 's'))).length === files.length);
});

test('registry validation', () => {
  assert.deepEqual(validateRegistry({ sources: [{ id: 'ok-id', name: 'x', adapter: 'ical' }] }), []);
  const errs = validateRegistry({ sources: [{ id: 'Bad Id', name: '', adapter: 'nope', weight: 300 }, { id: 'a1', name: 'a', adapter: 'ical' }, { id: 'a1', name: 'b', adapter: 'ical' }] });
  assert.ok(errs.some((e) => /lowercase/.test(e)));
  assert.ok(errs.some((e) => /unknown adapter/.test(e)));
  assert.ok(errs.some((e) => /weight/.test(e)));
  assert.ok(errs.some((e) => /duplicate/.test(e)));
});

test('ics: TZID, UTC, all-day, folding, escapes', () => {
  const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;TZID=Asia/Jerusalem:20260710T200000\r\nSUMMARY:Summer\\, night\r\n show\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20261224\r\nSUMMARY:All day\r\nEND:VEVENT\r\nEND:VCALENDAR';
  const [a, b] = parseIcs(ics);
  assert.equal(a.SUMMARY, 'Summer, nightshow');
  assert.equal(icsDate(a.DTSTART, 'UTC').iso, '2026-07-10T17:00:00.000Z', 'IDT is UTC+3');
  assert.deepEqual(icsDate(b.DTSTART, 'UTC'), { iso: '2026-12-24', allDay: true });
  assert.equal(icsDate({ value: '20261209T100000Z' }, 'Asia/Jerusalem').iso, '2026-12-09T10:00:00.000Z');
});

test('fixture date placeholders', () => {
  const now = new Date(2026, 11, 9, 12); // Wednesday
  assert.equal(expandDates('{{date:+1}}', now), '2026-12-10');
  assert.equal(expandDates('{{ics:+0T2030}}', now), '20261209T203000');
  assert.equal(expandDates('{{fri:T1617}}', now), '2026-12-11T16:17:00');
  assert.equal(expandDates('{{sat:T1717}}', now), '2026-12-12T17:17:00');
});

test('overpass filter parser', () => {
  assert.equal(parseFilter('["amenity"="cinema"]')({ amenity: 'cinema' }), true);
  assert.equal(parseFilter('["leisure"="park"]["name"]')({ leisure: 'park' }), false);
  assert.equal(parseFilter('["railway"="station"]["operator"~"Israel"]')({ railway: 'station', operator: 'Israel Railways' }), true);
});
