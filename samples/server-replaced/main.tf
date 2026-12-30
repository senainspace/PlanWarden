# title: A server is replaced
# area: Changes
# about: A new machine image means that AWS deletes the server and creates a new one.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

provider "aws" {
  region = "eu-central-1"
}

resource "aws_instance" "api" {
  ami                         = "ami-0fedcba9876543210"
  instance_type               = "t3.small"
  associate_public_ip_address = false

  metadata_options {
    http_tokens = "required"
  }
}
