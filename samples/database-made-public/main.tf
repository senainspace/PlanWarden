# title: A change makes the database public
# area: Changes
# about: The database already exists. This plan only changes one setting, and that one is dangerous.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

provider "aws" {
  region = "eu-central-1"
}

resource "aws_db_instance" "orders" {
  identifier                  = "orders"
  engine                      = "postgres"
  instance_class              = "db.t4g.micro"
  allocated_storage           = 20
  username                    = "app"
  manage_master_user_password = true
  skip_final_snapshot         = true
  publicly_accessible         = true
  storage_encrypted           = true
  backup_retention_period     = 7
  deletion_protection         = true
}
