# do.

**What should we do? / מה עושים?** A phone-first PWA in English and Hebrew (RTL) (also lovely on desktop) that suggests events, places, food, movies and ideas that fit **when** you're free, **how long** you have, **how you get around**, your **mood**, **who's coming**, your **budget**, the **weather**, and the Jewish/Israeli **calendar**.

Live (once deployed): [do.maimons.dev](https://do.maimons.dev) · admin: `/admin/` (Cloudflare Access)

## How it works

- **Static only.** The app, its data and the admin are files in one S3 bucket behind Cloudflare. No server.
- **The phone does the thinking.** It loads a published catalog and ranks it on the device (`shared/rank.js`) against your choices, live weather (Open-Meteo, called from the phone) and Shabbat/holiday times.
- **Sources are data.** `sources/sources.json` lists every external source (Hebcal, OpenStreetMap, TMDB, Claude-generated ideas, iCal feeds, any JSON API, your curated lists…). A GitHub Action (`fetch.yml`, daily or by hand) pulls them, normalizes everything to one item shape, scores each source's health, has an AI review a sample of each source (report in the admin), and publishes JSON to the bucket.
- **Admin.** `/admin/` manages sources (enable, weight 0–100, edit config, add new), shows measured quality, errors and run history, and can trigger a fetch. In production it is read-only: sources change through pull requests opened by the `sources.yml` workflow (clean dead sources, discover new feeds with Claude, AI review) or by editing the file on GitHub.

## Quick start (Docker)

```bash
docker compose up                      # http://localhost:5173 — sample data, admin at /admin/
LIVE=1 docker compose up               # real APIs (keys from .env, see .env.example)
docker compose run --rm test           # tests
docker compose --profile preview up --build preview   # production build in nginx → http://localhost:8080
```

Edits under `web/` show up on reload; changes to the server, fetcher or `shared/` restart the dev server.
After changing `package.json`: `docker compose up --build -V`.

Without Docker: `npm ci && npm run dev` (Node 22).

## Docs

| | |
|---|---|
| [Architecture](docs/architecture.md) | Data flow, item schema, ranking, files |
| [Sources](docs/sources.md) | Adapters, adding a source, scoring, candidate sources |
| [Deploy](docs/deploy.md) | One-time setup (Terraform, maimons-infra, secrets), CI |
