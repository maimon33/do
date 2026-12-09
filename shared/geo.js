// Distances and rough travel times. No routing service: straight line × a detour factor.
import { TRANSPORT, byId } from './taxonomy.js';

const R = 6371;
const rad = (d) => (d * Math.PI) / 180;
const DETOUR = 1.3; // streets aren't straight

export function km(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return null;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function nearest(point, list) {
  let best = null, bestKm = Infinity;
  for (const p of list || []) {
    const d = km(point, p);
    if (d != null && d < bestKm) { best = p; bestKm = d; }
  }
  return best ? { item: best, km: bestKm } : null;
}

const WALK = byId(TRANSPORT, 'walk');
const walkMin = (k) => (k * DETOUR / WALK.speedKmh) * 60;

/**
 * One-way travel estimate.
 * @returns {{minutes:number, km:number, mode:string, via?:[station, station]}|null} null = not reachable this way
 */
export function travel(origin, dest, modeId, { stations = [], noTrains = false } = {}) {
  const d = km(origin, dest);
  if (d == null) return null;
  let mode = byId(TRANSPORT, modeId) || byId(TRANSPORT, 'car');
  if (mode.id === 'home') return null;
  // No trains or buses on Shabbat / holidays: fall back to walking distance.
  if (noTrains && (mode.id === 'train' || mode.id === 'transit')) mode = WALK;

  if (mode.id === 'train') {
    const a = nearest(origin, stations), b = nearest(dest, stations);
    if (a && b && a.km <= 2.5 && b.km <= 2 && a.item !== b.item) {
      const ride = (km(a.item, b.item) * 1.05 / mode.speedKmh) * 60;
      const minutes = walkMin(a.km) + ride + walkMin(b.km) + mode.overheadMin;
      return { minutes: Math.round(minutes), km: d, mode: 'train', via: [a.item, b.item] };
    }
    // no station pair: short hops on foot still work
    if (d <= 2) return { minutes: Math.round(walkMin(d)), km: d, mode: 'walk' };
    return null;
  }
  const minutes = (d * DETOUR / mode.speedKmh) * 60 + (d < 0.3 ? 0 : mode.overheadMin);
  return { minutes: Math.round(minutes), km: d, mode: mode.id };
}

