# title: Photo app without servers
# area: Whole system
# about: A public image bucket, a function and its role. The public bucket may be on purpose.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

provider "aws" {
  region = "eu-central-1"
}

resource "aws_s3_bucket" "photos" {
  bucket = "example-shop-photos"
}

resource "aws_s3_bucket_public_access_block" "photos" {
  bucket                  = aws_s3_bucket.photos.id
  block_public_acls       = false
  block_public_policy     = false
  ignore_public_acls      = false
  restrict_public_buckets = false
}

resource "aws_s3_bucket_acl" "photos" {
  bucket = aws_s3_bucket.photos.id
  acl    = "public-read"
}

resource "aws_s3_bucket" "originals" {
  bucket = "example-shop-originals"
}

resource "aws_s3_bucket_public_access_block" "originals" {
  bucket                  = aws_s3_bucket.originals.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_acl" "originals" {
  bucket = aws_s3_bucket.originals.id
  acl    = "private"
}

resource "aws_iam_role" "resize" {
  name = "resize"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "lambda.amazonaws.com" }
    }]
  })
}

resource "aws_lambda_function" "resize" {
  function_name = "resize-images"
  role          = aws_iam_role.resize.arn
  runtime       = "nodejs22.x"
  handler       = "index.handler"
  s3_bucket     = "example-shop-code"
  s3_key        = "resize.zip"
}
