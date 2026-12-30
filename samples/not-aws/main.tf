# title: No AWS resources
# area: Special cases
# about: PlanWarden only knows AWS. It lists other resources, but no rule matches them.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

provider "aws" {
  region = "eu-central-1"
}

resource "terraform_data" "release" {
  input = "2.4.1"
}

resource "terraform_data" "region" {
  input = "eu-central-1"
}
