// Any iCalendar feed: venue calendars, Google Calendar public ICS, municipality feeds, Meetup groups...
import { parseIcs, icsDate, expandRule } from '../lib/ics.mjs';

export default {
  id: 'ical',
  label: 'iCalendar feed (.ics)',
  description: 'Events from any public .ics URL. Set a venue location when the feed has none.',
  kinds: ['event'],
  configSchema: {
    url: { type: 'string', label: 'ICS URL', default: '' },
    categories: { type: 'list', label: 'Categories', default: ['events'], help: 'Interest ids, e.g. music, art, family' },
    moods: { type: 'list', label: 'Moods', default: [] },
    audience: { type: 'list', label: 'Audience', default: [] },
    venue: { type: 'json', label: 'Venue {title, lat, lon, address}', default: null, help: 'Used when events carry no GEO' },
    indoor: { type: 'select', label: 'Indoor', default: 'unknown', options: ['unknown', 'yes', 'no'] },
    price: { type: 'number', label: 'Typical price 0-3', default: null },
    timezone: { type: 'string', label: 'Timezone for floating times', default: 'Asia/Jerusalem' },
    daysAhead: { type: 'number', label: 'Days ahead', default: 90 },
  },
  async fetch(source, { http, now }) {
    const c = { daysAhead: 90, timezone: 'Asia/Jerusalem', categories: ['events'], ...source.config };
    if (!c.url) throw new Error('config.url is required');
    const text = await http.text(c.url, { fixture: c.fixture || 'events.ics' });
    if (!text.includes('BEGIN:VCALENDAR')) throw new Error('not an iCalendar document');
    const from = now.getTime() - 864e5, to = now.getTime() + c.daysAhead * 864e5;
    const out = [];
    for (const e of parseIcs(text)) {
      if (!e.SUMMARY || e.STATUS === 'CANCELLED') continue;
      const tz = e.calTz || c.timezone;
      const s = icsDate(e.DTSTART, tz);
      if (!s) continue;
      const en = icsDate(e.DTEND, tz);
      const durMs = en && !s.allDay ? new Date(en.iso) - new Date(s.iso) : null;
      const starts = e.RRULE && !s.allDay ? expandRule(e.RRULE, new Date(s.iso).getTime(), from, to) : [new Date(s.allDay ? `${s.iso}T12:00:00Z` : s.iso).getTime()];
      for (const t of starts) {
        const endMs = durMs != null ? t + durMs : null;
        const lastMs = s.allDay ? (en ? new Date(`${en.iso}T00:00:00Z`).getTime() : t + 864e5) : endMs ?? t;
        if (lastMs < from || t > to) continue;
        const startIso = s.allDay && !e.RRULE ? s.iso : new Date(t).toISOString();
        out.push({
          id: `${e.UID || e.SUMMARY}@${startIso}`,
          kind: 'event',
          title: e.SUMMARY,
          description: e.DESCRIPTION,
          start: startIso,
          end: s.allDay ? (en?.iso && en.iso > s.iso ? prevDay(en.iso) : undefined) : endMs ? new Date(endMs).toISOString() : undefined,
          allDay: s.allDay,
          url: e.URL || (e.DESCRIPTION?.match(/https?:\/\/\S+/) || [])[0],
          address: e.LOCATION || c.venue?.address,
          subtitle: c.venue?.title || e.LOCATION?.split(',')[0],
          lat: e.GEO?.lat ?? c.venue?.lat,
          lon: e.GEO?.lon ?? c.venue?.lon,
          categories: c.categories,
          moods: c.moods,
          audience: c.audience,
          indoor: c.indoor === 'yes' ? true : c.indoor === 'no' ? false : null,
          price: c.price,
          duration: durMs ? Math.round(durMs / 60000) : undefined,
          tags: e.CATEGORIES ? e.CATEGORIES.split(',') : undefined,
        });
      }
    }
    return out;
  },
};
// DTEND for all-day events is exclusive
const prevDay = (ymd) => { const d = new Date(`${ymd}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
