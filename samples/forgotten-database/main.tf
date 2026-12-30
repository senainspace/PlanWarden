# title: Database with every setting forgotten
# area: Databases
# about: Public, not encrypted, no backups and easy to delete.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

provider "aws" {
  region = "eu-central-1"
}

resource "aws_db_instance" "test" {
  identifier                  = "test"
  engine                      = "postgres"
  instance_class              = "db.t4g.micro"
  allocated_storage           = 20
  username                    = "app"
  manage_master_user_password = true
  skip_final_snapshot         = true
  publicly_accessible         = true
  storage_encrypted           = false
  backup_retention_period     = 0
  deletion_protection         = false
}
