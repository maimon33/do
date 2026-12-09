# do.maimons.dev: a static S3 website behind Cloudflare.
#   /            public PWA + /data/* catalog (written by .github/workflows/fetch.yml)
#   /admin/*     Cloudflare Access (Zero Trust) — admin UI and admin/data/health.json
# The bucket only answers Cloudflare's IP ranges, so /admin can't be read around Access.

resource "aws_s3_bucket" "site" {
  bucket = var.hostname
}

resource "aws_s3_bucket_website_configuration" "site" {
  bucket = aws_s3_bucket.site.id
  index_document { suffix = "index.html" }
  error_document { key = "index.html" }
}

resource "aws_s3_bucket_public_access_block" "site" {
  bucket                  = aws_s3_bucket.site.id
  block_public_acls       = true
  ignore_public_acls      = true
  block_public_policy     = false # the policy below is IP-restricted to Cloudflare
  restrict_public_buckets = false
}

resource "aws_s3_bucket_versioning" "site" {
  bucket = aws_s3_bucket.site.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_lifecycle_configuration" "site" {
  bucket = aws_s3_bucket.site.id
  rule {
    id     = "expire-old-versions"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration { noncurrent_days = 14 }
  }
}

data "cloudflare_ip_ranges" "cf" {}

data "aws_iam_policy_document" "site" {
  statement {
    sid       = "CloudflareReadOnly"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.site.arn}/*"]
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    condition {
      test     = "IpAddress"
      variable = "aws:SourceIp"
      values   = concat(data.cloudflare_ip_ranges.cf.ipv4_cidrs, data.cloudflare_ip_ranges.cf.ipv6_cidrs)
    }
  }
}

resource "aws_s3_bucket_policy" "site" {
  bucket     = aws_s3_bucket.site.id
  policy     = data.aws_iam_policy_document.site.json
  depends_on = [aws_s3_bucket_public_access_block.site]
}

# GitHub Actions (deploy.yml + fetch.yml) sync to the bucket through the shared OIDC role.
data "aws_iam_policy_document" "deploy" {
  statement {
    actions   = ["s3:ListBucket", "s3:GetBucketLocation"]
    resources = [aws_s3_bucket.site.arn]
  }
  statement {
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.site.arn}/*"]
  }
}

resource "aws_iam_role_policy" "deploy" {
  name   = "do-site-deploy"
  role   = var.github_deploy_role_name
  policy = data.aws_iam_policy_document.deploy.json
}

# ---------------- Cloudflare ----------------
# The maimons.dev zone runs SSL "strict" (managed in maimons-infra); S3 website endpoints are HTTP-only, so this host gets "flexible".
# This is the zone's only http_config_settings entrypoint: other hosts' config rules must be added here, not in a second ruleset.
resource "cloudflare_ruleset" "ssl_flexible" {
  zone_id = var.zone_id
  name    = "do: flexible SSL"
  kind    = "zone"
  phase   = "http_config_settings"
  rules = [{
    expression        = "http.host eq \"${var.hostname}\""
    action            = "set_config"
    action_parameters = { ssl = "flexible" }
    description       = "S3 website origin is HTTP-only"
  }]
}

resource "cloudflare_dns_record" "site" {
  zone_id = var.zone_id
  name    = var.hostname
  type    = "CNAME"
  content = aws_s3_bucket_website_configuration.site.website_endpoint
  proxied = true
  ttl     = 1
  comment = "Managed by Terraform (maimon33/do): S3 static site"
}

resource "cloudflare_zero_trust_access_application" "admin" {
  zone_id                    = var.zone_id
  name                       = "do admin"
  domain                     = "${var.hostname}/admin"
  type                       = "self_hosted"
  session_duration           = "720h"
  http_only_cookie_attribute = true
  same_site_cookie_attribute = "lax"
  options_preflight_bypass   = true

  destinations = [{
    type = "public"
    uri  = "${var.hostname}/admin"
  }]

  policies = [{
    name       = "Admins"
    decision   = "allow"
    precedence = 1
    include    = [for e in var.admin_emails : { email = { email = e } }]
  }]
}

# ---------------- Admin API: Cloudflare Worker → S3 sources registry ----------------
# Workers have no AWS identity, so the Worker holds keys for a user that can only assume the role that owns the object.
locals {
  sources_key    = "admin/config/sources.json"
  history_prefix = "admin/config/history/"
}

resource "aws_iam_user" "admin_api" {
  name = "do-admin-api"
}

resource "aws_iam_access_key" "admin_api" {
  user = aws_iam_user.admin_api.name
}

data "aws_iam_policy_document" "admin_api_trust" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "AWS"
      identifiers = [aws_iam_user.admin_api.arn]
    }
  }
}

resource "aws_iam_role" "admin_api" {
  name               = "do-admin-api"
  assume_role_policy = data.aws_iam_policy_document.admin_api_trust.json
}

resource "aws_iam_role_policy" "admin_api" {
  name = "do-sources-rw"
  role = aws_iam_role.admin_api.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject"], Resource = ["${aws_s3_bucket.site.arn}/${local.sources_key}", "${aws_s3_bucket.site.arn}/${local.history_prefix}*"] },
      { Effect = "Allow", Action = "s3:ListBucket", Resource = aws_s3_bucket.site.arn, Condition = { StringEquals = { "s3:prefix" = local.history_prefix } } },
    ]
  })
}

resource "aws_iam_user_policy" "admin_api" {
  name = "do-assume-admin-api"
  user = aws_iam_user.admin_api.name
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Resource = aws_iam_role.admin_api.arn }]
  })
}

data "cloudflare_zone" "site" {
  zone_id = var.zone_id
}

data "cloudflare_zero_trust_organization" "this" {
  account_id = data.cloudflare_zone.site.account.id
}

resource "cloudflare_workers_script" "admin_api" {
  account_id         = data.cloudflare_zone.site.account.id
  script_name        = "do-admin-api"
  content            = file("${path.module}/../worker/admin-api.mjs")
  main_module        = "admin-api.mjs"
  compatibility_date = "2026-12-01"
  bindings = [
    { type = "plain_text", name = "TEAM_DOMAIN", text = data.cloudflare_zero_trust_organization.this.auth_domain },
    { type = "plain_text", name = "ACCESS_AUD", text = cloudflare_zero_trust_access_application.admin.aud },
    { type = "plain_text", name = "REGION", text = var.aws_region },
    { type = "plain_text", name = "ROLE_ARN", text = aws_iam_role.admin_api.arn },
    { type = "plain_text", name = "BUCKET", text = aws_s3_bucket.site.id },
    { type = "plain_text", name = "SOURCES_KEY", text = local.sources_key },
    { type = "secret_text", name = "AWS_ACCESS_KEY_ID", text = aws_iam_access_key.admin_api.id },
    { type = "secret_text", name = "AWS_SECRET_ACCESS_KEY", text = aws_iam_access_key.admin_api.secret },
  ]
}

resource "cloudflare_workers_script_subdomain" "admin_api" {
  account_id       = data.cloudflare_zone.site.account.id
  script_name      = cloudflare_workers_script.admin_api.script_name
  enabled          = false
  previews_enabled = false
}

# Covered by the Access app on /admin; the Worker also verifies the Access JWT.
resource "cloudflare_workers_route" "admin_api" {
  zone_id = var.zone_id
  pattern = "${var.hostname}/admin/api/*"
  script  = cloudflare_workers_script.admin_api.script_name
}
