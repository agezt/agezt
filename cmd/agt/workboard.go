package main

// Provenance: SPDX-License-Identifier: MIT cmd/agt workboard command: the entry
//             dispatcher + the read-only sub-commands (List + Lanes + Show). The
//             mutation sub-commands live in workboard_mutate.go; the parse / render
//             / dispatch helpers live in workboard_render.go. Extracted from
//             workboard.go during the Day-209 god-file split. Public API unchanged.

import (
	"fmt"
	"io"
	"strconv"

	"github.com/agezt/agezt/cmd/agt/jsonout"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

func cmdWorkboard(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return workboardUsage(stderr)
	}
	if sub, ok := cliWorkboard.lookup(args[0]); ok {
		return sub.run(nil, args, stdout, stderr)
	}
	fmt.Fprintf(stderr, "%s workboard: unknown subcommand %q\n", brand.CLI, args[0])
	return workboardUsage(stderr)
}

func workboardUsage(w io.Writer) int {
	fmt.Fprintf(w, "usage: %s workboard %s\n", brand.CLI, cliWorkboard.synopsis())
	fmt.Fprint(w, `<task> is the start of its id or words of its title. Most commands take --json.

  list [--status S] [--assignee A] [--archived] [--limit N]    the tasks
  lanes                             the tasks of each agent
  create "TITLE" [--desc TEXT] [--assignee AGENT] [--criterion "WHAT MUST BE TRUE"]
         [--priority N] [--max-attempts N] [--escalate-to AGENT] [--seat S] [--tag T]
         [--status S] [--tenant T] [--idempotency-key K]
  show <task>                       everything about one task
  dispatch <task> [--agent A] [--intent TEXT] [--reason R]     give it to an agent, who starts now
  watch <task> [--follow] [--limit N] [--run R]                what happens to it
  prove <task>                      check it against its criteria: done, or back to review
  complete|archive <task>           it is done; put it away
  comment <task> --body TEXT [--author A]
  block <task> --reason R           it cannot go on
  unblock <task>                    it can go on
  depend <task> --on <task>         the first waits until the second is done
  policy <task> --max-attempts N [--escalate-to AGENT] | --clear     try again when it fails
  seat <task> <seat>                which model and tools do the work (see "agt seats")
  link <task> --type TYPE --target TARGET

For agents and scripts that do the work themselves:
  claim <task> --agent A [--run R]        take it
  heartbeat <task> --agent A [--run R]    still at work
  fail <task> --reason R                  this try failed
  reclaim <task> [--stale-after 10m]      take it back from an agent that went silent
  sweep [--stale-after 10m] [--limit N]   the same for all tasks
`)
	return 0
}

func cmdWorkboardList(args []string, stdout, stderr io.Writer) int {
	asJSON := false
	callArgs := map[string]any{}
	for i := 0; i < len(args); i++ {
		switch args[i] {
		case "--json":
			asJSON = true
		case "--archived":
			callArgs["include_archived"] = true
		case "--status", "--assignee", "--tenant", "--limit":
			val, ok := workboardFlagValue(args, &i, args[i], stderr, "list")
			if !ok {
				return 2
			}
			switch args[i-1] {
			case "--status":
				callArgs["status"] = val
			case "--assignee":
				callArgs["assignee"] = val
			case "--tenant":
				callArgs["tenant"] = val
			case "--limit":
				n, err := strconv.Atoi(val)
				if err != nil || n < 1 {
					fmt.Fprintf(stderr, "%s workboard list: --limit needs a positive integer\n", brand.CLI)
					return 2
				}
				callArgs["limit"] = n
			}
		default:
			fmt.Fprintf(stderr, "%s workboard list: unexpected arg %q\n", brand.CLI, args[i])
			return 2
		}
	}
	res, code := callWorkboard(opapi.WorkboardList, callArgs, stderr)
	if code != 0 {
		return code
	}
	if asJSON {
		return jsonout.Write(stdout, res)
	}
	tasks, _ := res["tasks"].([]any)
	if len(tasks) == 0 {
		fmt.Fprintln(stdout, "workboard empty")
		return 0
	}
	for _, raw := range tasks {
		renderWorkboardTaskLine(stdout, mapAny(raw))
	}
	fmt.Fprintf(stdout, "%v task(s)\n", res["count"])
	return 0
}

func cmdWorkboardLanes(args []string, stdout, stderr io.Writer) int {
	asJSON := false
	callArgs := map[string]any{}
	for i := 0; i < len(args); i++ {
		switch args[i] {
		case "--json":
			asJSON = true
		case "--archived":
			callArgs["include_archived"] = true
		case "--status", "--tenant", "--limit":
			val, ok := workboardFlagValue(args, &i, args[i], stderr, "lanes")
			if !ok {
				return 2
			}
			switch args[i-1] {
			case "--status":
				callArgs["status"] = val
			case "--tenant":
				callArgs["tenant"] = val
			case "--limit":
				n, err := strconv.Atoi(val)
				if err != nil || n < 1 {
					fmt.Fprintf(stderr, "%s workboard lanes: --limit needs a positive integer\n", brand.CLI)
					return 2
				}
				callArgs["limit"] = n
			}
		default:
			fmt.Fprintf(stderr, "%s workboard lanes: unexpected arg %q\n", brand.CLI, args[i])
			return 2
		}
	}
	res, code := callWorkboard(opapi.WorkboardLanes, callArgs, stderr)
	if code != 0 {
		return code
	}
	if asJSON {
		return jsonout.Write(stdout, res)
	}
	lanes, _ := res["lanes"].([]any)
	if len(lanes) == 0 {
		fmt.Fprintln(stdout, "workboard lanes empty")
		return 0
	}
	for _, raw := range lanes {
		lane := mapAny(raw)
		fmt.Fprintf(stdout, "%s (%d)\n", str(lane["label"]), intNumber(lane["count"]))
		tasks, _ := lane["tasks"].([]any)
		for _, taskRaw := range tasks {
			fmt.Fprint(stdout, "  ")
			renderWorkboardTaskLine(stdout, mapAny(taskRaw))
		}
	}
	fmt.Fprintf(stdout, "%v lane(s), %v task(s)\n", res["count"], res["task_count"])
	return 0
}

func cmdWorkboardShow(args []string, stdout, stderr io.Writer) int {
	id, asJSON, ok := parseWorkboardIDJSON(args, "show", stderr)
	if !ok {
		return 2
	}
	res, code := callWorkboard(opapi.WorkboardShow, map[string]any{"id": id}, stderr)
	if code != 0 {
		return code
	}
	task := mapAny(res["task"])
	if asJSON {
		return jsonout.Write(stdout, task)
	}
	renderWorkboardTask(stdout, task)
	return 0
}
