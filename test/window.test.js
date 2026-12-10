import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inWindow, inArea } from '../fetcher/run.mjs';
import { validateRegistry } from '../fetcher/registry.mjs';

const now = new Date('2026-12-10T05:00:00Z');
const at = (d) => new Date(now.getTime() + d * 864e5).toISOString();

test('inWindow: keeps undated, ongoing, today and up to N days; drops past and beyond', () => {
  assert.equal(inWindow({ title: 'place' }, now, 30), true);
  assert.equal(inWindow({ start: at(29.9) }, now, 30), true);
  assert.equal(inWindow({ start: at(30.1) }, now, 30), false);
  assert.equal(inWindow({ start: at(15) }, now, 14), false);
  assert.equal(inWindow({ start: at(-1) }, now, 30), false, 'timed, already started, no end');
  assert.equal(inWindow({ start: at(-10), end: at(5) }, now, 30), true, 'exhibition still running');
  assert.equal(inWindow({ start: '2026-12-10', allDay: true }, now, 30), true, "today's all-day item");
  assert.equal(inWindow({ start: '2026-12-09', allDay: true }, now, 30), false, "yesterday's all-day item");
  assert.equal(inWindow({ kind: 'movie', start: at(-40) }, now, 30), true, 'movie already in cinemas');
  assert.equal(inWindow({ kind: 'movie', start: at(45) }, now, 30), false, 'movie released beyond the window');
});

test('inArea: coordinates must be inside the bbox; items without coordinates pass', () => {
  const area = { bbox: [29.45, 34.25, 33.35, 35.9] };
  assert.equal(inArea({ lat: 32.08, lon: 34.78 }, area), true, 'Tel Aviv');
  assert.equal(inArea({ lat: 51.5, lon: -0.12 }, area), false, 'London');
  assert.equal(inArea({ lat: 33.9, lon: 35.5 }, area), false, 'Beirut');
  assert.equal(inArea({ title: 'idea' }, area), true);
});

test('defaults.horizonDays must be 14-30', () => {
  const reg = (horizonDays) => ({ defaults: { horizonDays }, sources: [] });
  assert.deepEqual(validateRegistry(reg(30)), []);
  assert.deepEqual(validateRegistry(reg(14)), []);
  assert.equal(validateRegistry(reg(45)).length, 1);
  assert.equal(validateRegistry(reg(7)).length, 1);
});
