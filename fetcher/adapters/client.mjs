// Sources the phone calls directly (live data like weather). The fetcher only health-checks them;
// the manifest hands their public config to the client.
export default {
  id: 'client',
  label: 'Live client-side API',
  description: 'Called by the app itself (e.g. weather). The fetcher pings testUrl to monitor it.',
  kinds: ['weather'],
  mode: 'client',
  configSchema: {
    role: { type: 'select', label: 'Used for', default: 'weather', options: ['weather'] },
    urlTemplate: { type: 'string', label: 'URL template', default: 'https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&hourly=temperature_2m,precipitation_probability,weather_code&timezone=auto&forecast_days=7', help: '{lat} and {lon} are filled in by the app' },
    testUrl: { type: 'string', label: 'Health-check URL', default: '' },
  },
  async fetch(source, { http }) {
    const c = source.config || {};
    const url = c.testUrl || String(c.urlTemplate || '').replace('{lat}', '32.08').replace('{lon}', '34.78');
    if (!url) throw new Error('config.urlTemplate is required');
    const data = await http.json(url, { fixture: 'open-meteo.json' });
    if (data.error) throw new Error(String(data.reason || 'API error'));
    return [];
  },
};
