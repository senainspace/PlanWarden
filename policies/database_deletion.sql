-- name: Database can be deleted by mistake
-- severity: LOW
-- fix: Set deletion_protection = true.
-- code: deletion_protection = true
SELECT address, 'deletion_protection is not true'
FROM resources
WHERE type = 'aws_db_instance'
  AND COALESCE(json_extract(config, '$.deletion_protection'), 0) = 0;
