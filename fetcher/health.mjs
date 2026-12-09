// Source quality, measured. autoScore 0-100 blends:
//   reliability  share of recent runs that succeeded          40%
//   freshness    time since the last success vs. its schedule 25%
//   completeness useful fields present per item               20%
//   volume       has a sensible number of items               15%
// The client ranks with  weight × (0.5 + 0.5 × autoScore/100)  so a flaky source sinks but never vanishes
// because of the score alone (disable it in the admin for that).

export function scoreHealth(h, now, src) {
  const hist = h.history || [];
  const recent = hist.slice(-20);
  const successRate = recent.length ? recent.filter((r) => r.ok).length / recent.length : null;
  const ageH = h.lastSuccess ? (now - new Date(h.lastSuccess)) / 3600e3 : Infinity;
  const every = Math.max(1, src.everyHours ?? 6);
  const freshness = ageH <= every * 1.5 ? 1 : ageH === Infinity ? 0 : Math.max(0, 1 - (ageH - every * 1.5) / (every * 6));
  const completeness = h.completeness ?? 0.5;
  const volume = src.adapter === 'client' ? 1 : h.count >= 10 ? 1 : h.count > 0 ? 0.6 : 0;
  const autoScore = successRate == null && !h.lastSuccess ? null
    : Math.round(100 * (0.4 * (successRate ?? 0) + 0.25 * freshness + 0.2 * completeness + 0.15 * volume));
  const stale = h.lastSuccess && ageH > every * 3;
  return { successRate: successRate == null ? null : Math.round(successRate * 100) / 100, autoScore, freshness: Math.round(freshness * 100) / 100, stale: !!stale };
}

export function effectiveWeight(src, h) {
  const w = (src.weight ?? 50) / 100;
  const q = h?.autoScore == null ? 0.7 : h.autoScore / 100;
  return Math.round(w * (0.5 + 0.5 * q) * 100) / 100;
}
