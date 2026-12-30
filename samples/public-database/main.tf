# title: Database with a public address
# area: Databases
# about: Encrypted and backed up, but reachable from the internet.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

provider "aws" {
  region = "eu-central-1"
}

resource "aws_db_instance" "customers" {
  identifier                  = "customers"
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
