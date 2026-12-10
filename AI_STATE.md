# AI_STATE

## Purpose & stack
- "do": find things to do. Mobile-first PWA + desktop layout; admin for sources at `/admin/`.
- Node 22 ESM, no framework; esbuild bundle; static S3 website + Cloudflare (DNS, cache, Zero Trust Access on `/admin`).
- Data pipeline: Lambda `do-fetch` (`fetcher/lambda.mjs`; EventBridge Scheduler every 3 h at :17, on demand from /admin via the Worker, after each code deploy) reads the registry from S3 → /tmp → bucket, then purges Cloudflare. `fetch.yml` only tests/deploys the Lambda code and can start a run by hand.

## Key files
- `shared/rank.js` — recommendation engine (filters + weighted score + diversity)
- `fetcher/run.mjs` — fetch/normalize/tile/health/publish
- `sources/sources.json` — seed/local-dev copy of the registry; the live one is `s3://do.maimons.dev/admin/config/sources.json` (Israel bbox default; Hebcal Tel Aviv; OSM culture/outdoors/active/food/stations; TMDB IL; Claude ideas; curated; Ticketmaster + iCal template disabled)
- `web/js/views/discover.js` — plan sentence + pickers + results
- `web/admin/admin.js`, `web/admin/backend.js` — admin UI; talks to the dev server or the admin API
- `worker/admin-api.mjs` — Cloudflare Worker on `/admin/api/*`: Access JWT check, SigV4 by hand, S3 registry + history
- `terraform/main.tf` — infra for this app (state key `platform/prod/do.tfstate`)

