package main

import (
	"cmp"
	"encoding/json"
	"fmt"
	"io"
	"slices"
)

// Report is everything the output needs.
type Report struct {
	ID        int64     `json:"id,omitempty"`        // only set for saved checks
	CreatedAt string    `json:"createdAt,omitempty"` // only set for saved checks
	Plan      string    `json:"plan"`
	Resources int       `json:"resources"`
	Policies  int       `json:"policies"`
	High      int       `json:"high"`
	Medium    int       `json:"medium"`
	Low       int       `json:"low"`
	Findings  []Finding `json:"findings"`
	Items     []Item    `json:"items"`
}

// Item is one resource on the map in the web app.
type Item struct {
	Address string `json:"address"`
	Type    string `json:"type"`
	Action  string `json:"action"`
	Access  string `json:"access,omitempty"` // what the internet can reach, for example "port 22"
}

// writers holds one function per value of the -format option.
var writers = map[string]func(io.Writer, Report) error{
	"text": writeText,
	"json": writeJSON,
}

func newReport(plan string, resources, policies int, findings []Finding, items []Item) Report {
	r := Report{
		Plan:      plan,
		Resources: resources,
		Policies:  policies,
		Findings:  []Finding{}, // so that JSON shows [] and not null
		Items:     []Item{},
	}
	r.Findings = append(r.Findings, findings...)
	r.Items = append(r.Items, items...)

	// Most serious first. A stable sort keeps the order inside each severity.
	slices.SortStableFunc(r.Findings, func(a, b Finding) int {
		return cmp.Compare(severityRank[b.Severity], severityRank[a.Severity])
	})
	for _, f := range r.Findings {
		switch f.Severity {
		case "HIGH":
			r.High++
		case "MEDIUM":
			r.Medium++
		case "LOW":
			r.Low++
		}
	}
	return r
}

func writeText(w io.Writer, r Report) error {
	for _, f := range r.Findings {
		_, err := fmt.Fprintf(w, "%-6s  %s\n        %s: %s\n        Fix: %s\n\n",
			f.Severity, f.Policy, f.Address, f.Reason, f.Fix)
		if err != nil {
			return err
		}
	}
	_, err := fmt.Fprintf(w, "%d resources, %d rules, %d problems (%d high, %d medium, %d low)\n",
		r.Resources, r.Policies, len(r.Findings), r.High, r.Medium, r.Low)
	return err
}

func writeJSON(w io.Writer, r Report) error {
	encoder := json.NewEncoder(w)
	encoder.SetIndent("", "  ")
	return encoder.Encode(r)
}

// worst gives the rank of the most serious finding, or 0 when there is none.
func (r Report) worst() int {
	if len(r.Findings) == 0 {
		return 0
	}
	return severityRank[r.Findings[0].Severity] // findings are sorted
}
