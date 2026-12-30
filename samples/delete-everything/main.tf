# title: Everything is deleted
# area: Changes
# about: Resources that will be gone are drawn on the map, but they are not checked.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

provider "aws" {
  region = "eu-central-1"
}

# Every resource was removed from this file.
