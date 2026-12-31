package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// group makes the settings of a security group with ports that are open to everyone.
func group(ports ...int) string {
	var rules []string
	for _, p := range ports {
		rules = append(rules, fmt.Sprintf(`{"from_port": %d, "to_port": %d, "protocol": "tcp", "cidr_blocks": ["0.0.0.0/0"]}`, p, p))
	}
	return `{"ingress": [` + strings.Join(rules, ",") + `]}`
}

func changePlan(before, after string) string {
	return fmt.Sprintf(`{"resource_changes": [{"address": "aws_security_group.web", "mode": "managed",
		"type": "aws_security_group", "change": {"before": %s, "after": %s}}]}`, before, after)
}

func TestCompareBeforeAndAfter(t *testing.T) {
	tests := []struct {
		name, before, after string
		added, old, fixed   int
	}{
		{"new resource", "null", group(22), 1, 0, 0},
		{"nothing changes", group(22), group(22), 0, 1, 0},
		{"port closed", group(22), group(443), 0, 0, 1},
		{"resource deleted", group(22), "null", 0, 0, 1},
		{"second port opened", group(22), group(22, 3389), 1, 1, 0},
		{"one of two ports closed", group(22, 3389), group(22), 0, 1, 1},
		{"one port instead of another", group(22), group(5432), 1, 0, 1},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			r, err := checkText(t, changePlan(tt.before, tt.after))
			if err != nil {
				t.Fatal(err)
			}
			added, old := len(r.withStatus(statusNew)), len(r.withStatus(statusOld))
			if added != tt.added || old != tt.old || len(r.Fixed) != tt.fixed {
				t.Errorf("got %d new, %d old, %d fixed, want %d, %d, %d", added, old, len(r.Fixed), tt.added, tt.old, tt.fixed)
			}
		})
	}
}

// writeFile writes a file into a temporary folder and returns its path.
func writeFile(t *testing.T, text string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "file.json")
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestReviewStopsOnlyForNewProblems(t *testing.T) {
	for _, name := range []string{"GITHUB_STEP_SUMMARY", "GITHUB_EVENT_PATH"} {
		t.Setenv(name, "") // the tests also run in GitHub Actions
	}
	disk := `{"resource_changes": [{"address": "x", "mode": "managed", "type": "aws_ebs_volume", "change": {"after": {}}}]}`
	tests := []struct {
		name, plan, failOn string
		want               bool
	}{
		{"new high problem", changePlan("null", group(22)), "HIGH", true},
		{"old high problem", changePlan(group(22), group(22)), "LOW", false},
		{"new medium problem", disk, "HIGH", false},
		{"new medium problem, lower limit", disk, "MEDIUM", true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			stop, err := reviewCommand([]string{"-fail-on", tt.failOn, writeFile(t, tt.plan)})
			if err != nil || stop != tt.want {
				t.Errorf("got %v, %v, want %v", stop, err, tt.want)
			}
		})
	}
}

func TestReviewTextIsSafe(t *testing.T) {
	bad := Finding{PolicyID: "p", Policy: "Rule", Severity: "HIGH", Status: statusNew, Fix: "fix",
		Address: "aws_x.y[\"</code>\n# @team `x` ![a](http://b)\"]", Reason: "<img src=x>"}
	text := reviewText(newReport("plan.json", 1, 1, []Finding{bad}, nil), true)
	for _, part := range []string{"@team", "`x`", "![a]", "http://", "<img", "\n# "} {
		if strings.Contains(text, part) {
			t.Errorf("the comment contains %q:\n%s", part, text)
		}
	}
	if long := reviewText(newReport("plan.json", 1, 1, make30(bad), nil), true); !strings.Contains(long, "and 5 more") {
		t.Error("a long list should be cut")
	}
}

func make30(f Finding) []Finding {
	var list []Finding
	for range 30 {
		list = append(list, f)
	}
	return list
}

// fakeGitHub keeps the comments of pull request 7 in memory.
type fakeGitHub struct {
	comments []map[string]any
	refuse   bool
}

func (f *fakeGitHub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	var body struct{ Body string }
	json.NewDecoder(r.Body).Decode(&body)
	switch call := r.Method + " " + r.URL.Path; {
	case f.refuse || r.Header.Get("Authorization") != "Bearer secret":
		w.WriteHeader(http.StatusForbidden)
	case call == "GET /repos/shop/cloud/issues/7/comments":
		page := []map[string]any{}
		if r.URL.Query().Get("page") == "1" {
			page = f.comments[:min(commentsPerPage, len(f.comments))]
		} else if len(f.comments) > commentsPerPage {
			page = f.comments[commentsPerPage:]
		}
		json.NewEncoder(w).Encode(page)
	case call == "POST /repos/shop/cloud/issues/7/comments":
		f.add("Bot", body.Body)
		w.WriteHeader(http.StatusCreated)
	default:
		for _, c := range f.comments {
			if call == fmt.Sprintf("PATCH /repos/shop/cloud/issues/comments/%d", c["id"]) {
				c["body"] = body.Body
				return
			}
		}
		w.WriteHeader(http.StatusNotFound)
	}
}

