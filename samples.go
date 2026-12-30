package main

import (
	"embed"
	"fmt"
	"path"
	"strings"
)

// Each folder in samples/ holds a small Terraform project and the plan that Terraform made from it.
//
//go:embed samples
var sampleFiles embed.FS

// Sample is one example plan that can be tried in the web app.
type Sample struct {
	ID        string `json:"id"` // the folder name
	Title     string `json:"title"`
	Area      string `json:"area"`
	About     string `json:"about"`
	Resources int    `json:"resources"`
	High      int    `json:"high"`
	Medium    int    `json:"medium"`
	Low       int    `json:"low"`
}

// loadSamples checks every sample plan, so that the list can be filtered by result.
func loadSamples(policies []Policy) ([]Sample, error) {
	folders, err := sampleFiles.ReadDir("samples")
	if err != nil {
		return nil, err
	}
	var samples []Sample
	for _, folder := range folders {
		s, err := loadSample(folder.Name(), policies)
		if err != nil {
			return nil, fmt.Errorf("sample %s: %w", folder.Name(), err)
		}
		samples = append(samples, s)
	}
	return samples, nil
}

func loadSample(id string, policies []Policy) (Sample, error) {
	s := Sample{ID: id}
	code, err := sampleFiles.ReadFile(path.Join("samples", id, "main.tf"))
	if err != nil {
		return s, err
	}
	readHeader(string(code), map[string]*string{
		"# title:": &s.Title,
		"# area:":  &s.Area,
		"# about:": &s.About,
	})
	if s.Title == "" || s.Area == "" || s.About == "" {
		return s, fmt.Errorf("main.tf needs a title, an area and an about line")
	}

	plan, err := sampleFiles.ReadFile(path.Join("samples", id, "plan.json"))
	if err != nil {
		return s, err
	}
	report, err := checkPlan(id, plan, policies)
	if err != nil {
		return s, err
	}
	s.Resources, s.High, s.Medium, s.Low = report.Resources, report.High, report.Medium, report.Low
	return s, nil
}

// readHeader fills the fields from comment lines such as "# title: Online shop".
func readHeader(text string, fields map[string]*string) {
	for line := range strings.Lines(text) {
		for key, field := range fields {
			if value, ok := strings.CutPrefix(line, key); ok {
				*field = strings.TrimSpace(value)
			}
		}
	}
}
