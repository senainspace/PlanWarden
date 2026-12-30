-- name: Disk is not encrypted
-- severity: MEDIUM
-- fix: Set encrypted = true.
-- code: encrypted = true
SELECT address, 'encrypted is not true'
FROM resources
WHERE type = 'aws_ebs_volume'
  AND COALESCE(json_extract(config, '$.encrypted'), 0) = 0;