func (f *fakeGitHub) add(kind, body string) {
	f.comments = append(f.comments, map[string]any{"id": len(f.comments) + 1, "body": body, "user": map[string]any{"type": kind}})
}

func TestCommentIsWrittenOnceAndThenUpdated(t *testing.T) {
	fake := &fakeGitHub{}
	fake.add("User", commentMark+" copied by a person")
	for range commentsPerPage {
		fake.add("User", "looks good")
	}
	server := httptest.NewServer(fake)
	defer server.Close()
	summary := writeFile(t, "")
	t.Setenv("GITHUB_API_URL", server.URL)
	t.Setenv("GITHUB_REPOSITORY", "shop/cloud")
	t.Setenv("GITHUB_TOKEN", "secret")
	t.Setenv("GITHUB_EVENT_PATH", writeFile(t, `{"pull_request": {"number": 7}}`))
	t.Setenv("GITHUB_STEP_SUMMARY", summary)

	for _, text := range []string{"first", "second"} {
		if err := publish(commentMark + text); err != nil {
			t.Fatal(err)
		}
	}
	if n := len(fake.comments); n != commentsPerPage+2 {
		t.Fatalf("got %d comments, want one new comment", n-commentsPerPage-1)
	}
	if got := fake.comments[commentsPerPage+1]["body"]; got != commentMark+"second" {
		t.Errorf("the comment was not updated: %v", got)
	}
	if got := fake.comments[0]["body"]; got != commentMark+" copied by a person" {
		t.Errorf("a person's comment was changed: %v", got)
	}
	if data, _ := os.ReadFile(summary); !strings.Contains(string(data), "second") {
		t.Error("the summary is missing")
	}

	// A refused comment must not hide the result.
	fake.refuse = true
	if stop, err := reviewCommand([]string{writeFile(t, changePlan("null", group(22)))}); err != nil || !stop {
		t.Errorf("got %v, %v", stop, err)
	}
}

func TestReviewThroughTheAPI(t *testing.T) {
	app, _ := newTestServer(t)
	var answer struct {
		Stop   bool
		Report Report
	}
	send(t, app, "POST", "/api/review?failOn=HIGH", changePlan(group(22), group(3389)), http.StatusOK, &answer)
	if !answer.Stop || len(answer.Report.Findings) != 1 || len(answer.Report.Fixed) != 1 {
		t.Errorf("wrong answer: %+v", answer)
	}
	var list []CheckSummary
	send(t, app, "GET", "/api/checks", "", http.StatusOK, &list)
	if len(list) != 0 {
		t.Error("a review must not be saved")
	}
	send(t, app, "POST", "/api/review", "{}", http.StatusBadRequest, nil)

	// A saved check keeps what was fixed, but does not count it as a problem.
	var saved Report
	send(t, app, "POST", "/api/checks", changePlan(group(22), group(443)), http.StatusCreated, nil)
	send(t, app, "GET", "/api/checks/1", "", http.StatusOK, &saved)
	send(t, app, "GET", "/api/checks", "", http.StatusOK, &list)
	if len(saved.Fixed) != 1 || len(saved.Findings) != 0 || list[0].High != 0 {
		t.Errorf("wrong check: %+v %+v", saved, list)
	}
}

func TestOldDatabaseFileIsUpdated(t *testing.T) {
	path := filepath.Join(t.TempDir(), "old.db")
	store, err := openStore(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Save(Report{Plan: "old.json", Findings: []Finding{{Severity: "HIGH", Status: statusNew}}}); err != nil {
		t.Fatal(err)
	}
	if _, err := store.db.Exec(`CREATE TABLE f AS SELECT id, check_id, policy_id, policy, severity, address, reason, fix FROM findings;
		DROP TABLE findings; ALTER TABLE f RENAME TO findings`); err != nil {
		t.Fatal(err)
	}
	store.db.Close()

	if store, err = openStore(path); err != nil {
		t.Fatal(err)
	}
	defer store.db.Close()
	if r, err := store.Get(1); err != nil || r.High != 1 || r.Findings[0].Status != statusNew {
		t.Errorf("got %+v, %v", r, err)
	}
}
