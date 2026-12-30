# title: Empty plan
# area: Special cases
# about: A project without any resources.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

provider "aws" {
  region = "eu-central-1"
}

# This project has no resources yet.
