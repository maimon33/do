# Architecture

```
            ┌──────────────── GitHub ────────────────┐
 admin ───► │ sources/sources.json  (commit via API) │
 (browser)  │        │ push / cron 3h / dispatch      │
            │        ▼                                │
            │  fetch.yml: node fetcher/run.mjs        │──► Hebcal · Overpass(OSM) · TMDB · Claude · iCal · JSON APIs
            └────────┬────────────────────────────────┘
                     │ aws s3 sync (OIDC role)
                     ▼
     S3 bucket do.maimons.dev  ◄── deploy.yml (app build)
       /index.html, /assets/*       public
       /data/manifest.json          public  (sources, weights, file list)
       /data/s/<source>[.t<tile>].json  public  (items)
       /admin/*                     Cloudflare Access only
       /admin/data/health.json      run history, errors, scores
                     ▲
          Cloudflare (proxy, cache, Access on /admin)
                     ▲
       phone / desktop: PWA ──► Open-Meteo (live weather)
```

## The item

Every adapter's output is cleaned by `shared/schema.js#normalizeItem` into one shape:
`id, source, kind (event|place|food|movie|idea|holiday|station), title, subtitle, description, url, image, address, city, hours,
categories[], moods[], audience[], tags[], holidays[], indoor, price 0–3, duration (min), start/end, allDay, lat/lon, adult, slot (typical hours), weather, icon, extra`.

Events always carry a city (`city`, `he.city`, and a tag such as `tel aviv`), resolved by `shared/places.js`.

## Ranking (`shared/rank.js`)

1. **Hard filters:** budget, kids ⇒ no adult places, interests, staying in ⇒ home ideas only, events must overlap the window,
   opening hours (OSM `opening_hours`, else typical hours per place type / idea) must cover enough of the window after travel,
   with kids nothing out of the house after 20:00 (bedtime cutoff 20:30), travel time cap (mode max and 40% of the time budget),
   enough time to get there, spend a while, and get back.
2. **Score** (0–1): interest 26% · mood 14% · company 10% · proximity 16% · timeliness 12% · source quality 12% · fit 10%.
3. **Multipliers:** rain (outdoor ×0.4, indoor ×1.15), heat (water/ice-cream ×1.25), sun-only ideas in the evening ×0.5,
   matching holiday ×1.3, + a small seeded jitter (Shuffle changes the seed).
4. **Diversity:** greedy pick, each repeat of a category ×0.86 and of a source ×0.93.

Source quality = admin weight × (0.5 + 0.5 × measured autoScore), computed by the fetcher (`fetcher/health.mjs`).

**Israel specifics:** weekend is Friday–Saturday; Hebcal candle-lighting→havdalah pairs become rest periods; when an outing starts
inside one, trains/buses fall back to walking distance ("Shabbat · no trains"); food/markets get a "check Shabbat hours" hint.

## Client

Vanilla JS, hash routes (`#/`, `#/calendar`, `#/saved`), state in `localStorage` (`do:prefs:v1`, `do:saved:v1`).
Service worker: network-first for the catalog and weather (4 s timeout → cache), cache-first for hashed assets, never caches `/admin`.
