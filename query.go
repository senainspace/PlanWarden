package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"modernc.org/sqlite"
	sqlite3 "modernc.org/sqlite/lib"
)

const (
	maxQueryTime = 3 * time.Second
	maxQueryRows = 200
)

// QueryResult is the table that the rule editor shows.
type QueryResult struct {
	Columns []string   `json:"columns"`
	Rows    [][]string `json:"rows"`
	More    bool       `json:"more"` // true if there were more than maxQueryRows rows
}

// runQuery runs a query that a user wrote. It gets its own in-memory copy of the plan,
// which is thrown away afterwards.
func runQuery(ctx context.Context, plan []byte, query string) (QueryResult, error) {
	result := QueryResult{Columns: []string{}, Rows: [][]string{}}
	if strings.TrimSpace(query) == "" {
		return result, errors.New("write a query first")
	}
	resources, err := readPlan(plan)
	if err != nil {
		return result, err
	}
	db, err := openDB(resources)
	if err != nil {
		return result, err
	}
	defer db.Close()
	if err := limitDatabase(ctx, db); err != nil {
		return result, err
	}

	// A query that never ends is stopped.
	ctx, cancel := context.WithTimeout(ctx, maxQueryTime)
	defer cancel()
	err = readRows(ctx, db, query, &result)
	if ctx.Err() == context.DeadlineExceeded {
		return result, fmt.Errorf("the query took longer than %v and was stopped", maxQueryTime)
	}
	return result, err
}

// limitDatabase stops a query from opening other files with ATTACH and from building huge values.
func limitDatabase(ctx context.Context, db *sql.DB) error {
	conn, err := db.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close() // gives the connection back, the limits stay on it
	if _, err := sqlite.Limit(conn, sqlite3.SQLITE_LIMIT_ATTACHED, 0); err != nil {
		return err
	}
	_, err = sqlite.Limit(conn, sqlite3.SQLITE_LIMIT_LENGTH, maxPlanSize)
	return err
}

func readRows(ctx context.Context, db *sql.DB, query string, result *QueryResult) error {
	rows, err := db.QueryContext(ctx, query)
	if err != nil {
		return err
	}
	defer rows.Close()
	if result.Columns, err = rows.Columns(); err != nil {
		return err
	}
	if len(result.Columns) == 0 {
		return errors.New("the query returns nothing, start it with SELECT")
	}

	for rows.Next() {
		if len(result.Rows) == maxQueryRows {
			result.More = true
			return nil
		}
		values := make([]sql.NullString, len(result.Columns))
		targets := make([]any, len(values))
		for i := range values {
			targets[i] = &values[i]
		}
		if err := rows.Scan(targets...); err != nil {
			return err
		}
		row := make([]string, len(values))
		for i, v := range values {
			row[i] = "NULL"
			if v.Valid {
				row[i] = v.String
			}
		}
		result.Rows = append(result.Rows, row)
	}
	return rows.Err()
}
