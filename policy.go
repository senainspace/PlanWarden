package main

import (
	"database/sql"
	"fmt"
	"io/fs"
	"strings"
)

// Policy is one .sql file. Its query returns a row for every resource that breaks the rule.
type Policy struct {
	ID       string `json:"id"` // the file name without .sql
	Name     string `json:"name"`
	Severity string `json:"severity"`
	Fix      string `json:"fix"`
	Code     string `json:"code,omitempty"` // the fix as Terraform code, if one line can show it
	Query    string `json:"query"`
}

// Finding is one resource that breaks one policy.
type Finding struct {
	PolicyID string `json:"policyId"`
	Policy   string `json:"policy"`
	Severity string `json:"severity"`
	Address  string `json:"address"`
	Reason   string `json:"reason"`
	Fix      string `json:"fix"`
}

var severityRank = map[string]int{"LOW": 1, "MEDIUM": 2, "HIGH": 3}

func readPolicies(folder fs.FS) ([]Policy, error) {
	names, err := fs.Glob(folder, "*.sql")
	if err != nil {
		return nil, err
	}
	if len(names) == 0 {
		return nil, fmt.Errorf("no .sql files in the policy folder")
	}

	var policies []Policy
	for _, name := range names {
		data, err := fs.ReadFile(folder, name)
		if err != nil {
			return nil, err
		}
		p, err := parsePolicy(string(data))
		if err != nil {
			return nil, fmt.Errorf("%s: %w", name, err)
		}
		p.ID = strings.TrimSuffix(name, ".sql")
		policies = append(policies, p)
	}
	return policies, nil
}

// parsePolicy reads the "-- key: value" lines at the top of a rule.
func parsePolicy(text string) (Policy, error) {
	p := Policy{Query: text}
	fields := map[string]*string{
		"-- name:":     &p.Name,
		"-- severity:": &p.Severity,
		"-- fix:":      &p.Fix,
		"-- code:":     &p.Code,
	}
	for line := range strings.Lines(text) {
		for key, field := range fields {
			if value, ok := strings.CutPrefix(line, key); ok {
				*field = strings.TrimSpace(value)
			}
		}
	}
	if p.Name == "" || p.Fix == "" {
		return p, fmt.Errorf("needs a \"-- name:\" and a \"-- fix:\" line")
	}
	if severityRank[p.Severity] == 0 {
		return p, fmt.Errorf("severity must be LOW, MEDIUM or HIGH, not %q", p.Severity)
	}
	return p, nil
}

func checkAll(db *sql.DB, policies []Policy) ([]Finding, error) {
	var all []Finding
	for _, p := range policies {
		found, err := check(db, p)
		if err != nil {
			return nil, fmt.Errorf("policy %q: %w", p.Name, err)
		}
		all = append(all, found...)
	}
	return all, nil
}

func check(db *sql.DB, p Policy) ([]Finding, error) {
	rows, err := db.Query(p.Query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var found []Finding
	for rows.Next() {
		f := Finding{PolicyID: p.ID, Policy: p.Name, Severity: p.Severity, Fix: p.Fix}
		if err := rows.Scan(&f.Address, &f.Reason); err != nil {
			return nil, err
		}
		found = append(found, f)
	}
	return found, rows.Err()
}
