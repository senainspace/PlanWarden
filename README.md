# PlanWarden

Checks a Terraform plan for unsafe AWS settings before it is applied. Every rule is a SQL query.

![The report page with 11 problems, sorted by severity](docs/report.webp)

Terraform describes cloud resources in code and makes a plan before it changes anything. PlanWarden reads that plan and finds problems such as public storage, open ports and databases without encryption. It runs as a web app, or in the terminal so that it can stop a CI job.

## Run it

You need Go. No cloud account is needed, the app has sample plans.

```
go run . serve
```

Then open http://localhost:8080.

To check a real project:

```
terraform plan -out plan.out
terraform show -json plan.out > plan.json
go run . plan.json
```

The exit code is 0 when the plan is clean, 1 when there are problems and 2 when the tool could not run. With `-fail-on HIGH`, only serious problems give exit code 1.

## How it works

1. **Read:** `plan.go` takes the resources that will exist after the plan is applied.
2. **Load:** `database.go` puts them in an in-memory SQLite table, `resources(address, type, config)`.
3. **Check:** `policy.go` runs every query in `policies/`. A query returns the resources that break its rule.
4. **Show:** the terminal prints the report (`report.go`), or the web app shows it (`server.go` and `web/`).

The web app keeps its results in a second SQLite file with two tables, `checks` and `findings` (`store.go`). The plan itself is never saved, because plans can contain passwords.

| Part | Built with |
| --- | --- |
| Backend and terminal command | Go, standard library `net/http` |
| Rules and storage | SQL, SQLite |
| Frontend | React, TypeScript, Vite |

## Rules

Click a problem to see the query that found it.

![A problem with its SQL rule open](docs/sql-rule.webp)

There are 11 rules, for security groups, databases, storage, disks, servers and IAM policies. To add one, put a `.sql` file in `policies/`. It returns two columns, address and reason:

```sql
-- name: Database is not encrypted
-- severity: MEDIUM
-- fix: Set storage_encrypted = true.
SELECT address, 'storage_encrypted is not true'
FROM resources
WHERE type = 'aws_db_instance'
  AND COALESCE(json_extract(config, '$.storage_encrypted'), 0) = 0;
```

## API

| Request | What it does |
| --- | --- |
| `POST /api/checks?name=plan.json` | Checks the plan in the request body and saves the result |
| `GET /api/checks` | Lists the last 50 checks |
| `GET /api/checks/{id}` | Returns one check with its findings |
| `DELETE /api/checks/{id}` | Deletes a check |
| `GET /api/rules` | Lists the rules with their SQL |

## Work on it

```
go test ./...
go run . serve                                # the API
cd web && npm install && npm run dev          # the page, with live reload
cd web && npm run build                       # updates web/dist, which Go packs into the program
```

## Limits

- AWS only, with 11 rules. A clean result does not prove that a plan is safe.
- It checks the plan, not what is already running in the cloud.
- Values that Terraform only knows after apply are not in the plan, so they cannot be checked.
- The web app has no login. It is meant to run on your own computer.
