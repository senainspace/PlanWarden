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
	"slices"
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
	levels   []Level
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
	levels, err := loadLevels(policies)
	if err != nil {
		return err
	}
	store, err := openStore(*dbPath)
	if err != nil {
		return err
	}
	defer store.db.Close()

	app := &server{store: store, policies: policies, samples: samples, levels: levels}
	httpServer := &http.Server{Addr: *addr, Handler: app.routes(), ReadHeaderTimeout: 5 * time.Second}
	fmt.Printf("PlanWarden is running on http://%s\n", *addr)
	return httpServer.ListenAndServe()
}

func (s *server) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/rules", s.listRules)
	mux.HandleFunc("GET /api/samples", s.listSamples)
	mux.HandleFunc("GET /api/levels", s.listLevels)
	mux.HandleFunc("GET /api/levels/{id}", s.getLevel)
	mux.HandleFunc("POST /api/levels/{id}/move", s.move)
	mux.HandleFunc("POST /api/levels/{id}/hint", s.hint)
	mux.HandleFunc("POST /api/levels/{id}/finish", s.finishLevel)
	mux.HandleFunc("POST /api/query", s.tryQuery)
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
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxPlanSize))
	if err != nil {
		sendMessage(w, http.StatusRequestEntityTooLarge, "the plan is larger than 20 MB")
		return
	}
	name := r.URL.Query().Get("name")
	if name == "" {
		name = "plan.json"
	}
	report, err := checkPlan(name, data, s.policies)
	if err != nil {
		sendMessage(w, http.StatusBadRequest, err.Error())
		return
	}
	report, err = s.store.Save(report)
	if err != nil {
		sendError(w, err)
		return
	}
	sendJSON(w, http.StatusCreated, report)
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

// listLevels sends every level with the best result so far.
func (s *server) listLevels(w http.ResponseWriter, r *http.Request) {
	best, err := s.store.BestScores()
	if err != nil {
		sendError(w, err)
		return
	}
	type entry struct {
		Level
		Played bool `json:"played"`
		Stars  int  `json:"stars"`
		Points int  `json:"points"`
	}
	list := []entry{}
	for _, l := range s.levels {
		score, played := best[l.ID]
		list = append(list, entry{Level: l, Played: played, Stars: score.Stars, Points: score.Points})
	}
	sendJSON(w, http.StatusOK, list)
}

func (s *server) getLevel(w http.ResponseWriter, r *http.Request) {
	level, ok := s.findLevel(w, r)
	if !ok {
		return
	}
	sendJSON(w, http.StatusOK, struct {
		Level
		Items  []LevelItem `json:"items"`
		Pieces []Piece     `json:"pieces"`
	}{level, level.items, level.pieces})
}

func (s *server) move(w http.ResponseWriter, r *http.Request) {
	level, ok := s.findLevel(w, r)
	if !ok {
		return
	}
	var move Move
	if !readJSON(w, r, &move) {
		return
	}
	if !slices.ContainsFunc(level.items, func(i LevelItem) bool { return i.Address == move.Address }) {
		sendMessage(w, http.StatusBadRequest, "this resource is not in the level")
		return
	}
	sendJSON(w, http.StatusOK, level.answer(move))
}

func (s *server) hint(w http.ResponseWriter, r *http.Request) {
	level, ok := s.findLevel(w, r)
	if !ok {
		return
	}
	var round Round
	if !readJSON(w, r, &round) {
		return
	}
	sendJSON(w, http.StatusOK, level.hint(round.Moves))
}

func (s *server) finishLevel(w http.ResponseWriter, r *http.Request) {
	level, ok := s.findLevel(w, r)
	if !ok {
		return
	}
	var round Round
	if !readJSON(w, r, &round) {
		return
	}
	score := level.score(round)
	if err := s.store.SaveScore(score); err != nil {
		sendError(w, err)
		return
	}
	sendJSON(w, http.StatusOK, score)
}

func (s *server) findLevel(w http.ResponseWriter, r *http.Request) (Level, bool) {
	i := slices.IndexFunc(s.levels, func(l Level) bool { return l.ID == r.PathValue("id") })
	if i < 0 {
		sendMessage(w, http.StatusNotFound, "level not found")
		return Level{}, false
	}
	return s.levels[i], true
}

// readJSON reads a small JSON body into value.
func readJSON(w http.ResponseWriter, r *http.Request, value any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 100_000)).Decode(value); err != nil {
		sendMessage(w, http.StatusBadRequest, "the request is not valid JSON")
		return false
	}
	return true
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
