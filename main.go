// PlanWarden reads a Terraform plan and checks it against rules written in SQL.
//
//	planwarden plan.json           checks a plan in the terminal
//	planwarden review plan.json    writes the result as a comment on a GitHub pull request
//	planwarden serve               starts the web app
//
// Exit codes: 0 = nothing to stop for, 1 = problems found, 2 = the tool could not run.
package main

import (
	"database/sql"
	"embed"
	"flag"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
)

// The built-in rules are packed into the program, so it works from any folder.
//
//go:embed policies/*.sql
var builtIn embed.FS

func main() {
	args := os.Args[1:]
	var stop bool
	var err error
	switch {
	case len(args) > 0 && args[0] == "serve":
		err = serveCommand(args[1:])
	case len(args) > 0 && args[0] == "review":
		stop, err = reviewCommand(args[1:])
	default:
		stop, err = checkCommand(args)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(2)
	}
	if stop {
		os.Exit(1)
	}
}

// checkCommand prints a report and says if the change should be stopped.
func checkCommand(args []string) (bool, error) {
	flags := flag.NewFlagSet("planwarden", flag.ExitOnError)
	format := flags.String("format", "text", "report format: text or json")
	policyDir := flags.String("policies", "", "folder with your own .sql rules (default: the built-in rules)")
	failOn := flags.String("fail-on", "LOW", "lowest severity that gives exit code 1: LOW, MEDIUM or HIGH")
	flags.Usage = func() {
		fmt.Fprintln(os.Stderr, "usage: planwarden [options] plan.json\n       planwarden review [options] plan.json\n       planwarden serve [options]")
		flags.PrintDefaults()
	}
	flags.Parse(args)
	if flags.NArg() != 1 {
		flags.Usage()
		os.Exit(2)
	}

	limit, ok := severityRank[*failOn]
	if !ok {
		return false, fmt.Errorf("unknown severity %q", *failOn)
	}
	write, ok := writers[*format]
	if !ok {
		return false, fmt.Errorf("unknown format %q", *format)
	}
	report, err := checkFile(flags.Arg(0), *policyDir)
	if err != nil {
		return false, err
	}
	if err := write(os.Stdout, report); err != nil {
		return false, err
	}
	return report.worst() >= limit, nil
}

func checkFile(path, policyDir string) (Report, error) {
	policies, err := loadPolicies(policyDir)
	if err != nil {
		return Report{}, err
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return Report{}, err
	}
	return checkPlan(filepath.Base(path), data, policies)
}

// loadPolicies reads the rules from a folder, or the built-in ones if dir is empty.
func loadPolicies(dir string) ([]Policy, error) {
	if dir != "" {
		return readPolicies(os.DirFS(dir))
	}
	folder, err := fs.Sub(builtIn, "policies")
	if err != nil {
		return nil, err
	}
	return readPolicies(folder)
}

// checkPlan does the whole check: plan -> database -> rules -> report.
// The terminal command and the web app both use it.
func checkPlan(name string, data []byte, policies []Policy) (Report, error) {
	resources, err := readPlan(data)
	if err != nil {
		return Report{}, err
	}
	db, err := openDB(resources)
	if err != nil {
		return Report{}, err
	}
	defer db.Close()

	after, err := checkAll(db, policies)
	if err != nil {
		return Report{}, err
	}
	before, err := checkBefore(resources, policies)
	if err != nil {
		return Report{}, err
	}
	items, err := mapItems(db, resources)
	if err != nil {
		return Report{}, err
	}
	var checked int
	if err := db.QueryRow(`SELECT COUNT(*) FROM resources`).Scan(&checked); err != nil {
		return Report{}, err
	}
	return newReport(name, checked, len(policies), compare(before, after), items), nil
}

// mapItems lists every resource, with what the internet can reach on it.
func mapItems(db *sql.DB, resources []Resource) ([]Item, error) {
	rows, err := db.Query(`SELECT address, group_concat(access, ', ') FROM internet_access GROUP BY address`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	access := map[string]string{}
	for rows.Next() {
		var address, text string
		if err := rows.Scan(&address, &text); err != nil {
			return nil, err
		}
		access[address] = text
	}

	var items []Item
	for _, r := range resources {
		items = append(items, Item{Address: r.Address, Type: r.Type, Action: r.Action, Access: access[r.Address]})
	}
	return items, rows.Err()
}
