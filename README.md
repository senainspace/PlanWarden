<img src="web/public/cloud.svg" alt="" width="72">

# PlanWarden

Finds unsafe AWS settings in a Terraform plan and stops the pull request that adds them.

![The start page with an example comment: a new public database stops the merge](docs/home.webp)

Terraform describes cloud resources in code and makes a plan before it changes anything. PlanWarden loads that plan into a SQL database and finds problems such as public storage, open ports and databases without encryption. It compares the cloud before and after the change, so a team sees what is new, what is fixed and what was already there.

- **Pull requests:** a GitHub Action writes the result as a comment and stops the merge if a serious problem is new.
- **Map:** every resource in the plan, and which ones the internet can reach.
- **Rules in SQL:** each problem shows the query that found it and how to fix it.
- **Example plans:** 38 small AWS projects to try, with search and filters.
- **Rule editor:** write your own query and run it on the plan in the browser.
- **Terminal command:** the same check works in any CI system.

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

## Check pull requests

![The pull request page: one new problem, one fixed and two old ones, and the check failed](docs/pull-request.webp)

Add this step after the one that writes `plan.json`. The "Pull requests" page of the app has the complete workflow file.

```yaml
permissions:
  contents: read
  pull-requests: write
# ...
      - uses: senainspace/PlanWarden@main
        with:
          plan: plan.json
          fail-on: HIGH
```

- The check fails only for **new** problems, so a team can start before every old problem is solved. To block the merge, make the check required in the branch rules.
- A pull request gets one comment. It is updated after every push (`github.go`).
- The comment shows resource names and what is wrong with them, but never the plan itself. Names are written by the author of the pull request, so they are escaped.
- A pull request from a fork has a token that can only read. Then the comment is skipped, but the check and the job summary still work.
- `policies` can point to a folder with your own rules.

[Pull request 2](https://github.com/senainspace/PlanWarden/pull/2) stays open as a real example, with the comment and the failed check.

Outside of GitHub, `planwarden review plan.json` prints the same text as Markdown.

## How it works

1. **Read:** `plan.go` takes the settings of every resource, before and after the change.
2. **Load:** `database.go` puts them in an in-memory SQLite table, `resources(address, type, config)`.
3. **Check:** `policy.go` runs every query in `policies/`. A query returns the resources that break its rule.
4. **Compare:** `review.go` runs the rules on both sides. A problem that is only there after the change is new.
5. **Show:** the terminal, the pull request or the web app shows the result (`report.go`, `github.go`, `server.go` and `web/`).

![A map of the plan: red lines go from the internet to an open SSH port, a database and a public storage bucket](docs/report.webp)

The map uses a SQL view, `internet_access`, which collects open ports, public files and public addresses.

The web app keeps its results in a second SQLite file with three tables, `checks`, `findings` and `items` (`store.go`). The plan itself is never saved, because plans can contain passwords.

| Part | Built with |
| --- | --- |
| Backend and terminal command | Go, standard library `net/http` |
| Rules and storage | SQL, SQLite |
| Frontend | React, TypeScript, Vite |
| Pull requests | GitHub Actions, GitHub REST API |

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

## API

| Request | What it does |
| --- | --- |
| `POST /api/checks?name=plan.json` | Checks the plan in the request body and saves the result |
| `GET /api/checks` | Lists the last 50 checks |
| `GET /api/checks/{id}` | Returns one check with its findings |
| `DELETE /api/checks/{id}` | Deletes a check |
| `POST /api/review?failOn=HIGH` | Says if a pull request with this plan would be stopped, saves nothing |
| `POST /api/query` | Runs a query from the editor on the plan in the request body |
| `GET /api/samples` | Lists the example plans with their results |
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
- The map shows what a setting allows, for example a security group with an open port. It does not follow which server uses that group.
- Values that Terraform only knows after apply are not in the plan, so they cannot be checked.
- The web app has no login. It is meant to run on your own computer.
