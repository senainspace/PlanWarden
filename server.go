package main

import (
	"embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net/http"
	"strconv"
	"time"
)

// The built React app is packed into the program.
//
//go:embed web/dist
var webFiles embed.FS

const maxPlanSize = 20 << 20 // 20 MB

type server struct {
	store    *Store
	policies []Policy
	samples  []Sample
}

func serveCommand(args []string) error {
	flags := flag.NewFlagSet("planwarden serve", flag.ExitOnError)
	addr := flags.String("addr", "localhost:8080", "address to listen on")
	dbPath := flags.String("db", "planwarden.db", "SQLite file for the previous checks")
	policyDir := flags.String("policies", "", "folder with your own .sql rules (default: the built-in rules)")
	flags.Parse(args)

	policies, err := loadPolicies(*policyDir)
	if err != nil {
		return err
	}
	samples, err := loadSamples(policies)
	if err != nil {
		return err
	}
	store, err := openStore(*dbPath)
	if err != nil {
		return err
	}
	defer store.db.Close()

	app := &server{store: store, policies: policies, samples: samples}
	httpServer := &http.Server{Addr: *addr, Handler: app.routes(), ReadHeaderTimeout: 5 * time.Second}
	fmt.Printf("PlanWarden is running on http://%s\n", *addr)
	return httpServer.ListenAndServe()
}

func (s *server) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/rules", s.listRules)
	mux.HandleFunc("GET /api/samples", s.listSamples)
	mux.HandleFunc("POST /api/query", s.tryQuery)
	mux.HandleFunc("POST /api/review", s.review)
	mux.HandleFunc("GET /api/checks", s.listChecks)
	mux.HandleFunc("POST /api/checks", s.createCheck)
	mux.HandleFunc("GET /api/checks/{id}", s.getCheck)
	mux.HandleFunc("DELETE /api/checks/{id}", s.deleteCheck)
	mux.Handle("GET /samples/", http.FileServerFS(sampleFiles))
	mux.Handle("GET /", http.FileServerFS(webFolder()))

	// Stops other websites from sending changes to this server through the user's browser.
	return http.NewCrossOriginProtection().Handler(mux)
}

func webFolder() fs.FS {
	folder, err := fs.Sub(webFiles, "web/dist")
	if err != nil {
		panic(err) // only possible if the folder name above is wrong
	}
	return folder
}

func (s *server) listRules(w http.ResponseWriter, r *http.Request) {
	sendJSON(w, http.StatusOK, s.policies)
}

func (s *server) listSamples(w http.ResponseWriter, r *http.Request) {
	sendJSON(w, http.StatusOK, s.samples)
}

func (s *server) listChecks(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.List()
	if err != nil {
		sendError(w, err)
		return
	}
	sendJSON(w, http.StatusOK, list)
}

// createCheck takes the plan as the request body and its file name as ?name=.
func (s *server) createCheck(w http.ResponseWriter, r *http.Request) {
	report, ok := s.checkBody(w, r)
	if !ok {
		return
	}
	report, err := s.store.Save(report)
	if err != nil {
		sendError(w, err)
		return
	}
	sendJSON(w, http.StatusCreated, report)
}

// review answers what the GitHub action would say about a plan. Nothing is saved.
// ?failOn= is the lowest severity that stops the merge.
func (s *server) review(w http.ResponseWriter, r *http.Request) {
	limit, ok := severityRank[r.URL.Query().Get("failOn")]
	if !ok {
		sendMessage(w, http.StatusBadRequest, "failOn must be LOW, MEDIUM or HIGH")
		return
	}
	report, ok := s.checkBody(w, r)
	if !ok {
		return
	}
	sendJSON(w, http.StatusOK, struct {
		Stop   bool   `json:"stop"`
		Report Report `json:"report"`
	}{report.worstNew() >= limit, report})
}

// checkBody checks the plan in the request body. If that fails, it sends the error itself.
func (s *server) checkBody(w http.ResponseWriter, r *http.Request) (Report, bool) {
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxPlanSize))
	if err != nil {
		sendMessage(w, http.StatusRequestEntityTooLarge, "the plan is larger than 20 MB")
		return Report{}, false
	}
	name := r.URL.Query().Get("name")
	if name == "" {
		name = "plan.json"
	}
	report, err := checkPlan(name, data, s.policies)
	if err != nil {
		sendMessage(w, http.StatusBadRequest, err.Error())
		return Report{}, false
	}
	return report, true
}

// tryQuery runs a query from the rule editor on the plan that is sent with it.
func (s *server) tryQuery(w http.ResponseWriter, r *http.Request) {
	var body struct {
		SQL  string          `json:"sql"`
		Plan json.RawMessage `json:"plan"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxPlanSize)).Decode(&body); err != nil {
		sendMessage(w, http.StatusBadRequest, "the request is not valid JSON, or it is larger than 20 MB")
		return
	}
	result, err := runQuery(r.Context(), body.Plan, body.SQL)
	if err != nil {
		sendMessage(w, http.StatusBadRequest, err.Error())
		return
	}
	sendJSON(w, http.StatusOK, result)
}

func (s *server) getCheck(w http.ResponseWriter, r *http.Request) {
	id, ok := readID(w, r)
	if !ok {
		return
	}
	report, err := s.store.Get(id)
	if err != nil {
		sendError(w, err)
		return
	}
	sendJSON(w, http.StatusOK, report)
}

func (s *server) deleteCheck(w http.ResponseWriter, r *http.Request) {
	id, ok := readID(w, r)
	if !ok {
		return
	}
	if err := s.store.Delete(id); err != nil {
		sendError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func readID(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		sendMessage(w, http.StatusBadRequest, "the id must be a number")
		return 0, false
	}
	return id, true
}

func sendJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		log.Println("could not send the answer:", err)
	}
}

func sendMessage(w http.ResponseWriter, status int, message string) {
	sendJSON(w, status, map[string]string{"error": message})
}

// sendError hides the details of unexpected errors from the user and logs them instead.
func sendError(w http.ResponseWriter, err error) {
	if errors.Is(err, errNotFound) {
		sendMessage(w, http.StatusNotFound, err.Error())
		return
	}
	log.Println(err)
	sendMessage(w, http.StatusInternalServerError, "something went wrong on the server")
}
