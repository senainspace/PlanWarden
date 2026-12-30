-- name: Database is not encrypted
-- severity: MEDIUM
-- fix: Set storage_encrypted = true.
-- code: storage_encrypted = true
-- A missing setting counts as false, because that is the AWS default.
SELECT address, 'storage_encrypted is not true'
FROM resources
WHERE type = 'aws_db_instance'
  AND COALESCE(json_extract(config, '$.storage_encrypted'), 0) = 0;
