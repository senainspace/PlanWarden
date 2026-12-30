-- name: Database has no backups
-- severity: MEDIUM
-- fix: Set backup_retention_period to 7 or more days.
-- code: backup_retention_period = 7  # or more days
SELECT address, 'backup_retention_period is 0'
FROM resources
WHERE type = 'aws_db_instance'
  AND json_extract(config, '$.backup_retention_period') = 0;
