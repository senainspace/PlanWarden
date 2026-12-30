# title: Server with a public address
# area: Servers
# about: The internet can reach it, but the settings are fine.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

provider "aws" {
  region = "eu-central-1"
}

resource "aws_instance" "web" {
  ami                         = "ami-0123456789abcdef0"
  instance_type               = "t3.small"
  associate_public_ip_address = true

  metadata_options {
    http_tokens = "required"
  }
}
