package main

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"
)

func testLevel(t *testing.T, id string) Level {
	t.Helper()
	levels, err := loadLevels(builtInPolicies(t))
	if err != nil {
		t.Fatal(err)
	}
	i := slices.IndexFunc(levels, func(l Level) bool { return l.ID == id })
	return levels[i]
}

func TestScore(t *testing.T) {
	right := Move{"aws_instance.legacy", "server_metadata"}
	wrong := func(name string) Move { return Move{"aws_instance." + name, "server_metadata"} }
	tests := []struct {
		name, level   string
		round         Round
		stars, points int
	}{
		{"everything right", "four-servers", Round{Moves: []Move{right}}, 3, 100},
		{"wrong piece first", "four-servers", Round{Moves: []Move{{right.Address, "disk_unencrypted"}, right}}, 2, 50},
		{"with a hint", "four-servers", Round{Moves: []Move{right}, Hints: 1}, 2, 50},
		{"the same move twice", "four-servers", Round{Moves: []Move{right, right}}, 3, 100},
		{"nothing fixed", "four-servers", Round{}, 0, 0},
		{"three mistakes end the round", "four-servers", Round{Moves: []Move{wrong("web"), wrong("api"), wrong("worker"), right}}, 0, 0},
		{"safe plan", "website", Round{}, 3, 100},
		{"safe plan, one mistake", "website", Round{Moves: []Move{{"aws_lb.website", "open_admin_port"}}}, 2, 50},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := testLevel(t, tt.level).score(tt.round); got.Stars != tt.stars || got.Points != tt.points {
				t.Errorf("got %d stars and %d points, want %d and %d", got.Stars, got.Points, tt.stars, tt.points)
			}
		})
	}
}

// Every level can be finished with its own pieces, by following the hints.
func TestLevelsCanBeSolved(t *testing.T) {
	levels, err := loadLevels(builtInPolicies(t))
	if err != nil {
		t.Fatal(err)
	}
	for _, l := range levels {
		var moves []Move
		for m := l.hint(moves); m != (Move{}); m = l.hint(moves) {
			if !slices.ContainsFunc(l.pieces, func(p Piece) bool { return p.Rule == m.Rule }) {
				t.Fatalf("%s: no piece for %v", l.ID, m)
			}
			if !l.answer(m).Correct {
				t.Fatalf("%s: the hint %v is wrong", l.ID, m)
			}
			moves = append(moves, m)
		}
		if s := l.score(Round{Moves: moves}); s.Stars != 3 || len(s.Missed) != 0 {
			t.Errorf("%s: got %+v", l.ID, s)
		}
		// Except in the biggest level, some pieces do not belong there.
		needed := map[string]bool{}
		for _, m := range moves {
			needed[m.Rule] = true
		}
		if len(l.pieces) < min(11, max(4, len(needed)+2)) {
			t.Errorf("%s: only %d pieces", l.ID, len(l.pieces))
		}
	}
}

func TestGameThroughTheAPI(t *testing.T) {
	app, _ := newTestServer(t)

	// The level must not contain the answers.
	var level map[string]any
	send(t, app, "GET", "/api/levels/four-servers", "", http.StatusOK, &level)
	if text := fmt.Sprint(level); strings.Contains(text, "metadata service") || !strings.Contains(text, "http_tokens") {
		t.Errorf("wrong level: %s", text)
	}

	const right = `{"address": "aws_instance.legacy", "rule": "server_metadata"}`
	var answer Answer
	send(t, app, "POST", "/api/levels/four-servers/move", right, http.StatusOK, &answer)
	if !answer.Correct || answer.Problems != 1 || len(answer.Findings) != 1 {
		t.Errorf("wrong answer: %+v", answer)
	}
	send(t, app, "POST", "/api/levels/four-servers/move", `{"address": "aws_instance.legacy", "rule": "disk_unencrypted"}`, http.StatusOK, &answer)
	if answer.Correct || answer.Problems != 0 {
		t.Errorf("a wrong move must not tell anything: %+v", answer)
	}
	var hint Move
	send(t, app, "POST", "/api/levels/four-servers/hint", `{}`, http.StatusOK, &hint)
	if hint.Address != "aws_instance.legacy" {
		t.Errorf("wrong hint: %v", hint)
	}

	// The best result stays, also after a worse one.
	send(t, app, "POST", "/api/levels/four-servers/finish", `{"moves": [`+right+`], "hints": 1}`, http.StatusOK, nil)
	send(t, app, "POST", "/api/levels/four-servers/finish", `{"moves": []}`, http.StatusOK, nil)
	var list []struct {
		ID            string
		Stars, Points int
		Played        bool
	}
	send(t, app, "GET", "/api/levels", "", http.StatusOK, &list)
	for _, l := range list {
		if played := l.ID == "four-servers"; l.Played != played || (played && (l.Points != 50 || l.Stars != 2)) {
			t.Errorf("wrong result: %+v", l)
		}
	}

	send(t, app, "GET", "/api/levels/unknown", "", http.StatusNotFound, nil)
	send(t, app, "POST", "/api/levels/four-servers/move", `{"address": "unknown"}`, http.StatusBadRequest, nil)
}
