// SPDX-License-Identifier: MIT

package main

// Provenance: agt standing command: dispatcher + Edit/Why/List + render/init
//             helpers. Code extracted from standing.go during the Day-106 god-file
//             split. Public API unchanged.

import (
	"context"
	"fmt"
	"io"
	"strconv"
	"strings"
	"time"

	dialpkg "github.com/agezt/agezt/cmd/agt/dial"
	"github.com/agezt/agezt/cmd/agt/jsonout"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

// cmdStanding dispatches `agt standing <subcommand>` — the management surface for
// durable event/cron wake rules. Standing orders are triggers, not agent
// identities; every mutation is journaled (standing.*) so it's auditable like any
// other event.
func cmdStanding(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		args = []string{"list"} // the question behind the bare word
	}
	if sub, ok := cliStanding.lookup(args[0]); ok {
		return sub.run(nil, args, stdout, stderr)
	}
	fmt.Fprintf(stderr, "%s standing: there is no %q\n", brand.CLI, args[0])
	standingUsage(stderr)
	return 2
}

func standingUsage(w io.Writer) int {
	fmt.Fprint(w, strings.ReplaceAll(`A standing order starts work when something happens, or by a time rule.

agt standing                      what there is
agt standing add --name "Failures" --event task.failed --plan "Tell me what went wrong"
agt standing add --name "Morning" --cron "0 9 * * mon-fri" --plan "Sum up my inbox"
agt standing edit <which> ...     change name, plan, agent, limits
agt standing run <which>          do it now
agt standing pause|resume <which>
agt standing why <which>          when it was started, and by what
agt standing remove <which>

<which> is the id, its start, or a word of the name.

Events: task.failed, task.completed, budget.exceeded, provider.fallback, board.dm.<agent>,
or any name from `+"`agt journal tail`"+`; task.* means all of one sort.

Options of add and edit:
  --agent <name>                  which agent does it (edit: --clear-agent for none)
  --mode inform_only|ask|act_or_ask   only report, ask first, or act
  --max-trust L0..L4              the most it may do without asking
  --cooldown 15m                  the least time between two starts by an event
  --budget <USD>                  the most one start may cost (add)
  --channel <name>                where the answer is sent (add)
  --scope <a,b>                   what it watches (add)
  --assure <n>                    check the result, and try up to n times (edit)
`, "agt ", brand.CLI+" "))
	return 0
}

func cmdStandingEdit(args []string, stdout, stderr io.Writer) int {
	if wantsHelp(args) {
		return standingUsage(stdout)
	}
	if len(args) == 0 || strings.TrimSpace(args[0]) == "" {
		fmt.Fprintf(stderr, "usage: %s standing edit <id> [--name N] [--plan TEXT] [--agent SLUG|--clear-agent] [--mode MODE] [--max-trust L0..L4] [--assure N] [--cooldown 15m]\n", brand.CLI)
		return 2
	}
	payload := map[string]any{"id": args[0]}
	changed := false
	for i := 1; i < len(args); i++ {
		switch args[i] {
		case "--name":
			i++
			if i >= len(args) {
				fmt.Fprintf(stderr, "%s standing edit: --name needs a value\n", brand.CLI)
				return 2
			}
			payload["name"] = args[i]
			changed = true
		case "--plan":
			i++
			if i >= len(args) {
				fmt.Fprintf(stderr, "%s standing edit: --plan needs a value\n", brand.CLI)
				return 2
			}
			payload["plan"] = args[i]
			changed = true
		case "--agent":
			i++
			if i >= len(args) {
				fmt.Fprintf(stderr, "%s standing edit: --agent needs a value\n", brand.CLI)
				return 2
			}
			payload["agent"] = agentNamed(args[i])
			changed = true
		case "--clear-agent":
			payload["agent"] = ""
			changed = true
		case "--mode":
			i++
			if i >= len(args) {
				fmt.Fprintf(stderr, "%s standing edit: --mode needs a value\n", brand.CLI)
				return 2
			}
			payload["mode"] = args[i]
			changed = true
		case "--max-trust":
			i++
			if i >= len(args) {
				fmt.Fprintf(stderr, "%s standing edit: --max-trust needs a value\n", brand.CLI)
				return 2
			}
			payload["max_trust"] = args[i]
			changed = true
		case "--assure":
			i++
			if i >= len(args) {
				fmt.Fprintf(stderr, "%s standing edit: --assure needs a value\n", brand.CLI)
				return 2
			}
			n, err := strconv.Atoi(args[i])
			if err != nil || n < 0 {
				fmt.Fprintf(stderr, "%s standing edit: --assure must be a non-negative integer\n", brand.CLI)
				return 2
			}
			payload["assure"] = n
			changed = true
		case "--cooldown":
			i++
			if i >= len(args) {
				fmt.Fprintf(stderr, "%s standing edit: --cooldown needs a value\n", brand.CLI)
				return 2
			}
			d, err := time.ParseDuration(args[i])
			if err != nil || d < 0 {
				fmt.Fprintf(stderr, "%s standing edit: --cooldown must be a non-negative duration like 15m or 1h\n", brand.CLI)
				return 2
			}
			payload["cooldown_sec"] = int64(d / time.Second)
			changed = true
		default:
			fmt.Fprintf(stderr, "%s standing edit: unexpected arg %q\n", brand.CLI, args[i])
			return 2
		}
	}
	if !changed {
		fmt.Fprintf(stderr, "%s standing edit: at least one field flag is required\n", brand.CLI)
		return 2
	}
	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	id, found := standingID(ctx, c, args[0], stderr)
	if !found {
		return 3
	}
	payload["id"] = id
	res, err := c.Call(ctx, opapi.StandingEdit, payload)
	if err != nil {
		fmt.Fprintf(stderr, "%s standing edit: %v\n", brand.CLI, err)
		return 1
	}
	if updated, _ := res["updated"].(bool); !updated {
		fmt.Fprintf(stderr, "%s standing edit: no order with id %s\n", brand.CLI, args[0])
		return 1
	}
	o, _ := res["order"].(map[string]any)
	name, _ := o["name"].(string)
	if name == "" {
		name = args[0]
	}
	fmt.Fprintf(stdout, "standing order %q updated\n", name)
	return 0
}

