# title: Every port open
# area: Network
# about: Protocol -1 allows all traffic, so admin and database ports are open too.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

provider "aws" {
  region = "eu-central-1"
}

resource "aws_security_group" "everything" {
  name = "everything"

  ingress {
    description = "Quick test"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
