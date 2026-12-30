# PlanWarden

See what a Terraform plan opens to the internet, before you apply it.

![A map of the plan: red lines go from the internet to an open SSH port, a database and a public storage bucket](docs/report.webp)

Terraform describes cloud resources in code and makes a plan before it changes anything. PlanWarden loads that plan into a SQL database, draws what the internet can reach, and finds problems such as public storage, open ports and databases without encryption.

- **Map:** every resource in the plan, and which ones the internet can reach.
- **Rules in SQL:** each problem shows the query that found it and how to fix it.
- **Example plans:** 37 small AWS projects to try, with search and filters.
- **Rule editor:** write your own query and run it on the plan in the browser.
- **Game:** ride a small cloud through the inside of the cloud, and repair the plan in 3D.
- **Terminal command:** the same check can stop a CI job.

## Run it

You need Go. No cloud account is needed, the app has example plans.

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

The map uses a SQL view, `internet_access`, which collects open ports, public files and public addresses.

The web app keeps its results in a second SQLite file with four tables, `checks`, `findings`, `items` and `scores` (`store.go`). The plan itself is never saved, because plans can contain passwords.

| Part | Built with |
| --- | --- |
| Backend and terminal command | Go, standard library `net/http` |
| Rules and storage | SQL, SQLite |
| Frontend | React, TypeScript, Vite |
| 3D game | three.js, GLSL shaders |

## Rules

Click a resource or a problem to see what is wrong, the fix, and the query that found it.

![A problem with its fix and its SQL rule open](docs/sql-rule.webp)

There are 11 rules, for security groups, databases, storage, disks, servers and IAM policies. To add one, try it in the editor first:

![The rule editor with a query and its result](docs/editor.webp)

`query.go` runs these queries on a copy of the plan in memory. They cannot change the saved results or open other files, and a query that takes longer than 3 seconds is stopped.

Then put a `.sql` file in `policies/`. It returns two columns, address and reason. The `code` line is optional:

```sql
-- name: Database is not encrypted
-- severity: MEDIUM
-- fix: Set storage_encrypted = true.
-- code: storage_encrypted = true
SELECT address, 'storage_encrypted is not true'
FROM resources
WHERE type = 'aws_db_instance'
  AND COALESCE(json_extract(config, '$.storage_encrypted'), 0) = 0;
```

## Example plans

![The list of example plans with a search field and filters](docs/samples.webp)

Each folder in `samples/` has a Terraform file and the plan that Terraform 1.17 made from it, without an AWS account. They cover single mistakes, safe setups, whole systems, changes and deletions. For the examples that change something, the existing resources are made up. The tests check the number of problems in every example.

## Game

![A person rides a glowing blue cloud between server towers and cables, next to a storage bucket that is still dark](docs/game.webp)

On the "Play" page you ride a small living cloud through the inside of the big one. Unsafe plans have put the lights out. Every resource of the plan is a device in there: databases are stacks of disks, storage is a bucket, permissions are keys. Fly to a device, read what its settings mean, and throw the right fix at it. A repaired device wakes up and lights the place, and at the end the sun rises.

![The same place at sunrise, with repaired servers that glow](docs/sunrise.webp)

There are 12 levels made from the example plans, and some have nothing to repair. The answers come from the same SQL rules, and they stay on the server until a fix is thrown (`game.go`). The scene is drawn with three.js, and all shapes, light and sounds are made in code (`world.ts`, `cloud.ts`, `sound.ts`). "Map view" plays the same level without 3D.

## API

| Request | What it does |
| --- | --- |
| `POST /api/checks?name=plan.json` | Checks the plan in the request body and saves the result |
| `GET /api/checks` | Lists the last 50 checks |
| `GET /api/checks/{id}` | Returns one check with its findings |
| `DELETE /api/checks/{id}` | Deletes a check |
| `POST /api/query` | Runs a query from the editor on the plan in the request body |
| `GET /api/samples` | Lists the example plans with their results |
| `GET /api/rules` | Lists the rules with their SQL |
| `GET /api/levels` | Lists the levels of the game with the best scores |
| `GET /api/levels/{id}` | Returns the resources and the fixes of a level |
| `POST /api/levels/{id}/move` | Checks if a fix belongs on a resource |
| `POST /api/levels/{id}/hint` | Returns a move that is still missing |
| `POST /api/levels/{id}/finish` | Counts the points and saves the best score |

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
- The map shows what a setting allows, for example a security group with an open port. It does not follow which server uses that group.
- Values that Terraform only knows after apply are not in the plan, so they cannot be checked.
- The web app has no login. It is meant to run on your own computer.
