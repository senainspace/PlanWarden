# title: Server with the old metadata service
# area: Servers
# about: http_tokens is optional, so a web bug can leak the credentials of the server.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

provider "aws" {
  region = "eu-central-1"
}

resource "aws_instance" "api" {
  ami                         = "ami-0123456789abcdef0"
  instance_type               = "t3.small"
  associate_public_ip_address = false

  metadata_options {
    http_tokens = "optional"
  }
}
