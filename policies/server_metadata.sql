-- name: Server allows the old metadata service
-- severity: MEDIUM
-- fix: Set http_tokens = "required" in metadata_options.
-- code: metadata_options { http_tokens = "required" }
-- The old version (IMDSv1) can leak the server's credentials through a web bug.
-- A plan with no setting is skipped, because the default depends on the account.
SELECT r.address, 'http_tokens is optional'
FROM resources r, json_each(r.config, '$.metadata_options') AS m
WHERE r.type = 'aws_instance'
  AND json_extract(m.value, '$.http_tokens') = 'optional';
