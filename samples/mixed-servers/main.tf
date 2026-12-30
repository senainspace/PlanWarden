# title: One old server among new ones
# area: Servers
# about: Three servers are fine and one is not.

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
  associate_public_ip_address = false

  metadata_options {
    http_tokens = "required"
  }
}

resource "aws_instance" "api" {
  ami                         = "ami-0123456789abcdef0"
  instance_type               = "t3.small"
  associate_public_ip_address = false

  metadata_options {
    http_tokens = "required"
  }
}

resource "aws_instance" "worker" {
  ami                         = "ami-0123456789abcdef0"
  instance_type               = "t3.small"
  associate_public_ip_address = false

  metadata_options {
    http_tokens = "required"
  }
}

resource "aws_instance" "legacy" {
  ami                         = "ami-0123456789abcdef0"
  instance_type               = "t3.small"
  associate_public_ip_address = false

  metadata_options {
    http_tokens = "optional"
  }
}
