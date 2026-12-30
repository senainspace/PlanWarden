# title: SSH hidden in a port range
# area: Network
# about: Nobody wrote port 22, but it lies between 20 and 100.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

provider "aws" {
  region = "eu-central-1"
}

resource "aws_security_group" "files" {
  name = "files"

  ingress {
    description = "File transfer"
    from_port   = 20
    to_port     = 100
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
