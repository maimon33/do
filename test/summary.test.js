import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summary } from '../fetcher/summary.mjs';

test('fetch summary: totals, AI line, one row per active source, disabled listed apart', () => {
  const t = '2026-12-10T12:00:00Z';
  const md = summary({
    run: { startedAt: t, trigger: 'push', durationMs: 678384, totals: { items: 120 }, ai: { free: { model: 'h' }, premium: { model: 's' }, usage: { calls: 3, cost: 0.01, byTask: { translate: { cost: 0.01 } } }, translate: { translated: 5, cached: 1, pending: 2 } } },
    sources: {
      a: { status: 'ok', lastRun: t, count: 100, durationMs: 2000, autoScore: 90, warnings: ['9 of 109 records outside the 30-day window or the area'], translation: { translated: 5, cached: 1, pending: 2 } },
      b: { status: 'error', lastRun: t, count: 20, error: 'HTTP 502 | busy', stale: true },
      c: { status: 'ok', lastRun: '2026-12-09T00:00:00Z', count: 7 },
      d: { status: 'disabled' },
    },
  });
  assert.match(md, /^### Fetch \(push\): 120 items in 11m 18s, 1 of 3 sources failed/);
  assert.match(md, /\*\*AI:\*\* h \/ s · 3 calls · ~\$0\.0100 \(translate \$0\.0100\) · translated 5, from cache 1, waiting 2/);
  assert.match(md, /\| ✅ \| a \| 100 \| 2\.0 s \| 90 \| 6 \/ 2 \|/);
  assert.match(md, /\| ❌ \| b \| 20 \|.*HTTP 502 \/ busy; kept previous files \|/);
  assert.match(md, /\| ⏭️ \| c \| 7 \|.*not due/);
  assert.match(md, /\nDisabled: d$/);
});
