package main

import (
	"fmt"
	"net/http"
	"testing"
)

// The plans in samples/ were made by Terraform itself, so this also tests real plan files.
func TestSamples(t *testing.T) {
	// high, medium and low problems
	want := map[string]string{
		"admin-policy":         "1 0 0",
		"admin-role-policy":    "1 0 0",
		"block-half-off":       "0 1 0",
		"blog":                 "2 2 0",
		"database-made-public": "1 0 0",
		"database-ports":       "4 0 0",
		"delete-by-mistake":    "0 0 1",
		"delete-everything":    "0 0 0",
		"deny-policy":          "0 0 0",
		"disks-not-encrypted":  "0 3 0",
		"empty":                "0 0 0",
		"every-port-open":      "6 0 0",
		"forgotten-database":   "1 2 1",
		"hidden-in-range":      "1 0 0",
		"large-platform":       "1 5 1",
		"limited-policy":       "0 0 0",
		"mixed-servers":        "0 1 0",
		"no-backups":           "0 2 0",
		"no-changes":           "0 1 0",
		"not-aws":              "0 0 0",
		"office-only":          "0 0 0",
		"old-metadata":         "0 1 0",
		"older-rule-resource":  "1 0 0",
		"photo-app":            "1 1 0",
		"public-bucket":        "1 0 0",
		"public-database":      "1 0 0",
		"public-server":        "0 0 0",
		"public-upload":        "1 0 0",
		"public-website":       "0 0 0",
		"remote-desktop-ipv6":  "1 0 0",
		"safe-bucket":          "0 0 0",
		"safe-database":        "0 0 0",
		"server-replaced":      "0 0 0",
		"shop-new-feature":     "1 2 0",
		"shop-risky":           "5 5 1",
		"shop-safe":            "0 0 0",
		"ssh-closed":           "0 0 0",
		"ssh-open":             "1 0 0",
	}
	samples, err := loadSamples(builtInPolicies(t))
	if err != nil {
		t.Fatal(err)
	}
	if len(samples) != len(want) {
		t.Errorf("got %d samples, want %d", len(samples), len(want))
	}
	for _, s := range samples {
		if got := fmt.Sprint(s.High, s.Medium, s.Low); got != want[s.ID] {
			t.Errorf("%s: got %s, want %s", s.ID, got, want[s.ID])
		}
	}
}

func TestSamplePlanIsServed(t *testing.T) {
	app, _ := newTestServer(t)
	var plan map[string]any
	send(t, app, "GET", "/samples/shop-risky/plan.json", "", http.StatusOK, &plan)
	if plan["format_version"] == nil {
		t.Error("the answer is not a plan")
	}
}
