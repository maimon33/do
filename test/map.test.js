import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapPoints, pointOf } from '../web/js/mappoints.js';

const r = (id, lat, lon, extra = {}) => ({ item: { id, lat, lon, ...extra }, reasons: [] });

test('pointOf: own place, else the cinema a movie is suggested at, else nothing', () => {
  assert.deepEqual(pointOf(r('a', 32.08, 34.78)), { lat: 32.08, lon: 34.78 });
  assert.deepEqual(pointOf({ item: { id: 'm', kind: 'movie' }, travel: { at: { lat: 32.1, lon: 34.8 } } }), { lat: 32.1, lon: 34.8 });
  assert.equal(pointOf({ item: { id: 'i', kind: 'idea' } }), null);
  assert.equal(pointOf({ id: 'bare', lat: 31.7, lon: 35.2 }).lat, 31.7); // saved items come as plain items too
});

test('mapPoints groups results at the same spot, keeps rank order, counts the ones without a place', () => {
  const results = [
    r('top', 32.0809, 34.7806),
    { item: { id: 'idea' } },
    r('film1', 32.1, 34.8),
    r('near-top', 32.08091, 34.78062), // ~2 m from "top": same pin
    { item: { id: 'film2', kind: 'movie' }, travel: { at: { lat: 32.1, lon: 34.8 } } },
  ];
  const { groups, off } = mapPoints(results);
  assert.equal(off, 1);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.map((g) => g.rank), [0, 2]);
  assert.deepEqual(groups[0].results.map((x) => x.item.id), ['top', 'near-top']);
  assert.deepEqual(groups[1].results.map((x) => x.item.id), ['film1', 'film2']);
});

test('mapPoints with nothing on the map', () => {
  assert.deepEqual(mapPoints([{ item: { id: 'x' } }]), { groups: [], off: 1 });
  assert.deepEqual(mapPoints([]), { groups: [], off: 0 });
});
