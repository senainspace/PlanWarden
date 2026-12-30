-- name: Storage bucket is public
-- severity: HIGH
-- fix: Use the private acl.
-- code: acl = "private"
SELECT address, 'acl is ' || json_extract(config, '$.acl')
FROM resources
WHERE type = 'aws_s3_bucket_acl'
  AND json_extract(config, '$.acl') IN ('public-read', 'public-read-write');
