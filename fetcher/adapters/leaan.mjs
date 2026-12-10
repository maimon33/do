// Leaan (leaan.co.il) — Israeli ticketing: concerts, stand-up, theatre and lectures, kids' shows, football and
// basketball. Its homepage embeds every upcoming event in the Next.js page data (no key, undocumented).
import { cityInText } from '../../shared/places.js';

const BASE = 'https://www.leaan.co.il';
const CATS = { 3: ['music', 'events'], 5: ['sport', 'events'], 4: ['events', 'culture'], 1: ['culture', 'events'], 2: ['family', 'events'] };

export function eventsOf(html) {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  const events = m && JSON.parse(m[1])?.props?.pageProps?.initialState?.search?.events;
  if (!Array.isArray(events)) throw new Error('no event list in the Leaan page data: the site may have changed');
  return events;
}

export default {
  id: 'leaan',
  label: 'Leaan tickets',
  description: 'Concerts, stand-up, theatre, kids\' shows and matches sold on leaan.co.il, with ticket links.',
  kinds: ['event'],
  configSchema: {},
  async fetch(source, { http }) {
    return eventsOf(await http.text(`${BASE}/`, { fixture: 'leaan-home.html' }))
      .filter((e) => e.active && !e.subscription && !e.is_soldout && e.event_start && !(e.event_end - e.event_start > 2 * 86400))
      .map((e) => {
        const cats = Object.keys(e.categories || {});
        const place = cityInText(e.location?.city);
        const sport = cats.includes('5');
        const kids = cats.includes('2');
        return {
          id: String(e.id),
          kind: 'event',
          title: e.name,
          subtitle: e.location?.name,
          start: new Date(e.event_start * 1000).toISOString(),
          end: e.event_end > e.event_start ? new Date(e.event_end * 1000).toISOString() : undefined,
          url: `${BASE}/events/${encodeURIComponent(e.name.replace(/\s+/g, '-'))}/${e.id}`,
          image: e.vivenu_image || undefined,
          address: [e.location?.street, e.location?.city].filter(Boolean).join(', '),
          city: place?.en || e.location?.city,
          lat: place?.lat,
          lon: place?.lon,
          categories: [...new Set(cats.flatMap((c) => CATS[c] || []))].concat(cats.length ? [] : ['events']),
          moods: ['social', 'festive'],
          audience: kids ? ['kids'] : undefined,
          indoor: sport ? undefined : true,
          price: e.starting_price ? (e.starting_price > 250 ? 3 : e.starting_price > 80 ? 2 : 1) : null,
          tags: ['leaan'],
          he: { title: e.name, subtitle: e.location?.name, city: place?.he || e.location?.city },
        };
      });
  },
};
