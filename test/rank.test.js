import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rank, restPeriods, holidayKey, lateForKids } from '../shared/rank.js';
import { computeWindow } from '../shared/time.js';

const now = new Date(2026, 11, 9, 11, 0); // Wed 11:00
const origin = { lat: 32.08, lon: 34.78 };
const P = (o) => ({ source: 's', kind: 'place', lat: 32.075, lon: 34.775, duration: 60, ...o, id: `s:${o.title}` });
const base = (over = {}) => ({ window: computeWindow({ when: 'today', duration: '3h' }, now), origin, transport: 'car', interests: [], moods: [], company: [], budget: 'any', now, ...over });
const titles = (res) => res.map((r) => r.item.title);

test('kids hide adult places and boost family ones', () => {
  const items = [P({ title: 'Bar', adult: true, categories: ['nightlife'] }), P({ title: 'Zoo', categories: ['family'], audience: ['kids'] })];
  const r = rank(items, base({ company: ['kids'], window: computeWindow({ when: 'tonight', duration: '3h' }, now) }));
  assert.ok(!titles(r).includes('Bar'));
});

test('interests filter; events match "events"; movies match "cinema"', () => {
  const items = [P({ title: 'Museum', categories: ['culture'] }), P({ title: 'Cafe', kind: 'food', categories: ['food'] }), P({ title: 'Cinema', categories: ['cinema'] }),
    { id: 's:m', source: 's', kind: 'movie', title: 'Film', categories: ['cinema'], start: '2026-12-01', allDay: true, duration: 120 }];
  assert.deepEqual(titles(rank(items, base({ interests: ['food'] }))), ['Cafe']);
  const cine = titles(rank(items, base({ interests: ['cinema'] })));
  assert.ok(cine.includes('Film') && cine.includes('Cinema'));
});

test('events must fall in the window', () => {
  const items = [
    { id: 's:a', source: 's', kind: 'event', title: 'Now-ish', start: new Date(2026, 11, 9, 12, 0).toISOString(), end: new Date(2026, 11, 9, 13, 0).toISOString(), lat: 32.07, lon: 34.78 },
    { id: 's:b', source: 's', kind: 'event', title: 'Next week', start: new Date(2026, 11, 16, 12, 0).toISOString(), lat: 32.07, lon: 34.78 },
  ];
  assert.deepEqual(titles(rank(items, base())), ['Now-ish']);
});

test('staying in shows only home ideas', () => {
  const items = [P({ title: 'Park', categories: ['nature'] }), { id: 's:i', source: 's', kind: 'idea', title: 'Bake', categories: ['home', 'food'], duration: 60 }, { id: 's:j', source: 's', kind: 'idea', title: 'Hike', categories: ['nature'], duration: 60 }];
  assert.deepEqual(titles(rank(items, base({ transport: 'home' }))), ['Bake']);
});

test('rain pushes outdoor below indoor', () => {
  const items = [P({ title: 'Beach', indoor: false, categories: ['beach'], weather: 'sun' }), P({ title: 'Gallery', indoor: true, categories: ['art'] })];
  const r = rank(items, base({ weather: { rainProb: 80, maxTemp: 16, minTemp: 12 }, seed: 3 }));
  assert.equal(r[0].item.title, 'Gallery');
  assert.ok(r[0].reasons.some((x) => x.k === 'indoorsRain'));
});

test('too far for the time budget is dropped', () => {
  const items = [P({ title: 'Eilat', lat: 29.55, lon: 34.95 }), P({ title: 'Near' })];
  assert.deepEqual(titles(rank(items, base({ window: computeWindow({ when: 'now', duration: '1h' }, now) }))), ['Near']);
});

test('budget caps price', () => {
  const items = [P({ title: 'Spa', price: 3 }), P({ title: 'Park', price: 0 })];
  assert.deepEqual(titles(rank(items, base({ budget: 'free' }))), ['Park']);
});

test('closed places vanish (typical hours)', () => {
  const items = [P({ title: 'Museum', slot: [10, 18], categories: ['culture'] }), P({ title: 'Bar', slot: [18, 26], categories: ['nightlife'] })];
  const late = new Date(2026, 11, 9, 20, 30);
  assert.deepEqual(titles(rank(items, base({ now: late, window: computeWindow({ when: 'now', duration: '2h' }, late) }))), ['Bar']);
});

test('holiday items get a boost and a reason', () => {
  const items = [{ id: 's:h', source: 's', kind: 'idea', title: 'Sufganiyot', categories: ['food'], holidays: ['Chanukah'], duration: 60 }];
  const r = rank(items, base({ holidays: [{ title: 'Chanukah: 6 Candles' }] }));
  assert.ok(r[0].reasons.some((x) => x.k === 'holiday' && x.p.name === 'Chanukah'));
  assert.equal(holidayKey('Erev Chanukah'), holidayKey('Chanukah: 1 Candle'));
});

test('restPeriods pairs candles with havdalah; Shabbat stops trains', () => {
  const rest = restPeriods([
    { kind: 'holiday', title: 'Candle lighting', start: new Date(2026, 11, 11, 16, 17).toISOString(), tags: ['candles'] },
    { kind: 'holiday', title: 'Havdalah', start: new Date(2026, 11, 12, 17, 17).toISOString(), tags: ['havdalah'] },
  ]);
  assert.equal(rest.length, 1);
  const sat = new Date(2026, 11, 12, 10, 0);
  const stations = [{ lat: 32.0838, lon: 34.798, title: 'A' }, { lat: 31.7882, lon: 35.2027, title: 'B' }];
  const jlm = P({ title: 'Jerusalem', lat: 31.78, lon: 35.21 });
  const ctx = base({ now: sat, transport: 'train', stations, rest, window: computeWindow({ when: 'now', duration: 'day' }, sat) });
  assert.deepEqual(titles(rank([jlm], ctx)), [], 'no train to Jerusalem on Shabbat');
  const fri = new Date(2026, 11, 11, 9, 0);
  assert.deepEqual(titles(rank([jlm], { ...ctx, now: fri, window: computeWindow({ when: 'now', duration: 'day' }, fri) })), ['Jerusalem']);
});

