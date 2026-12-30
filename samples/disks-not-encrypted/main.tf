# title: Three disks without encryption
# area: Storage
# about: One resource with count = 3 becomes three problems.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

provider "aws" {
  region = "eu-central-1"
}

resource "aws_ebs_volume" "data" {
  count = 3

  availability_zone = "eu-central-1a"
  size              = 100
  encrypted         = false
}
