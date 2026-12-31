package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

// commentMark is invisible on GitHub. PlanWarden uses it to find its own comment again,
// so that a pull request gets one comment that is updated, and not a new one for every push.
const commentMark = "<!-- planwarden -->"

const commentsPerPage = 100

// publish writes the review to the places that GitHub Actions offers. Outside of GitHub Actions
// the variables are empty, and it does nothing.
func publish(text string) error {
	var problems []error
	if path := os.Getenv("GITHUB_STEP_SUMMARY"); path != "" {
		problems = append(problems, appendFile(path, text))
	}
	number, err := pullRequestNumber(os.Getenv("GITHUB_EVENT_PATH"))
	problems = append(problems, err)
	if token := os.Getenv("GITHUB_TOKEN"); number > 0 && token != "" {
		gh := github{
			api:    os.Getenv("GITHUB_API_URL") + "/repos/" + os.Getenv("GITHUB_REPOSITORY"),
			token:  token,
			client: &http.Client{Timeout: 20 * time.Second},
		}
		problems = append(problems, gh.comment(number, text))
	}
	return errors.Join(problems...)
}

func appendFile(path, text string) error {
	file, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	_, err = file.WriteString(text + "\n")
	return errors.Join(err, file.Close())
}

// pullRequestNumber reads the file in which GitHub describes what started the workflow.
// The number is 0 if it was not a pull request.
func pullRequestNumber(path string) (int, error) {
	if path == "" {
		return 0, nil
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return 0, err
	}
	var event struct {
		PullRequest struct {
			Number int `json:"number"`
		} `json:"pull_request"`
	}
	err = json.Unmarshal(data, &event)
	return event.PullRequest.Number, err
}

// github talks to the REST API of one repository.
type github struct {
	api    string
	token  string
	client *http.Client
}

// comment updates PlanWarden's comment on a pull request, or writes the first one.
func (g github) comment(number int, text string) error {
	id, err := g.findComment(number)
	if err != nil {
		return err
	}
	body := map[string]string{"body": text}
	if id > 0 {
		return g.send("PATCH", fmt.Sprintf("/issues/comments/%d", id), body, nil)
	}
	return g.send("POST", fmt.Sprintf("/issues/%d/comments", number), body, nil)
}

// findComment returns 0 if there is no comment yet.
func (g github) findComment(number int) (int64, error) {
	for page := 1; ; page++ {
		var comments []struct {
			ID   int64  `json:"id"`
			Body string `json:"body"`
			User struct {
				Type string `json:"type"`
			} `json:"user"`
		}
		path := fmt.Sprintf("/issues/%d/comments?per_page=%d&page=%d", number, commentsPerPage, page)
		if err := g.send("GET", path, nil, &comments); err != nil {
			return 0, err
		}
		for _, c := range comments {
			// A person can copy the mark, but their comment must stay as it is.
			if c.User.Type == "Bot" && strings.HasPrefix(c.Body, commentMark) {
				return c.ID, nil
			}
		}
		if len(comments) < commentsPerPage {
			return 0, nil
		}
	}
}

func (g github) send(method, path string, body, result any) error {
	var data []byte
	if body != nil {
		var err error
		if data, err = json.Marshal(body); err != nil {
			return err
		}
	}
	request, err := http.NewRequest(method, g.api+path, bytes.NewReader(data))
	if err != nil {
		return err
	}
	request.Header.Set("Authorization", "Bearer "+g.token)
	request.Header.Set("Accept", "application/vnd.github+json")
	response, err := g.client.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()

	if response.StatusCode >= 300 {
		message, _ := io.ReadAll(io.LimitReader(response.Body, 300))
		return fmt.Errorf("%s %s: %s: %s", method, path, response.Status, message)
	}
	if result == nil {
		return nil
	}
	return json.NewDecoder(response.Body).Decode(result)
}
