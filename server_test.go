package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func newTestServer(t *testing.T) (http.Handler, *Store) {
	t.Helper()
	store, err := openStore(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.db.Close() })
	policies := builtInPolicies(t)
	levels, err := loadLevels(policies)
	if err != nil {
		t.Fatal(err)
	}
	return (&server{store: store, policies: policies, levels: levels}).routes(), store
}

// send makes a request, checks the status and reads the JSON answer into result.
func send(t *testing.T, h http.Handler, method, path, body string, status int, result any) {
	t.Helper()
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(method, path, strings.NewReader(body)))
	if w.Code != status {
		t.Fatalf("%s %s: got status %d, want %d: %s", method, path, w.Code, status, w.Body)
	}
	if result != nil {
		if err := json.Unmarshal(w.Body.Bytes(), result); err != nil {
			t.Fatal(err)
		}
	}
}

func TestCheckIsSavedAndDeleted(t *testing.T) {
	app, store := newTestServer(t)
	plan, err := os.ReadFile("testdata/risky_plan.json")
	if err != nil {
		t.Fatal(err)
	}

	var created, loaded Report
	send(t, app, "POST", "/api/checks?name=shop.json", string(plan), http.StatusCreated, &created)
	send(t, app, "GET", "/api/checks/1", "", http.StatusOK, &loaded)
	if !reflect.DeepEqual(created, loaded) {
		t.Errorf("the saved check is different:\n%v\n%v", created, loaded)
	}

	var list []CheckSummary
	send(t, app, "GET", "/api/checks", "", http.StatusOK, &list)
	if len(list) != 1 || list[0].Plan != "shop.json" || list[0].High != created.High || list[0].Low != created.Low {
		t.Errorf("wrong list: %v", list)
	}

	send(t, app, "DELETE", "/api/checks/1", "", http.StatusNoContent, nil)
	send(t, app, "GET", "/api/checks/1", "", http.StatusNotFound, nil)
	send(t, app, "DELETE", "/api/checks/1", "", http.StatusNotFound, nil)
	var left int
	if err := store.db.QueryRow(`SELECT COUNT(*) FROM findings`).Scan(&left); err != nil || left != 0 {
		t.Errorf("%d findings left after deleting the check, %v", left, err)
	}
}

func TestBadRequests(t *testing.T) {
	app, _ := newTestServer(t)
	send(t, app, "POST", "/api/checks", "not json", http.StatusBadRequest, nil)
	send(t, app, "GET", "/api/checks/abc", "", http.StatusBadRequest, nil)
	send(t, app, "POST", "/api/checks", strings.Repeat(" ", maxPlanSize+1), http.StatusRequestEntityTooLarge, nil)

	// A bad plan must not be saved.
	var list []CheckSummary
	send(t, app, "GET", "/api/checks", "", http.StatusOK, &list)
	if len(list) != 0 {
		t.Errorf("expected no checks, got %v", list)
	}
}

func TestOtherWebsitesCannotSendChanges(t *testing.T) {
	app, _ := newTestServer(t)
	r := httptest.NewRequest("DELETE", "/api/checks/1", nil)
	r.Header.Set("Sec-Fetch-Site", "cross-site")
	w := httptest.NewRecorder()
	app.ServeHTTP(w, r)
	if w.Code != http.StatusForbidden {
		t.Errorf("got status %d, want 403", w.Code)
	}
}
