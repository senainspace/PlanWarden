-- name: Public access block is switched off
-- severity: MEDIUM
-- fix: Set all four block settings to true.
SELECT address, 'at least one of the four block settings is not true'
FROM resources
WHERE type = 'aws_s3_bucket_public_access_block'
  AND NOT (COALESCE(json_extract(config, '$.block_public_acls'), 0)
       AND COALESCE(json_extract(config, '$.block_public_policy'), 0)
       AND COALESCE(json_extract(config, '$.ignore_public_acls'), 0)
       AND COALESCE(json_extract(config, '$.restrict_public_buckets'), 0));
