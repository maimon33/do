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
