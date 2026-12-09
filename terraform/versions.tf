terraform {
  required_version = ">= 1.10, < 2.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = ">= 6.0, < 7.0"
    }
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.22"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.7"
    }
  }

  # Same state bucket as maimons-infra and mindtrails, own key.
  backend "s3" {
    bucket       = "maimons-infra-tfstate"
    key          = "platform/prod/do.tfstate"
    region       = "eu-central-1"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.aws_region
  default_tags {
    tags = { Application = "do", Environment = "prod", ManagedBy = "Terraform" }
  }
}

provider "cloudflare" {
  api_token = var.cloudflare_api_token
}
