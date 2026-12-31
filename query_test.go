package main

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

// queryBody makes the JSON body for POST /api/query with a plan that has one disk.
func queryBody(t *testing.T, query string) string {
	t.Helper()
	plan := `{"resource_changes": [{"address": "aws_ebs_volume.a", "type": "aws_ebs_volume",
		"change": {"actions": ["create"], "after": {"size": 100}}}]}`
	body, err := json.Marshal(map[string]any{"sql": query, "plan": json.RawMessage(plan)})
	if err != nil {
		t.Fatal(err)
	}
	return string(body)
}

func TestTryQuery(t *testing.T) {
	app, _ := newTestServer(t)
	var got QueryResult
	send(t, app, "POST", "/api/query",
		queryBody(t, `SELECT address, json_extract(config, '$.size') AS size, NULL AS missing FROM resources`), http.StatusOK, &got)
	want := QueryResult{Columns: []string{"address", "size", "missing"}, Rows: [][]string{{"aws_ebs_volume.a", "100", "NULL"}}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}

	const endless = `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT i FROM n`
	send(t, app, "POST", "/api/query", queryBody(t, endless), http.StatusOK, &got)
	if len(got.Rows) != maxQueryRows || !got.More {
		t.Errorf("got %d rows, more = %v", len(got.Rows), got.More)
	}
}

func TestTryQueryRefusesBadQueries(t *testing.T) {
	app, _ := newTestServer(t)
	file := filepath.Join(t.TempDir(), "other.db")
	tests := map[string]string{
		"empty":           ` `,
		"typing mistake":  `SELEC 1`,
		"unknown table":   `SELECT * FROM passwords`,
		"change the data": `DELETE FROM resources RETURNING address`,
		"other file":      `ATTACH '` + file + `' AS other; SELECT 1`,
		"huge value":      `SELECT length(randomblob(900000000))`,
		"never ends":      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT max(i) FROM n`,
	}
	for name, query := range tests {
		t.Run(name, func(t *testing.T) {
			var answer struct{ Error string }
			send(t, app, "POST", "/api/query", queryBody(t, query), http.StatusBadRequest, &answer)
			if answer.Error == "" {
				t.Error("expected an error message")
			}
		})
	}
	if _, err := os.Stat(file); err == nil {
		t.Error("a query could create a file")
	}
	send(t, app, "POST", "/api/query", `{"sql": "SELECT 1", "plan": {"hello": "world"}}`, http.StatusBadRequest, nil)
}

func TestMapItems(t *testing.T) {
	report := checkTestFile(t, "testdata/risky_plan.json")
	items := map[string]Item{}
	for _, i := range report.Items {
		items[strings.TrimPrefix(i.Address, "aws_")] = i
	}
	tests := []struct{ address, action, access string }{
		{"security_group.web", "create", "port 22, port 443"},
		{"db_instance.orders", "create", "public address"},
		{"db_instance.reports", "create", ""},
		{"s3_bucket_acl.invoices", "update", "public files"},
		{"s3_bucket.invoices", "keep", ""},
		{"instance.worker", "replace", ""},
		{"s3_bucket_acl.old", "delete", ""},
	}
	for _, tt := range tests {
		if got := items[tt.address]; got.Action != tt.action || got.Access != tt.access {
			t.Errorf("%s: got %q and %q, want %q and %q", tt.address, got.Action, got.Access, tt.action, tt.access)
		}
	}
}
