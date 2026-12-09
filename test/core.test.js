import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeItem } from '../shared/schema.js';
import { computeWindow, eventSpan, availableDurations } from '../shared/time.js';
import { parseOpeningHours, openMinutes, closesAt } from '../shared/hours.js';
import { cityFor, cityInText, nearestCity } from '../shared/places.js';
import { withCity } from '../fetcher/run.mjs';
import { travel, km } from '../shared/geo.js';
import { osmTraits } from '../shared/taxonomy.js';

test('normalizeItem cleans and rejects', () => {
  assert.equal(normalizeItem({ kind: 'place' }, { source: 's' }), null, 'no title');
  assert.equal(normalizeItem({ kind: 'nope', title: 'x' }, { source: 's' }), null, 'bad kind');
  const it = normalizeItem({ kind: 'place', title: '  Museum   of  Art ', categories: ['art', 'bogus'], lat: '32.1', lon: 34.8, price: 7, url: 'javascript:alert(1)', indoor: null }, { source: 'osm' });
  assert.equal(it.title, 'Museum of Art');
  assert.deepEqual(it.categories, ['art']);
  assert.equal(it.lat, 32.1);
  assert.equal(it.price, 3);
  assert.equal(it.url, undefined, 'non-http urls dropped');
  assert.ok(!('indoor' in it), 'nulls compacted');
  assert.ok(it.id.startsWith('osm:'));
});

test('computeWindow: durations and "till" fallbacks', () => {
  const now = new Date(2026, 11, 9, 15, 0); // Wed 15:00
  const w = computeWindow({ when: 'now', duration: '2h' }, now);
  assert.equal(w.budget, 120);
  assert.equal(w.end.getHours(), 17);
  const noon = computeWindow({ when: 'now', duration: 'noon' }, now);
  assert.equal(noon.adjusted, true, 'till noon after noon is flagged');
  assert.equal(noon.end.getHours(), 23, '…and searches till midnight instead of pretending');
  assert.equal(computeWindow({ when: 'tomorrow', duration: 'noon' }, now).adjusted, false);
  const late = new Date(2026, 11, 9, 22, 5);
  assert.deepEqual(availableDurations({ when: 'today' }, late), ['1h', '2h', '3h', 'halfday', 'day']);
  assert.ok(availableDurations({ when: 'tomorrow' }, late).includes('noon'));
  const tonight = computeWindow({ when: 'tonight', duration: 'day' }, now);
  assert.equal(tonight.start.getHours(), 18);
});

test('computeWindow: weekend is Friday + Saturday', () => {
  const wed = new Date(2026, 11, 9, 10, 0);
  const w = computeWindow({ when: 'weekend', duration: 'day' }, wed);
  assert.equal(w.start.getDay(), 5);
  assert.equal(w.end.getDay(), 6);
  assert.equal(w.multiDay, true);
  const sat = new Date(2026, 11, 12, 11, 0);
  const w2 = computeWindow({ when: 'weekend', duration: '2h' }, sat);
  assert.equal(w2.start.getTime(), sat.getTime(), 'on Saturday the weekend starts now');
});

test('eventSpan: all-day ranges and default durations', () => {
  const s = eventSpan({ start: '2026-12-01', end: '2026-12-31', allDay: true });
  assert.equal(s.allDay, true);
  assert.equal(s.end.getDate(), 31);
  const t = eventSpan({ start: '2026-12-09T18:00:00.000Z', duration: 90 });
  assert.equal((t.end - t.start) / 60000, 90);
});

test('travel: modes, trains need stations both ends', () => {
  const home = { lat: 32.08, lon: 34.78 };
  const far = { lat: 31.785, lon: 35.205 }; // near Jerusalem Navon station
  assert.ok(km(home, far) > 50);
  assert.ok(travel(home, far, 'car').minutes > 60);
  assert.equal(travel(home, far, 'train', { stations: [] }), null, 'no stations, too far to walk');
  const stations = [{ lat: 32.0838, lon: 34.798, title: 'TLV' }, { lat: 31.7882, lon: 35.2027, title: 'JLM' }];
  const t = travel(home, far, 'train', { stations });
  assert.equal(t.mode, 'train');
  assert.deepEqual(t.via.map((s) => s.title), ['TLV', 'JLM']);
  assert.equal(travel(home, far, 'train', { stations, noTrains: true }).mode, 'walk', 'Shabbat: walking fallback');
  assert.equal(travel(home, far, 'home'), null);
});

test('osmTraits maps tags', () => {
  assert.equal(osmTraits({ amenity: 'cinema' }).categories[0], 'cinema');
  assert.equal(osmTraits({ historic: 'castle' }).categories[0], 'culture');
  assert.equal(osmTraits({ shop: 'bakery' }), null);
});

test('opening hours: OSM subset, past midnight, closed days', () => {
  const wed = (h, m = 0) => new Date(2026, 11, 9, h, m); // Wednesday
  const fri = (h, m = 0) => new Date(2026, 11, 11, h, m);
  const shuk = { hours: 'Su-Th 08:00-18:00; Fr 08:00-15:00' };
  assert.equal(openMinutes(shuk, wed(17), wed(19)), 60);
  assert.equal(openMinutes(shuk, fri(15, 30), fri(18)), 0);
  assert.equal(openMinutes(shuk, new Date(2026, 11, 12, 10), new Date(2026, 11, 12, 12)), 0, 'Saturday not listed = closed');
  const bar = { hours: 'Mo-Su 19:00-02:00' };
  assert.equal(openMinutes(bar, new Date(2026, 11, 10, 0, 30), new Date(2026, 11, 10, 1, 30)), 60, "yesterday's hours spill past midnight");
  assert.equal(closesAt(bar, wed(22)).getHours(), 2);
  assert.equal(openMinutes({ hours: '24/7' }, wed(3), wed(4)), 60);
  assert.equal(openMinutes({ hours: 'sunrise-sunset' }, wed(3), wed(4)), null, 'unknown formats are ignored');
  assert.equal(openMinutes({ hours: 'nonsense', slot: [10, 18] }, wed(17), wed(19)), 60, 'falls back to the typical slot');
  assert.equal(openMinutes({}, wed(1), wed(2)), null);
  assert.ok(parseOpeningHours('Mo-Fr 09:00-13:00,16:00-19:00; Sa off; PH off'));
});

test('cities: from text (en/he/aliases), else coordinates; events get field + tag', () => {
  assert.equal(cityInText('Jaffa Port, Tel Aviv-Yafo').en, 'Tel Aviv');
  assert.equal(cityInText('רחוב הרצל 1, ראשון לציון').en, 'Rishon LeZion');
  assert.equal(cityInText('Ramat HaSharon Sports Club').en, 'Ramat HaSharon', 'longest alias wins');
  assert.equal(cityInText('Lodge Hotel'), null, 'whole words only');
  assert.equal(nearestCity(32.0985, 34.81).en, 'Tel Aviv');
  assert.equal(nearestCity(30.0, 33.0), null, 'nothing within reach');
  assert.equal(cityFor({ address: 'somewhere', lat: 31.785, lon: 35.205 }).he, 'ירושלים');
  const ev = withCity({ kind: 'event', title: 'x', address: 'Yarkon Park, Tel Aviv', tags: ['music'] });
  assert.equal(ev.city, 'Tel Aviv');
  assert.equal(ev.he.city, 'תל אביב-יפו');
  assert.deepEqual(ev.tags, ['music', 'tel aviv']);
});
