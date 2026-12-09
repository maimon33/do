// Ticketmaster Discovery API. Needs TICKETMASTER_API_KEY. Coverage outside the US/EU varies: check the
// health page after enabling.
const SEGMENT = { Music: ['music', 'events'], Sports: ['sport', 'events'], 'Arts & Theatre': ['culture', 'art', 'events'], Film: ['cinema', 'events'], Family: ['family', 'events'] };

export default {
  id: 'ticketmaster',
  label: 'Ticketmaster events',
  description: 'Concerts, shows and sports from the Ticketmaster Discovery API.',
  kinds: ['event'],
  needsEnv: ['TICKETMASTER_API_KEY'],
  configSchema: {
    countryCode: { type: 'string', label: 'Country code', default: 'IL' },
    size: { type: 'number', label: 'Max events', default: 200 },
    keyword: { type: 'string', label: 'Keyword filter', default: '' },
  },
  async fetch(source, { http, env }) {
    const c = { countryCode: 'IL', size: 200, ...source.config };
    if (!env.TICKETMASTER_API_KEY && !http.fixtures) throw new Error('set TICKETMASTER_API_KEY');
    const q = new URLSearchParams({ apikey: env.TICKETMASTER_API_KEY || 'x', countryCode: c.countryCode, size: String(Math.min(200, c.size)), sort: 'date,asc', ...(c.keyword ? { keyword: c.keyword } : {}) });
    const data = await http.json(`https://app.ticketmaster.com/discovery/v2/events.json?${q}`, { fixture: 'ticketmaster.json' });
    return (data._embedded?.events || []).map((e) => {
      const v = e._embedded?.venues?.[0];
      const seg = e.classifications?.[0]?.segment?.name;
      const pr = e.priceRanges?.[0];
      return {
        id: e.id,
        kind: 'event',
        title: e.name,
        subtitle: v?.name,
        start: e.dates?.start?.dateTime || e.dates?.start?.localDate,
        allDay: !e.dates?.start?.dateTime,
        url: e.url,
        image: (e.images || []).sort((a, b) => b.width - a.width).find((i) => i.width <= 1024)?.url,
        lat: v?.location?.latitude, lon: v?.location?.longitude,
        address: [v?.address?.line1, v?.city?.name].filter(Boolean).join(', '),
        city: v?.city?.name,
        categories: SEGMENT[seg] || ['events'],
        moods: ['social', 'festive'],
        audience: seg === 'Family' ? ['kids'] : undefined,
        indoor: true,
        price: pr ? (pr.min > 250 ? 3 : pr.min > 80 ? 2 : 1) : null,
        tags: [e.classifications?.[0]?.genre?.name].filter((x) => x && x !== 'Undefined'),
      };
    });
  },
};