func cmdStandingWhy(args []string, stdout, stderr io.Writer) int {
	asJSON := false
	var id string
	for _, a := range args {
		if a == "--json" {
			asJSON = true
		} else if id == "" {
			id = a
		}
	}
	if id == "" {
		fmt.Fprintf(stderr, "%s standing why: an order id is required\n", brand.CLI)
		return 2
	}
	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	id, found := standingID(ctx, c, id, stderr)
	if !found {
		return 3
	}
	res, err := c.Call(ctx, opapi.StandingWhy, map[string]any{"id": id})
	if err != nil {
		fmt.Fprintf(stderr, "%s standing why: %v\n", brand.CLI, err)
		return 1
	}
	if asJSON {
		return jsonout.Write(stdout, res)
	}
	events, _ := res["events"].([]any)
	if len(events) == 0 {
		fmt.Fprintln(stdout, "Nothing has happened to it yet.")
		return 0
	}
	for _, raw := range events {
		e, _ := raw.(map[string]any)
		kind, _ := e["kind"].(string)
		p, _ := e["payload"].(map[string]any)
		line := "  "
		if at := intOfStatus(e["ts_unix_ms"]); at > 0 {
			line += whenInWords(time.UnixMilli(at), time.Now()) + "  "
		}
		line += standingEventWords(kind, p)
		if corr := str(e["correlation_id"]); corr != "" {
			line += "  " + corr
		}
		fmt.Fprintln(stdout, line)
	}
	return 0
}

func cmdStandingList(args []string, stdout, stderr io.Writer) int {
	asJSON := false
	for _, a := range args {
		if a == "--json" {
			asJSON = true
		}
	}
	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.StandingList, nil)
	if err != nil {
		fmt.Fprintf(stderr, "%s standing list: %v\n", brand.CLI, err)
		return 1
	}
	if asJSON {
		return jsonout.Write(stdout, res)
	}
	orders, _ := res["orders"].([]any)
	if len(orders) == 0 {
		fmt.Fprintf(stdout, "There are no standing orders. `%s standing add --help` shows how to make one.\n", brand.CLI)
		return 0
	}
	own := false // the owner's orders first, then those of AGEZT's guardians
	for _, guardians := range []bool{false, true} {
		for _, raw := range orders {
			o, _ := raw.(map[string]any)
			if strings.HasPrefix(str(o["agent"]), "guardian-") != guardians {
				continue
			}
			if guardians && !own {
				own = true
				fmt.Fprintln(stdout, "Of AGEZT itself:")
			}
			fmt.Fprintln(stdout, renderStandingOrder(o))
		}
	}
	return 0
}

// standingEventWords says what happened to an order.
func standingEventWords(kind string, p map[string]any) string {
	switch kind {
	case "standing.created":
		return "made"
	case "standing.fired":
		if by := str(p["trigger_subject"]); by == "manual" {
			return "started by hand"
		} else if rule, ok := strings.CutPrefix(by, "cron:"); ok {
			return "started by the clock (" + rule + ")"
		} else if by != "" {
			return "started by " + by
		}
		return "started"
	case "standing.error":
		if why := str(p["reason"]) + str(p["panic"]); why != "" {
			return "could not start: " + why
		}
		return "could not start"
	}
	if action := str(p["action"]); action != "" {
		return action
	}
	return strings.TrimPrefix(kind, "standing.")
}

// renderStandingOrder is one order in two lines: its name and state, then what starts it.
func renderStandingOrder(o map[string]any) string {
	line := "  " + str(o["name"])
	if on, _ := o["enabled"].(bool); !on {
		line += " (paused)"
	}
	var parts []string
	trigs, _ := o["triggers"].([]any)
	for _, raw := range trigs {
		t, _ := raw.(map[string]any)
		if str(t["type"]) == "cron" {
			parts = append(parts, "at "+str(t["schedule"]))
		} else {
			parts = append(parts, "on "+str(t["subject"]))
		}
	}
	if agent := str(o["agent"]); agent != "" {
		parts = append(parts, "agent "+agent)
	}
	switch initiativeMode(o) {
	case "inform_only":
		parts = append(parts, "only reports")
	case "ask":
		parts = append(parts, "asks first")
	}
	for _, warning := range []string{str(o["target_error"]), str(o["frequency_warning"])} {
		if warning != "" {
			parts = append(parts, "⚠ "+warning)
		}
	}
	return line + "\n    " + strings.Join(parts, " · ") + "\n    " + str(o["id"])
}

func initiativeMode(o map[string]any) string {
	ini, _ := o["initiative"].(map[string]any)
	if ini == nil {
		return ""
	}
	m, _ := ini["mode"].(string)
	return m
}
