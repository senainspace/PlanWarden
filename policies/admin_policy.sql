-- name: IAM policy allows everything
-- severity: HIGH
-- fix: List only the actions and resources that are needed.
-- The policy document is JSON text inside the JSON config, so it is opened first.
-- AWS accepts a single value or a list, and so a single statement is put in a list.
-- json_each already handles a single action or resource.
SELECT DISTINCT r.address, 'a statement allows every action on every resource'
FROM (SELECT address, type, json_extract(config, '$.policy') AS doc FROM resources) AS r,
     json_each(CASE json_type(r.doc, '$.Statement')
                 WHEN 'object' THEN json_array(json_extract(r.doc, '$.Statement'))
                 ELSE json_extract(r.doc, '$.Statement')
               END) AS st,
     json_each(st.value, '$.Action') AS action,
     json_each(st.value, '$.Resource') AS res
WHERE r.type IN ('aws_iam_policy', 'aws_iam_role_policy', 'aws_iam_user_policy')
  AND json_extract(st.value, '$.Effect') = 'Allow'
  AND action.value IN ('*', '*:*')
  AND res.value = '*';
