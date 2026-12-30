package main

import (
	"database/sql"
	"errors"
	"time"
)

// Store keeps the finished checks in a SQLite file.
// The plan itself is not saved, because plans can contain passwords.
type Store struct {
	db *sql.DB
}

const storeSchema = `
CREATE TABLE IF NOT EXISTS checks (
    id         INTEGER PRIMARY KEY,
    created_at TEXT    NOT NULL,
    plan       TEXT    NOT NULL,
    resources  INTEGER NOT NULL,
    policies   INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS findings (
    id        INTEGER PRIMARY KEY,
    check_id  INTEGER NOT NULL REFERENCES checks(id) ON DELETE CASCADE,
    policy_id TEXT NOT NULL,
    policy    TEXT NOT NULL,
    severity  TEXT NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH')),
    address   TEXT NOT NULL,
    reason    TEXT NOT NULL,
    fix       TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS items (
    id       INTEGER PRIMARY KEY,
    check_id INTEGER NOT NULL REFERENCES checks(id) ON DELETE CASCADE,
    address  TEXT NOT NULL,
    type     TEXT NOT NULL,
    action   TEXT NOT NULL,
    access   TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS scores (
    level  TEXT PRIMARY KEY,
    stars  INTEGER NOT NULL,
    points INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS findings_by_check ON findings(check_id);
CREATE INDEX IF NOT EXISTS items_by_check ON items(check_id);
`

var errNotFound = errors.New("check not found")

func openStore(path string) (*Store, error) {
	// SQLite ignores foreign keys unless they are switched on for each connection.
	db, err := sql.Open("sqlite", path+"?_pragma=foreign_keys(1)")
	if err != nil {
		return nil, err
	}
	// SQLite allows one writer at a time, and one connection keeps that simple.
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(storeSchema); err != nil {
		db.Close()
		return nil, err
	}
	return &Store{db: db}, nil
}

// Save writes a check with its findings and items together: either everything is saved or nothing.
func (s *Store) Save(r Report) (Report, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return r, err
	}
	defer tx.Rollback() // does nothing after a successful commit

	r.CreatedAt = time.Now().UTC().Format(time.RFC3339)
	result, err := tx.Exec(`INSERT INTO checks (created_at, plan, resources, policies) VALUES (?, ?, ?, ?)`,
		r.CreatedAt, r.Plan, r.Resources, r.Policies)
	if err != nil {
		return r, err
	}
	if r.ID, err = result.LastInsertId(); err != nil {
		return r, err
	}
	for _, f := range r.Findings {
		_, err := tx.Exec(`INSERT INTO findings (check_id, policy_id, policy, severity, address, reason, fix)
			VALUES (?, ?, ?, ?, ?, ?, ?)`, r.ID, f.PolicyID, f.Policy, f.Severity, f.Address, f.Reason, f.Fix)
		if err != nil {
			return r, err
		}
	}
	for _, i := range r.Items {
		_, err := tx.Exec(`INSERT INTO items (check_id, address, type, action, access) VALUES (?, ?, ?, ?, ?)`,
			r.ID, i.Address, i.Type, i.Action, i.Access)
		if err != nil {
			return r, err
		}
	}
	return r, tx.Commit()
}

// CheckSummary is one line in the list of previous checks.
type CheckSummary struct {
	ID        int64  `json:"id"`
	CreatedAt string `json:"createdAt"`
	Plan      string `json:"plan"`
	High      int    `json:"high"`
	Medium    int    `json:"medium"`
	Low       int    `json:"low"`
}

// List returns the newest checks first.
func (s *Store) List() ([]CheckSummary, error) {
	// LEFT JOIN keeps the clean checks, which have no findings.
	rows, err := s.db.Query(`
		SELECT c.id, c.created_at, c.plan,
		       COUNT(CASE f.severity WHEN 'HIGH'   THEN 1 END),
		       COUNT(CASE f.severity WHEN 'MEDIUM' THEN 1 END),
		       COUNT(CASE f.severity WHEN 'LOW'    THEN 1 END)
		FROM checks c
		LEFT JOIN findings f ON f.check_id = c.id
		GROUP BY c.id
		ORDER BY c.id DESC
		LIMIT 50`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := []CheckSummary{}
	for rows.Next() {
		var c CheckSummary
		if err := rows.Scan(&c.ID, &c.CreatedAt, &c.Plan, &c.High, &c.Medium, &c.Low); err != nil {
			return nil, err
		}
		list = append(list, c)
	}
	return list, rows.Err()
}

// Get loads one check with its findings and items.
func (s *Store) Get(id int64) (Report, error) {
	var createdAt, plan string
	var resources, policies int
	err := s.db.QueryRow(`SELECT created_at, plan, resources, policies FROM checks WHERE id = ?`, id).
		Scan(&createdAt, &plan, &resources, &policies)
	if errors.Is(err, sql.ErrNoRows) {
		return Report{}, errNotFound
	}
	if err != nil {
		return Report{}, err
	}
	findings, err := s.findings(id)
	if err != nil {
		return Report{}, err
	}
	items, err := s.items(id)
	if err != nil {
		return Report{}, err
	}
	report := newReport(plan, resources, policies, findings, items)
	report.ID, report.CreatedAt = id, createdAt
	return report, nil
}

func (s *Store) findings(checkID int64) ([]Finding, error) {
	rows, err := s.db.Query(`SELECT policy_id, policy, severity, address, reason, fix
		FROM findings WHERE check_id = ? ORDER BY id`, checkID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var findings []Finding
	for rows.Next() {
		var f Finding
		if err := rows.Scan(&f.PolicyID, &f.Policy, &f.Severity, &f.Address, &f.Reason, &f.Fix); err != nil {
			return nil, err
		}
		findings = append(findings, f)
	}
	return findings, rows.Err()
}

func (s *Store) items(checkID int64) ([]Item, error) {
	rows, err := s.db.Query(`SELECT address, type, action, access FROM items WHERE check_id = ? ORDER BY id`, checkID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var items []Item
	for rows.Next() {
		var i Item
		if err := rows.Scan(&i.Address, &i.Type, &i.Action, &i.Access); err != nil {
			return nil, err
		}
		items = append(items, i)
	}
	return items, rows.Err()
}

// Delete removes a check. The database removes its findings and items (ON DELETE CASCADE).
func (s *Store) Delete(id int64) error {
	result, err := s.db.Exec(`DELETE FROM checks WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil || n == 0 {
		return errors.Join(err, errNotFound)
	}
	return nil
}

// SaveScore keeps only the best result of each level.
func (s *Store) SaveScore(score Score) error {
	_, err := s.db.Exec(`
		INSERT INTO scores (level, stars, points) VALUES (?, ?, ?)
		ON CONFLICT (level) DO UPDATE
		SET stars = excluded.stars, points = excluded.points
		WHERE excluded.points > scores.points`, score.Level, score.Stars, score.Points)
	return err
}

// BestScores returns the best result of each level that was played.
func (s *Store) BestScores() (map[string]Score, error) {
	rows, err := s.db.Query(`SELECT level, stars, points FROM scores`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	best := map[string]Score{}
	for rows.Next() {
		var score Score
		if err := rows.Scan(&score.Level, &score.Stars, &score.Points); err != nil {
			return nil, err
		}
		best[score.Level] = score
	}
	return best, rows.Err()
}
