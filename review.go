package main

import (
	"flag"
	"fmt"
	"html"
	"os"
	"strings"
)

// A Terraform plan holds the settings of every resource before and after the change.
// PlanWarden runs the rules on both, so it can tell which problems the change adds.
const (
	statusNew   = "new"   // the change adds this problem
	statusOld   = "old"   // the problem was there before
	statusFixed = "fixed" // the change removes this problem
)

var statusText = map[string]string{statusNew: "new", statusOld: "already there"}

// checkBefore runs the rules on the resources as they are now, before the plan is applied.
func checkBefore(resources []Resource, policies []Policy) ([]Finding, error) {
	var old []Resource
	for _, r := range resources {
		old = append(old, Resource{Address: r.Address, Type: r.Type, Config: r.Before})
	}
	db, err := openDB(old)
	if err != nil {
		return nil, err
	}
	defer db.Close()
	return checkAll(db, policies)
}

// compare gives every finding its status, and adds the findings that are gone after the change.
func compare(before, after []Finding) []Finding {
	// The reason is part of the key, because one resource can open several ports.
	type key struct{ policy, address, reason string }
	keyOf := func(f Finding) key { return key{f.PolicyID, f.Address, f.Reason} }

	was, is := map[key]bool{}, map[key]bool{}
	for _, f := range before {
		was[keyOf(f)] = true
	}
	var all []Finding
	for _, f := range after {
		is[keyOf(f)] = true
		f.Status = statusNew
		if was[keyOf(f)] {
			f.Status = statusOld
		}
		all = append(all, f)
	}
	for _, f := range before {
		if !is[keyOf(f)] {
			f.Status = statusFixed
			all = append(all, f)
		}
	}
	return all
}

// reviewCommand checks a plan for a pull request. Only new problems can stop the merge,
// so a team can start with it before every old problem is solved.
func reviewCommand(args []string) (bool, error) {
	flags := flag.NewFlagSet("planwarden review", flag.ExitOnError)
	policyDir := flags.String("policies", "", "folder with your own .sql rules (default: the built-in rules)")
	failOn := flags.String("fail-on", "HIGH", "lowest severity of a new problem that gives exit code 1: LOW, MEDIUM or HIGH")
	flags.Parse(args)
	if flags.NArg() != 1 {
		return false, fmt.Errorf("usage: planwarden review [options] plan.json")
	}
	limit, ok := severityRank[*failOn]
	if !ok {
		return false, fmt.Errorf("unknown severity %q", *failOn)
	}
	report, err := checkFile(flags.Arg(0), *policyDir)
	if err != nil {
		return false, err
	}

	stop := report.worstNew() >= limit
	text := reviewText(report, stop)
	fmt.Println(text)
	// The result still counts when GitHub does not accept the comment. For example, a pull
	// request from a fork gets a token that can only read.
	if err := publish(text); err != nil {
		fmt.Fprintln(os.Stderr, "warning: could not write the result to GitHub:", err)
	}
	return stop, nil
}

const maxShown = 25 // problems per part of the comment, because GitHub limits its length

// reviewText writes the comment as Markdown.
func reviewText(r Report, stop bool) string {
	added, old := r.withStatus(statusNew), r.withStatus(statusOld)
	title := "nothing unsafe is added"
	switch {
	case stop:
		title = "do not merge this yet"
	case len(added) > 0:
		title = "look at this before you merge"
	}

	var b strings.Builder
	fmt.Fprintf(&b, "%s\n## PlanWarden: %s\n\n", commentMark, title)
	fmt.Fprintf(&b, "**%d new**, %d fixed, %d already there. %d resources checked with %d rules.\n",
		len(added), len(r.Fixed), len(old), r.Resources, r.Policies)
	if len(added) > 0 {
		b.WriteString("\n### New in this change\n\n")
		writeList(&b, added, true)
	}
	if len(r.Fixed) > 0 {
		b.WriteString("\n### Fixed by this change\n\n")
		writeList(&b, r.Fixed, false)
	}
	if len(old) > 0 {
		fmt.Fprintf(&b, "\n<details><summary>Already there (%d)</summary>\n\n", len(old))
		writeList(&b, old, true)
		b.WriteString("\n</details>\n")
	}
	return b.String()
}

func writeList(b *strings.Builder, findings []Finding, withFix bool) {
	for i, f := range findings {
		if i == maxShown {
			fmt.Fprintf(b, "- and %d more\n", len(findings)-maxShown)
			return
		}
		fmt.Fprintf(b, "- **%s: %s**<br>%s: %s", f.Severity, plain(f.Policy), code(f.Address), plain(f.Reason))
		if withFix {
			fmt.Fprintf(b, "<br>Fix: %s", plain(f.Fix))
		}
		b.WriteString("\n")
	}
}

// Names in a plan are written by the author of the pull request. Without these two functions,
// a name could add links, pictures or @mentions to the comment.
func code(text string) string {
	return "<code>" + plain(text) + "</code>"
}

func plain(text string) string {
	text = html.EscapeString(strings.Join(strings.Fields(text), " "))
	return markdownSigns.Replace(text)
}

var markdownSigns = strings.NewReplacer(
	"\\", "&#92;", "`", "&#96;", "*", "&#42;", "_", "&#95;", "[", "&#91;", "]", "&#93;",
	"@", "&#64;", "~", "&#126;", "|", "&#124;", ":", "&#58;", "!", "&#33;")
