# Deploy

Push to `main`:
- `deploy.yml` (web/, shared/, scripts/…): test → build → sync `dist/` to `s3://do.maimons.dev` (never touches `data/` or `admin/data/`) → purge Cloudflare.
- `fetch.yml` (sources/, data/curated/, fetcher/ — plus every 3 h and on admin dispatch): download previous state → fetch → publish → purge.

## One-time setup

1. **GitHub repo** `maimon33/do` (public or private).
2. **maimons-infra**: add `"maimon33/do"` to the `token.actions.githubusercontent.com:repository` list in
   `modules/identity/main.tf` and apply only the role target, so this repo can assume `maimons-infra-github-ssm`.
3. **Terraform** (this repo):
   ```sh
   cd terraform
   export TF_VAR_cloudflare_api_token=…   # DNS edit + Zero Trust Access edit on maimons.dev
   terraform init
   terraform apply -var 'admin_emails=["you@example.com"]'
   ```
   Creates the bucket (website hosting, Cloudflare-IP-only policy, versioning), the bucket write policy on the GitHub role,
   the proxied CNAME, and the Access app on `do.maimons.dev/admin`.
   The maimons.dev zone must stay on SSL **Flexible** (S3 website endpoints are HTTP-only); maimons-infra already sets that.
4. **GitHub secrets** (Settings → Secrets and variables → Actions):
   `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_API_TOKEN` (cache purge), `ANTHROPIC_API_KEY`, `TMDB_API_KEY` (or `TMDB_TOKEN`), optional `TICKETMASTER_API_KEY`.
   Optional repository variable `AI_MODEL`.
5. Run **Actions → Fetch sources → Run workflow** (force = true), then push anything under `web/` (or run Deploy app).
6. **Admin token**: open `https://do.maimons.dev/admin/`, pass Access, click **Connect GitHub**, paste a fine-grained token for
   `maimon33/do` with Contents read/write and Actions read/write.

## Fallback: the shared server

If something must run server-side (per-user AI, private API proxies, webhooks), add a small container on the maimons-infra host
(`ADDING_SERVICES.md` there; next free port after cookbook's 3005) and route `/api/*` to it via the tunnel. The client already
reads its data base URL from `config.js`.
