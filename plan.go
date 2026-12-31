package main

import (
	"encoding/json"
	"errors"
	"fmt"
)

// Resource is one cloud resource in the plan.
type Resource struct {
	Address string // for example "aws_s3_bucket.logs"
	Type    string // for example "aws_s3_bucket"
	Action  string // create, update, replace, delete or keep
	Config  string // the settings after the plan is applied, as JSON text. Empty if it is deleted.
	Before  string // the settings before the plan is applied. Empty if it is new.
}

// planFile holds the parts of `terraform show -json` output that we need.
type planFile struct {
	FormatVersion   string `json:"format_version"`
	ResourceChanges []struct {
		Address string `json:"address"`
		Mode    string `json:"mode"`
		Type    string `json:"type"`
		Change  struct {
			Actions []string        `json:"actions"`
			Before  json.RawMessage `json:"before"`
			After   json.RawMessage `json:"after"`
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
		// "data" entries are only read, Terraform does not manage them.
		if rc.Mode == "data" {
			continue
		}
		r := Resource{Address: rc.Address, Type: rc.Type, Action: actionName(rc.Change.Actions)}
		r.Config, r.Before = settings(rc.Change.After), settings(rc.Change.Before)
		resources = append(resources, r)
	}
	return resources, nil
}

func settings(data json.RawMessage) string {
	if string(data) == "null" {
		return ""
	}
	return string(data)
}

// actionName turns Terraform's list of actions into one word.
// Terraform writes a replacement as two actions, "delete" and "create".
func actionName(actions []string) string {
	switch {
	case len(actions) == 2:
		return "replace"
	case len(actions) == 1 && (actions[0] == "create" || actions[0] == "update" || actions[0] == "delete"):
		return actions[0]
	default:
		return "keep"
	}
}