## Decisions
- Terraform needs >= 1.10 (S3 lockfile); the zone is SSL strict, so `cloudflare_ruleset.ssl_flexible` sets flexible for this host only and is the zone's single `http_config_settings` ruleset (add other hosts' config rules there). The S3 bucket was created outside Terraform and imported.
- Static-only first (user's choice); the maimons-infra EC2 host is the fallback if a server is ever needed (e.g. per-user AI, private APIs, write endpoints).
- Admin writes go through the admin API Worker (no GitHub involvement, owner's choice): Access guards `/admin`, the Worker re-verifies the Access JWT (team domain + app AUD bindings). It uses IAM user `do-admin-api` (keys as Worker secrets, can only AssumeRole) → role `do-admin-api` (Get/Put on `admin/config/sources.json` and `admin/config/history/*`, List on the history prefix). Every save writes an immutable snapshot `admin/config/history/<iso>.json`; snapshots instead of S3 versions because the bucket-wide lifecycle expires noncurrent versions after 14 days. Saving starts a fetch (Worker → `lambda:Invoke`, async); the role can invoke only `do-fetch`.
- Fetcher Lambda: Terraform owns config and creates it from a placeholder zip, ignoring code changes (GitHub deploys code). Reserved concurrency 1 (runs never overlap), no retries. Secrets: SSM SecureStrings under `/do/fetch/` created as "unset" with `ignore_changes = [value]`; the owner sets real values; "unset" counts as missing. Any extra parameter under that prefix (e.g. AI_FREE_API_KEY) becomes an env var.
- AI review (`fetcher/review.mjs`): after translation, a spread sample (30/source, 150/run, `defaults.review` overrides) of each source fetched OK goes to the model; flags + score + summary in `admin/data/review.json`, shown in the admin. Report only, never changes published data.
- `deploy.yml` must also never delete `admin/config/`.
- Weather is a "client" source: the phone calls Open-Meteo; the fetcher only health-checks it.
- AI runs only in CI (never per user) through `fetcher/ai/engine.mjs` (cookbook design: free = claude-haiku-5-5, premium = claude-sonnet-5-5 with only ANTHROPIC_API_KEY; AI_FREE_*/AI_PREMIUM_* overrides). Used by the idea generator and by translation (he↔en fill, cached in admin/data/translations.json, 300 items/run cap).
- Local dev runs in Docker (owner's preference): compose `app` (dev, :5173), `test`, `preview` (nginx, :8080).
- UI in English and Hebrew (RTL), switch in the header and settings, saved on the device. Hebrew item text from OSM `name:he`/Hebrew `name`, Hebcal `hebrew`, TMDB `he-IL`, Claude (`title_he`), curated `he` fields. Hebrew calendar dates are opt-in.

## Known issues / not verified
- OSM (Overpass) sources fail from Lambda: overpass-api.de refuses AWS IPs (UND_ERR_CONNECT_TIMEOUT; probed 2026-12-10), public mirrors return 200 without usable JSON. Last good data is served stale. Owner chose to leave it for now; options considered: Cloudflare Worker proxy for Overpass (untested), or OSM-only GitHub schedule (needs publish merging).
- External APIs were not reachable from the build sandbox: adapters are tested against fixtures only. First live run will tell (admin health page).
- Opening hours are shown raw (OSM `opening_hours`), not parsed; "day"-only places are hidden after 19:00 instead.
- Movies have no showtimes (TMDB has none); a movie is suggested with the nearest reachable cinema.
- Docker image not built in the sandbox (Docker Hub blocked there); the CI `docker` job is its first real build.
- Ticketmaster coverage for Israel unknown (disabled).
- Admin UI is English only.
- iCal / Ticketmaster events have no Hebrew text unless the feed itself is Hebrew; the json adapter can map `he.*` fields.

## Open items
- Real Israeli event feeds (municipal open data, venue iCal feeds, Meetup groups) — add via admin.
- Opening-hours parsing; better transit (GTFS) estimates; share-a-plan links.

## Session Log
### 2026-12-09 — v0.1 MVP
- Built shared engine, fetcher with 9 adapters, PWA (discover/calendar/saved/settings), admin, CI, Terraform, tests (24).

### 2026-12-09 — Docker for local dev
- Dockerfile (dev/test/build/preview targets), docker-compose.yml, docker/nginx.conf, .dockerignore; CI builds the test and preview images.

### 2026-12-09 — Hebrew
- `web/js/i18n.js` (strings, labels, Hebrew sentence grammar, formatters, gematria), all views translated, RTL CSS, Rubik for Hebrew headings.
- Engine reasons became keys; sources now publish `he` text; curated ideas translated; tests for string parity and Hebrew content.

### 2026-12-09 — AI translation + RTL alignment
- AI engine ported from cookbook (providers, tiers, usage/cost), translation step with cache/budget/negative cache, admin AI tile + per-source setting, fixture model for offline runs.
- Text alignment follows the UI direction (mixed-script titles no longer align by their own script); Hebrew hero on one line.

### 2026-12-09 — Time awareness
- `shared/hours.js`: OSM opening_hours subset + typical hours (`slot`) per place type and per idea; ranking needs enough open time after travel; "open till" chip.
- Kids: nothing starting after 20:00, plans end 20:30; late → "tomorrow morning?" screen. Passed "till noon/evening" options are disabled; a stale choice searches till midnight and says so.

### 2026-12-09 — First deploy
- Repo pushed to github.com/maimon33/do; Terraform applied (bucket imported, DNS, Access on /admin, flexible-SSL config rule for the 525).
- Only Cloudflare secrets are set; TMDB/Anthropic/Ticketmaster secrets still to add (fetch sources that need them fail until then).

### 2026-12-10 — Admin API Worker, sources registry in S3
- Admin saves/loads via `worker/admin-api.mjs` (Terraform-deployed; workers.dev off); fetch.yml downloads the registry from S3; GitHub token/dispatch removed from the admin.
- Open: history listing reads one ListObjectsV2 page (first 1000 snapshots); after 1000 saves it needs pagination or pruning.

### 2026-12-10 — Fetcher moved to Lambda; AI review
- Lambda `do-fetch` + Scheduler + SSM params (Terraform); Worker `POST /admin/api/fetch`; admin Run fetch / per-source ▶ back, save starts a fetch, AI review panel.
- GitHub Actions no longer fetches; `fetch.yml` = test + deploy Lambda code (+ forced run), manual dispatch invokes the Lambda.
- Open: SSM values must be set by the owner (until then: no AI, TMDB/Ticketmaster fail, no Cloudflare purge). GitHub secrets for the old fetch (ANTHROPIC/TMDB/…) are now unused.
