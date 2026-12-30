package main

import (
	"cmp"
	"encoding/json"
	"fmt"
	"path"
	"slices"
)

// The game: the player repairs a plan. Each level has a few pieces, and each piece is the fix
// of one rule. The player reads the settings and puts the right piece on the right resource.
// The browser never gets the answers, it has to send each move to the server.

const maxMistakes = 3

// pieceNames are the short names of the fixes. A rule without one shows its fix instead.
var pieceNames = map[string]string{
	"admin_policy":         "Limit the permissions",
	"database_deletion":    "Protect from deletion",
	"database_no_backup":   "Turn on backups",
	"database_public":      "Hide it from the internet",
	"database_unencrypted": "Encrypt the database",
	"disk_unencrypted":     "Encrypt the disk",
	"open_admin_port":      "Close the admin port",
	"open_database_port":   "Close the database port",
	"server_metadata":      "Require metadata tokens",
	"storage_block_off":    "Block public access",
	"storage_public":       "Make the bucket private",
}

// levelList names the sample plan behind each level. The titles must not give the answer away.
var levelList = []struct{ id, sample, title, story string }{
	{"first-day", "ssh-open", "First day", "One small change to warm up. Read the settings and choose a piece."},
	{"four-servers", "mixed-servers", "Four servers", "They look the same, but do they have the same settings?"},
	{"website", "public-website", "The new website", "Marketing wants the website online today."},
	{"invoices", "public-bucket", "A place for invoices", "Accounting needs storage for its files."},
	{"file-transfer", "hidden-in-range", "File transfer", "A partner needs a few ports for sending files."},
	{"friday", "database-made-public", "A tiny edit on Friday", "Only one setting changes. What could go wrong?"},
	{"build-server", "admin-role-policy", "The build server", "The build needs permission to read one bucket."},
	{"blog", "blog", "Blog on a budget", "One server has to do everything."},
	{"photos", "photo-app", "The photo app", "Visitors upload photos, and a function makes them smaller."},
	{"shop", "shop-risky", "The online shop", "A whole system, written in a hurry."},
	{"shop-again", "shop-safe", "The shop, second try", "The team says that everything is fixed now. Do you believe them?"},
	{"platform", "large-platform", "The big platform", "59 resources, and the release is in an hour."},
}

// Level is one round of the game.
type Level struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Story     string `json:"story"`
	Resources int    `json:"resources"`

	items    []LevelItem
	pieces   []Piece
	findings []Finding // the answers
}

// LevelItem is a resource with its settings, but without the problems.
type LevelItem struct {
	Item
	Settings json.RawMessage `json:"settings"`
}

// Piece is a fix that the player can use as often as needed.
type Piece struct {
	Rule string `json:"rule"`
	Name string `json:"name"`
	Fix  string `json:"fix"`
}

// Move puts the piece of a rule on a resource.
type Move struct {
	Address string `json:"address"`
	Rule    string `json:"rule"`
}

// Answer tells the player if the piece belongs there.
type Answer struct {
	Correct  bool      `json:"correct"`
	Findings []Finding `json:"findings"` // what this piece has fixed
	Problems int       `json:"problems"` // how many pieces this resource needs in total
}

// Round is everything the player did before applying the plan.
type Round struct {
	Moves []Move `json:"moves"`
	Hints int    `json:"hints"`
}

// Score is the result of one round.
type Score struct {
	Level    string    `json:"level"`
	Stars    int       `json:"stars"`
	Points   int       `json:"points"`
	Fixed    int       `json:"fixed"`
	Total    int       `json:"total"`
	Mistakes int       `json:"mistakes"`
	Missed   []Finding `json:"missed"`
}

func loadLevels(policies []Policy) ([]Level, error) {
	var levels []Level
	for _, l := range levelList {
		plan, err := sampleFiles.ReadFile(path.Join("samples", l.sample, "plan.json"))
		if err != nil {
			return nil, err
		}
		resources, err := readPlan(plan)
		if err != nil {
			return nil, err
		}
		report, err := checkPlan(l.sample, plan, policies)
		if err != nil {
			return nil, fmt.Errorf("level %s: %w", l.id, err)
		}
		level := Level{ID: l.id, Title: l.title, Story: l.story, Resources: report.Resources, findings: report.Findings}
		for i, item := range report.Items { // items and resources have the same order
			settings := json.RawMessage(resources[i].Config)
			if len(settings) == 0 {
				settings = json.RawMessage("null") // a deleted resource
			}
			level.items = append(level.items, LevelItem{Item: item, Settings: settings})
		}
		level.pieces = pieces(level.findings, policies, len(levels))
		levels = append(levels, level)
	}
	return levels, nil
}

// pieces returns the fixes that the level needs and a few that it does not need.
func pieces(findings []Finding, policies []Policy, level int) []Piece {
	needed := map[string]bool{}
	for _, f := range findings {
		needed[f.PolicyID] = true
	}
	size := max(4, len(needed)+2)
	for i := range policies { // each level starts at another rule, so the extra pieces are different
		if len(needed) >= size {
			break
		}
		needed[policies[(level*3+i)%len(policies)].ID] = true
	}
	var list []Piece
	for _, p := range policies {
		if needed[p.ID] {
			list = append(list, Piece{Rule: p.ID, Name: cmp.Or(pieceNames[p.ID], p.Fix), Fix: p.Fix})
		}
	}
	return list
}

// problems returns the moves that repair the level, the most serious first.
func (l Level) problems() []Move {
	var moves []Move
	for _, f := range l.findings {
		m := Move{Address: f.Address, Rule: f.PolicyID}
		if !slices.Contains(moves, m) { // a rule can find two problems in one resource
			moves = append(moves, m)
		}
	}
	return moves
}

func (l Level) answer(move Move) Answer {
	a := Answer{Findings: []Finding{}}
	for _, f := range l.findings {
		if f.Address == move.Address && f.PolicyID == move.Rule {
			a.Correct = true
			a.Findings = append(a.Findings, f)
		}
	}
	if a.Correct { // a wrong move must not tell that something else is broken here
		for _, m := range l.problems() {
			if m.Address == move.Address {
				a.Problems++
			}
		}
	}
	return a
}

// hint returns a move that is still missing, or an empty one when nothing is.
func (l Level) hint(done []Move) Move {
	for _, m := range l.problems() {
		if !slices.Contains(done, m) {
			return m
		}
	}
	return Move{}
}

// score counts the points. It checks every move again and does not trust the browser.
func (l Level) score(round Round) Score {
	problems := l.problems()
	s := Score{Level: l.ID, Total: len(problems), Missed: []Finding{}}
	done := map[Move]bool{}
	for _, m := range round.Moves {
		if done[m] || s.Mistakes == maxMistakes {
			continue
		}
		if slices.Contains(problems, m) {
			done[m] = true
			s.Fixed++
		} else {
			s.Mistakes++
		}
	}
	for _, f := range l.findings {
		if !done[Move{Address: f.Address, Rule: f.PolicyID}] {
			s.Missed = append(s.Missed, f)
		}
	}

	hints := max(0, round.Hints)
	s.Points = 100 * s.Fixed
	if s.Total == 0 {
		s.Points = 100 // the right answer is to change nothing
	}
	s.Points = max(0, s.Points-50*(s.Mistakes+hints))

	switch {
	case s.Mistakes == maxMistakes:
		s.Stars = 0
	case s.Fixed == s.Total && s.Mistakes+hints == 0:
		s.Stars = 3
	case s.Fixed == s.Total:
		s.Stars = 2
	case s.Fixed*2 >= s.Total:
		s.Stars = 1
	}
	return s
}
