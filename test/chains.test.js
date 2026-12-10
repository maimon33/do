import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHttp } from '../fetcher/http.mjs';
import planet from '../fetcher/adapters/planet.mjs';
import hotcinema from '../fetcher/adapters/hotcinema.mjs';
import leaan from '../fetcher/adapters/leaan.mjs';

const http = createHttp({ fixtures: true });

test('planet adapter serves Rav-Hen with its own path and name', async () => {
  const urls = [];
  const spy = { json: async (url, o) => { urls.push(url); return http.json(url, o); } };
  const items = await planet.fetch({ config: { base: 'https://www.rav-hen.co.il', path: 'rh', tenant: '10104', brand: 'Rav-Hen' } }, { http: spy, now: new Date() });
  assert.ok(urls.every((u) => u.startsWith('https://www.rav-hen.co.il/rh/data-api-service/v1/quickbook/10104/')));
  assert.ok(items.every((i) => i.subtitle.startsWith('Rav-Hen ') && i.tags.includes('ravhen')));
});

test('hotcinema: merges screening types per film, keeps 7 days, books per screening, places theaters', async () => {
  const warnings = [];
  const items = await hotcinema.fetch({ config: {} }, { http, now: new Date(), warn: (m) => warnings.push(m) });
  assert.equal(items.length, 3);
  const bank = items.find((i) => i.id === '3747-1');
  assert.equal(bank.city, "Modi'in");
  assert.equal(bank.showtimes.length, 2, 'the screening 20 days out is dropped');
  assert.equal(bank.showtimes.find((s) => s.url.endsWith('eventId=1003')).tags.join(), '3d,vip,subtitled');
  assert.match(bank.image, /\/images\/Bank-A\.jpg/);
  assert.ok(items.find((i) => i.id === '3979-1').audience.includes('kids'));
  assert.equal(items.find((i) => i.id === '2973-1').kind, 'event', 'stand-up nights are events');
  assert.ok(warnings.some((w) => /no town for Hot Cinema theater/.test(w)));
});

test('hotcinema: a changed homepage is an error', async () => {
  const broken = { text: async () => '<html></html>', json: http.json };
  await assert.rejects(hotcinema.fetch({ config: {} }, { http: broken, now: new Date() }), /layout may have changed/);
});

test('leaan: events with venue, city, categories and ticket link; skips season tickets and sold-out', async () => {
  const items = await leaan.fetch({ config: {} }, { http });
  assert.deepEqual(items.map((i) => i.id), ['5709', '7218', '6000']);
  const show = items[0];
  assert.equal(show.city, 'Givatayim');
  assert.equal(show.subtitle, 'תיאטרון גבעתיים');
  assert.equal(show.url, 'https://www.leaan.co.il/events/%D7%93%D7%A8%D7%95%D7%A8-%D7%A7%D7%A8%D7%9F/5709');
  assert.equal(show.start, '2026-12-31T17:00:00.000Z');
  assert.deepEqual(items[1].categories, ['sport', 'events']);
  assert.ok(items[2].audience.includes('kids') && items[2].lat === undefined);
  await assert.rejects(leaan.fetch({ config: {} }, { http: { text: async () => '<html></html>' } }), /site may have changed/);
});
