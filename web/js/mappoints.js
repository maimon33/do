// Pure helpers for the results map (no DOM, no Leaflet), so they can be tested in Node.

/** Where a result goes on the map: the item's own place, else the place it is suggested at (a movie's cinema). */
export function pointOf(r) {
  const it = r.item || r;
  if (it.lat != null && it.lon != null) return { lat: it.lat, lon: it.lon };
  const at = r.travel?.at;
  if (at?.lat != null && at?.lon != null) return { lat: at.lat, lon: at.lon };
  return null;
}

/**
 * Results (in rank order) -> pins. Results within ~10 m share one pin (several films at one cinema,
 * events at one venue). Each group keeps its results in rank order; `rank` is its best position.
 * @returns {{ groups: { key: string, lat: number, lon: number, rank: number, results: object[] }[], off: number }}
 */
export function mapPoints(results) {
  const byKey = new Map();
  let off = 0;
  results.forEach((r, i) => {
    const p = pointOf(r);
    if (!p) { off++; return; }
    const key = `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
    let g = byKey.get(key);
    if (!g) byKey.set(key, (g = { key, lat: p.lat, lon: p.lon, rank: i, results: [] }));
    g.results.push(r);
  });
  return { groups: [...byKey.values()], off };
}
