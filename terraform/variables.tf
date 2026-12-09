variable "aws_region" {
  type    = string
  default = "eu-central-1"
}

variable "hostname" {
  description = "Public hostname; also the S3 bucket name (required for S3 website hosting behind a CNAME)"
  type        = string
  default     = "do.maimons.dev"
}

variable "zone_id" {
  description = "Cloudflare zone id of maimons.dev"
  type        = string
  default     = "6f74b16f5d9fbaa7ec6c57253dc321e8"
}

variable "admin_emails" {
  description = "Who may open /admin (Cloudflare Access, email one-time PIN)"
  type        = list(string)
}

variable "cloudflare_api_token" {
  type      = string
  sensitive = true
}

variable "github_deploy_role_name" {
  description = "Role GitHub Actions assumes (OIDC); gets write access to the bucket"
  type        = string
  default     = "maimons-infra-github-ssm"
}
