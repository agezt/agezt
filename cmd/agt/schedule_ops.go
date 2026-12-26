package main

// Provenance: SPDX-License-Identifier: MIT cmd/agt schedule sub-command top-level
//             handlers (cmdScheduleEnable, cmdScheduleList). Extracted from
//             schedule_ops.go during Day 211 god-file refactor (#37, #58). Public
//             API unchanged.

import (
	"context"
	"fmt"
	"io"
	"regexp"
	"strings"
	"time"

	dialpkg "github.com/agezt/agezt/cmd/agt/dial"
	"github.com/agezt/agezt/cmd/agt/jsonout"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

func cmdScheduleEnable(args []string, stdout, stderr io.Writer, enabled bool) int {
	verb := "resume"
	if !enabled {
		verb = "pause"
	}
	asJSON := false
	var id string
	for _, a := range args {
		switch a {
		case "--json":
			asJSON = true
		case "-h", "--help":
			fmt.Fprintf(stdout, "usage: %s schedule %s <id> [--json]\n", brand.CLI, verb)
			return 0
		default:
			if id == "" {
				id = a
			}
		}
	}
	if id == "" {
		fmt.Fprintf(stderr, "%s schedule %s: an id is required\n", brand.CLI, verb)
		return 2
	}
	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	id, found := scheduleID(ctx, c, id, stderr)
	if !found {
		return 3
	}
	res, err := c.Call(ctx, opapi.ScheduleEnable, map[string]any{"id": id, "enabled": enabled})
	if err != nil {
		fmt.Fprintf(stderr, "%s schedule %s: %v\n", brand.CLI, verb, err)
		return 1
	}
	if asJSON {
		return jsonout.Write(stdout, res)
	}
	if updated, _ := res["updated"].(bool); !updated {
		fmt.Fprintf(stderr, "%s schedule %s: not found (%s)\n", brand.CLI, verb, id)
		return 3
	}
	fmt.Fprintf(stdout, "%s %sd\n", id, verb)
	return 0
}
func cmdScheduleList(args []string, stdout, stderr io.Writer) int {
	asJSON := false
	for _, a := range args {
		switch a {
		case "--json":
			asJSON = true
		case "-h", "--help":
			fmt.Fprintf(stdout, "usage: %s schedule list [--json]\n", brand.CLI)
			return 0
		default:
			fmt.Fprintf(stderr, "%s schedule list: unexpected arg %q\n", brand.CLI, a)
			return 2
		}
	}
	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.ScheduleList, nil)
	if err != nil {
		fmt.Fprintf(stderr, "%s schedule list: %v\n", brand.CLI, err)
		return 1
	}
	if asJSON {
		return jsonout.Write(stdout, res)
	}
	list, _ := res["schedules"].([]any)
	if len(list) == 0 {
		fmt.Fprintf(stdout, "Nothing is scheduled. For example: %s schedule add \"tell me the news\" --at 09:00\n", brand.CLI)
		return 0
	}
	printSchedules(list, time.Now(), stdout)
	return 0
}

// printSchedules lists the owner's schedules first; those AGEZT brought come after.
func printSchedules(list []any, now time.Time, stdout io.Writer) {
	var mine, own []map[string]any
	for _, item := range list {
		m, _ := item.(map[string]any)
		if str(m["source"]) == "system" {
			own = append(own, m)
		} else {
			mine = append(mine, m)
		}
	}
	for _, group := range []struct {
		title string
		rows  []map[string]any
	}{{"", mine}, {"Of AGEZT itself:", own}} {
		if len(group.rows) == 0 {
			continue
		}
		if group.title != "" {
			fmt.Fprintf(stdout, "%s\n", group.title)
		}
		for _, m := range group.rows {
			fmt.Fprintf(stdout, "  %s\n", oneLine(scheduleLabel(m), 90))
			line := []string{tidyCadence(str(m["cadence"]))}
			if on, _ := m["enabled"].(bool); !on {
				line = append(line, "paused")
			} else if next := intOfStatus(m["next_run_unix"]); next > 0 {
				line = append(line, "next "+whenInWords(time.Unix(next, 0), now))
			}
			for _, part := range []string{"agent", "workflow", "system_task", "tool"} {
				if v := str(m[part]); v != "" && str(m["intent"]) != "" {
					line = append(line, strings.ReplaceAll(part, "_", " ")+" "+v)
				}
			}
			if last := str(m["last_status"]); last != "" {
				if reason := str(m["last_reason"]); last == "failed" && reason != "" && str(m["last_error"]) == "" {
					last += " (" + reason + ")"
				}
				if at := intOfStatus(m["last_fired_unix_ms"]); at > 0 {
					last += " " + whenInWords(time.UnixMilli(at), now)
				}
				if last == "running" || strings.HasPrefix(last, "running ") {
					last = "at work since" + strings.TrimPrefix(last, "running")
				} else {
					last = "last " + last
				}
				line = append(line, last)
			}
			if err := str(m["last_error"]); err != "" {
				line = append(line, "\n    "+oneLine(err, 160))
			}
			if status := scheduleTargetStatusText(m); status != "" && status != "ready" {
				line = append(line, "⚠ "+status)
			}
			fmt.Fprintf(stdout, "    %s\n    %s\n", strings.ReplaceAll(strings.Join(line, " · "), " · \n", "\n"), str(m["id"]))
		}
	}
	fmt.Fprintf(stdout, "\n%s schedule pause|resume|run|history|remove <id or a word of the task>\n", brand.CLI)
}

// whenInWords is a time near now as a person says it.
func whenInWords(t, now time.Time) string {
	day := func(t time.Time) time.Time { y, m, d := t.Date(); return time.Date(y, m, d, 0, 0, 0, 0, time.UTC) }
	switch days := int(day(t).Sub(day(now)).Hours() / 24); days {
	case 0:
		return "today " + t.Format("15:04")
	case 1:
		return "tomorrow " + t.Format("15:04")
	case -1:
		return "yesterday " + t.Format("15:04")
	}
	return t.Format("2006-01-02 15:04")
}

// tidyCadence takes the empty ends off a duration: "every 24h0m0s" is "every 24h".
func tidyCadence(s string) string {
	return emptyMinutes.ReplaceAllString(emptySeconds.ReplaceAllString(s, "$1"), "$1")
}

var (
	emptySeconds = regexp.MustCompile(`(\d+m)0s\b`)
	emptyMinutes = regexp.MustCompile(`(\d+h)0m\b`)
)
