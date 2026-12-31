package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func builtInPolicies(t *testing.T) []Policy {
	t.Helper()
	policies, err := loadPolicies("")
	if err != nil {
		t.Fatal(err)
	}
	return policies
}

// checkText checks a plan with the built-in rules.
func checkText(t *testing.T, plan string) (Report, error) {
	t.Helper()
	return checkPlan("plan.json", []byte(plan), builtInPolicies(t))
}

func checkTestFile(t *testing.T, path string) Report {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	report, err := checkText(t, string(data))
	if err != nil {
		t.Fatal(err)
	}
	return report
}

// checkResource checks a plan with one resource and returns the names of the broken rules.
func checkResource(t *testing.T, kind, config string) []string {
	t.Helper()
	report, err := checkText(t, fmt.Sprintf(
		`{"resource_changes": [{"address": "x", "mode": "managed", "type": %q, "change": {"after": %s}}]}`, kind, config))
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, f := range report.Findings {
		names = append(names, f.Policy)
	}
	return names
}

func TestRiskyPlanBreaksEveryRule(t *testing.T) {
	report := checkTestFile(t, "testdata/risky_plan.json")
	broken := map[string]bool{}
	for _, f := range report.Findings {
		broken[f.Policy] = true
		if f.Address == "aws_s3_bucket_acl.old" {
			t.Error("a resource that is being deleted should be skipped")
		}
	}
	if len(broken) != report.Policies {
		t.Errorf("%d of %d rules found something: %v", len(broken), report.Policies, broken)
	}
	for i := 1; i < len(report.Findings); i++ {
		if severityRank[report.Findings[i-1].Severity] < severityRank[report.Findings[i].Severity] {
			t.Error("findings are not sorted by severity")
		}
	}
}

func TestSafePlanIsClean(t *testing.T) {
	report := checkTestFile(t, "testdata/safe_plan.json")
	if len(report.Findings) != 0 {
		t.Errorf("expected no findings, got %v", report.Findings)
	}
}

func TestOpenPorts(t *testing.T) {
	const admin, database = "Admin port is open to the whole internet", "Database port is open to the whole internet"
	tests := []struct {
		name, kind, config string
		want               []string
	}{
		{"port inside a range", "aws_security_group",
			`{"ingress": [{"from_port": 20, "to_port": 25, "protocol": "tcp", "cidr_blocks": ["10.0.0.0/8", "0.0.0.0/0"]}]}`, []string{admin}},
		{"every port", "aws_security_group",
			`{"ingress": [{"from_port": 0, "to_port": 0, "protocol": "-1", "cidr_blocks": ["0.0.0.0/0"]}]}`, []string{admin, admin, database, database, database, database}},
		{"IPv6", "aws_security_group",
			`{"ingress": [{"from_port": 22, "to_port": 22, "protocol": "tcp", "ipv6_cidr_blocks": ["::/0"]}]}`, []string{admin}},
		{"older rule resource", "aws_security_group_rule",
			`{"type": "ingress", "from_port": 3389, "to_port": 3389, "protocol": "tcp", "cidr_blocks": ["0.0.0.0/0"]}`, []string{admin}},
		{"outgoing traffic", "aws_security_group_rule",
			`{"type": "egress", "from_port": 22, "to_port": 22, "protocol": "tcp", "cidr_blocks": ["0.0.0.0/0"]}`, nil},
		{"newer rule resource", "aws_vpc_security_group_ingress_rule",
			`{"from_port": 5432, "to_port": 5432, "ip_protocol": "tcp", "cidr_ipv4": "0.0.0.0/0"}`, []string{database}},
		{"newer rule, every port", "aws_vpc_security_group_ingress_rule",
			`{"ip_protocol": "-1", "cidr_ipv6": "::/0"}`, []string{admin, admin, database, database, database, database}},
		{"web traffic", "aws_security_group",
			`{"ingress": [{"from_port": 443, "to_port": 443, "protocol": "tcp", "cidr_blocks": ["0.0.0.0/0"]}]}`, nil},
		{"private network", "aws_security_group",
			`{"ingress": [{"from_port": 22, "to_port": 22, "protocol": "tcp", "cidr_blocks": ["10.0.0.0/8"]}]}`, nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := checkResource(t, tt.kind, tt.config)
			if strings.Join(got, "|") != strings.Join(tt.want, "|") {
				t.Errorf("got %v, want %v", got, tt.want)
			}
		})
	}
}

func TestAdminPolicy(t *testing.T) {
	tests := []struct {
		name, statement string
		want            int
	}{
		{"single statement", `{"Effect":"Allow","Action":"*","Resource":"*"}`, 1},
		{"list", `[{"Effect":"Allow","Action":["s3:GetObject","*"],"Resource":["*"]}]`, 1},
		{"deny", `[{"Effect":"Deny","Action":"*","Resource":"*"}]`, 0},
		{"one bucket", `[{"Effect":"Allow","Action":"s3:*","Resource":"arn:aws:s3:::a/*"}]`, 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := checkResource(t, "aws_iam_policy", fmt.Sprintf(`{"policy": %q}`, `{"Statement":`+tt.statement+`}`))
			if len(got) != tt.want {
				t.Errorf("got %v, want %d finding(s)", got, tt.want)
			}
		})
	}
}

func TestWrongFileIsAnError(t *testing.T) {
	for _, plan := range []string{`not json`, `{"hello": "world"}`} {
		if _, err := checkText(t, plan); err == nil {
			t.Errorf("expected an error for %q", plan)
		}
	}
}

func TestEmptyPlanIsClean(t *testing.T) {
	for _, plan := range []string{`{"format_version": "1.2"}`, `{"format_version": "1.2", "resource_changes": []}`} {
		if report, err := checkText(t, plan); err != nil || len(report.Findings) != 0 {
			t.Errorf("%s: got %v, %v", plan, report.Findings, err)
		}
	}
}

func TestPolicyCannotChangeData(t *testing.T) {
	db, err := openDB([]Resource{{Address: "a", Type: "t", Config: "{}"}})
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	bad := Policy{Name: "bad", Query: "DELETE FROM resources RETURNING address, type"}
	if _, err := check(db, bad); err == nil {
		t.Error("expected an error when a policy tries to delete rows")
	}
}

func TestPolicyNeedsAKnownSeverity(t *testing.T) {
	if _, err := parsePolicy("-- name: a\n-- fix: b\n-- severity: high\nSELECT 1, 2"); err == nil {
		t.Error("expected an error for an unknown severity")
	}
}

func TestFailOn(t *testing.T) {
	plan := filepath.Join(t.TempDir(), "plan.json")
	config := `{"resource_changes": [{"address": "x", "mode": "managed", "type": "aws_ebs_volume", "change": {"after": {}}}]}`
	if err := os.WriteFile(plan, []byte(config), 0o600); err != nil {
		t.Fatal(err)
	}
	// An unencrypted disk is MEDIUM.
	for failOn, want := range map[string]bool{"LOW": true, "MEDIUM": true, "HIGH": false} {
		if stop, err := checkCommand([]string{"-fail-on", failOn, plan}); err != nil || stop != want {
			t.Errorf("fail-on %s: got %v, %v", failOn, stop, err)
		}
	}
	if _, err := checkCommand([]string{"-fail-on", "high", plan}); err == nil {
		t.Error("expected an error for an unknown severity")
	}
}
