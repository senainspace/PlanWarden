package main

import (
	"encoding/json"
	"errors"
	"fmt"
)

// Resource is one cloud resource as it will look after the plan is applied.
type Resource struct {
	Address string // for example "aws_s3_bucket.logs"
	Type    string // for example "aws_s3_bucket"
	Config  string // the resource's settings, as JSON text
}

// planFile holds the parts of `terraform show -json` output that we need.
type planFile struct {
	FormatVersion   string `json:"format_version"`
	ResourceChanges []struct {
		Address string `json:"address"`
		Mode    string `json:"mode"`
		Type    string `json:"type"`
		Change  struct {
			After json.RawMessage `json:"after"`
		} `json:"change"`
	} `json:"resource_changes"`
}

func readPlan(data []byte) ([]Resource, error) {
	var plan planFile
	if err := json.Unmarshal(data, &plan); err != nil {
		return nil, fmt.Errorf("the file is not a valid plan: %w", err)
	}
	// Without this check, any other JSON file would look like a clean plan.
	if plan.FormatVersion == "" && plan.ResourceChanges == nil {
		return nil, errors.New("the file does not look like a Terraform plan")
	}

	var resources []Resource
	for _, rc := range plan.ResourceChanges {
		// "data" entries are only read, and a null "after" means the resource is deleted.
		if rc.Mode == "data" || len(rc.Change.After) == 0 || string(rc.Change.After) == "null" {
			continue
		}
		resources = append(resources, Resource{
			Address: rc.Address,
			Type:    rc.Type,
			Config:  string(rc.Change.After),
		})
	}
	return resources, nil
}