test('diversity: no more than a few of one category on top', () => {
  const items = Array.from({ length: 12 }, (_, i) => P({ title: `Cafe ${i}`, kind: 'food', categories: ['food'] })).concat([P({ title: 'Museum', categories: ['culture'] })]);
  const top5 = titles(rank(items, base({ limit: 5 })));
  assert.ok(top5.includes('Museum'));
});

test('real opening hours beat typical ones, counted from arrival, with an "open till" chip', () => {
  const at1730 = new Date(2026, 11, 9, 17, 30);
  const items = [
    P({ title: 'Closes at 18', kind: 'food', hours: 'Mo-Su 08:00-18:00', slot: [12, 23] }),
    P({ title: 'Open late', kind: 'food', hours: 'Mo-Su 12:00-23:00' }),
  ];
  const r = rank(items, base({ now: at1730, window: computeWindow({ when: 'now', duration: '2h' }, at1730) }));
  assert.deepEqual(titles(r), ['Open late'], 'only ~20 min left after arriving: not worth it');
  const now11 = new Date(2026, 11, 9, 11, 0);
  const r2 = rank(items, base({ now: now11, window: computeWindow({ when: 'now', duration: 'day' }, now11) }));
  assert.ok(r2.find((x) => x.item.title === 'Closes at 18').reasons.some((x) => x.k === 'openUntil'));
  const at9 = new Date(2026, 11, 9, 9, 0);
  const r3 = rank([P({ title: 'Opens at 10', kind: 'food', hours: 'Mo-Su 10:00-23:00' }), ...items], base({ now: at9, window: computeWindow({ when: 'now', duration: '3h' }, at9) }));
  assert.equal(r3.find((x) => x.item.title === 'Opens at 10').reasons.find((x) => x.k === 'opensAt')?.p.time.getHours(), 10);
  assert.ok(!r3.some((x) => x.item.title === 'Open late'), 'opens at 12: too little of a 9–12 window');
});

test('ideas have sensible hours: no sunset walks at 22:05', () => {
  const late = new Date(2026, 11, 9, 22, 5);
  const items = [
    { id: 's:a', source: 's', kind: 'idea', title: 'Sunset walk', categories: ['nature'], slot: [15, 19], duration: 60 },
    { id: 's:b', source: 's', kind: 'idea', title: 'Stargazing', categories: ['nature'], slot: [19, 26], duration: 90 },
    { id: 's:c', source: 's', kind: 'idea', title: 'Picnic (no hours: 8-22)', categories: ['nature'], duration: 60 },
  ];
  assert.deepEqual(titles(rank(items, base({ now: late, window: computeWindow({ when: 'now', duration: '2h' }, late) }))), ['Stargazing']);
});

test('kids: nothing after bedtime, and evening plans stop at 20:30', () => {
  const late = new Date(2026, 11, 9, 22, 5);
  const wLate = computeWindow({ when: 'now', duration: '2h' }, late);
  assert.equal(lateForKids(wLate, ['kids']), true);
  assert.equal(lateForKids(wLate, ['friends']), false);
  assert.deepEqual(rank([P({ title: 'Playground', categories: ['family'] })], base({ now: late, company: ['kids'], window: wLate })), []);
  const six = new Date(2026, 11, 9, 18, 0);
  const items = [
    { id: 's:e1', source: 's', kind: 'event', title: 'Show at 18:30', start: new Date(2026, 11, 9, 18, 30).toISOString(), end: new Date(2026, 11, 9, 19, 30).toISOString(), lat: 32.07, lon: 34.78, audience: ['kids'] },
    { id: 's:e2', source: 's', kind: 'event', title: 'Show at 21:00', start: new Date(2026, 11, 9, 21, 0).toISOString(), lat: 32.07, lon: 34.78, audience: ['kids'] },
  ];
  assert.deepEqual(titles(rank(items, base({ now: six, company: ['kids'], window: computeWindow({ when: 'now', duration: 'day' }, six) }))), ['Show at 18:30']);
  assert.equal(rank(items, base({ now: six, company: ['friends'], window: computeWindow({ when: 'now', duration: 'day' }, six) })).length, 2);
});

test('movies with showtimes: next reachable screening that ends in the window, with a "starts at" chip', () => {
  const M = (title, ...times) => ({ id: `s:${title}`, source: 's', kind: 'movie', title, categories: ['cinema'], lat: 32.075, lon: 34.775, duration: 110, indoor: true,
    showtimes: times.map(([h, m]) => ({ at: new Date(2026, 11, 9, h, m).toISOString() })) });
  const items = [M('Soon', [10, 0], [11, 40], [19, 0]), M('Tonight', [20, 0]), M('Gone', [9, 0]), M('Too late to finish', [13, 30])];
  const r = rank(items, base());
  assert.deepEqual(titles(r), ['Soon']);
  const chip = r[0].reasons.find((x) => x.k === 'startsAt');
  assert.equal(chip.p.time.getHours() * 60 + chip.p.time.getMinutes(), 11 * 60 + 40);
});
