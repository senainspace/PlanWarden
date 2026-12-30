# title: Nothing changes
# area: Changes
# about: The cloud already looks like the code. Existing resources are still checked.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

provider "aws" {
  region = "eu-central-1"
}

resource "aws_ebs_volume" "archive" {
  availability_zone = "eu-central-1a"
  size              = 100
  encrypted         = false
}
