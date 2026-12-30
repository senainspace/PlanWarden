-- name: Database is reachable from the internet
-- severity: HIGH
-- fix: Set publicly_accessible = false.
-- code: publicly_accessible = false
SELECT address, 'publicly_accessible is true'
FROM resources
WHERE type = 'aws_db_instance'
  AND json_extract(config, '$.publicly_accessible') = 1;
