// SPDX-License-Identifier: MIT

package main

// Provenance: agt standing command: Add/SetEnabled/Remove mutators. Code extracted
//             from standing.go during the Day-106 god-file split. Public API
//             unchanged.

import (
	"context"
	"fmt"
	"io"
	"strings"
	"time"

	dialpkg "github.com/agezt/agezt/cmd/agt/dial"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

func cmdStandingAdd(args []string, stdout, stderr io.Writer) int {
	if wantsHelp(args) {
		return standingUsage(stdout)
	}
	var name, cron, event, plan, mode, maxTrust, channel, budget, scope, agentSlug, cooldownRaw string
	flags := map[string]*string{
		"--name": &name, "--scope": &scope, "--budget": &budget, "--cron": &cron, "--event": &event,
		"--plan": &plan, "--agent": &agentSlug, "--cooldown": &cooldownRaw, "--mode": &mode,
		"--max-trust": &maxTrust, "--channel": &channel,
	}
	for i := 0; i < len(args); i++ {
		to, known := flags[args[i]]
		if !known {
			fmt.Fprintf(stderr, "%s standing add: unexpected %q; `%s standing add --help` shows what there is\n", brand.CLI, args[i], brand.CLI)
			return 2
		}
		if i+1 >= len(args) {
			fmt.Fprintf(stderr, "%s standing add: %s needs a value\n", brand.CLI, args[i])
			return 2
		}
		i++
		*to = args[i]
	}
	if name == "" || (cron == "" && event == "") {
		fmt.Fprintf(stderr, "%s standing add: --name and one of --cron or --event are required, such as\n  %s standing add --name \"Failures\" --event task.failed --plan \"Tell me what went wrong\"\n", brand.CLI, brand.CLI)
		return 2
	}
	triggers := []any{}
	if cron != "" {
		triggers = append(triggers, map[string]any{"type": "cron", "schedule": cron})
	}
	if event != "" {
		triggers = append(triggers, map[string]any{"type": "event", "subject": event})
	}
	var budgetMc int64
	if budget != "" {
		mc, berr := usdToMicrocents(budget)
		if berr != nil {
			fmt.Fprintf(stderr, "%s standing add: --budget: %v\n", brand.CLI, berr)
			return 2
		}
		budgetMc = mc
	}

	order := map[string]any{"name": name, "triggers": triggers}
	if plan != "" {
		order["plan"] = plan
	}
	if scope != "" {
		var ents []any
		for _, e := range strings.Split(scope, ",") {
			if e = strings.TrimSpace(e); e != "" {
				ents = append(ents, e)
			}
		}
		if len(ents) > 0 {
			order["scope_entities"] = ents
		}
	}
	if mode != "" || maxTrust != "" || budgetMc > 0 {
		ini := map[string]any{}
		if mode != "" {
			ini["mode"] = mode
		}
		if maxTrust != "" {
			ini["max_trust"] = maxTrust
		}
		if budgetMc > 0 {
			ini["budget_per_run_mc"] = budgetMc
		}
		order["initiative"] = ini
	}
	if channel != "" {
		order["briefing_channel"] = channel
	}
	if agentSlug = strings.TrimSpace(agentSlug); agentSlug != "" {
		order["agent"] = agentNamed(agentSlug) // M790: firings run AS this roster agent
	}
	if strings.TrimSpace(cooldownRaw) != "" {
		d, err := time.ParseDuration(cooldownRaw)
		if err != nil || d < 0 {
			fmt.Fprintf(stderr, "%s standing add: --cooldown must be a non-negative duration like 15m or 1h\n", brand.CLI)
			return 2
		}
		if d > 0 {
			order["cooldown_sec"] = int64(d / time.Second)
		}
	}

	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.StandingAdd, map[string]any{"order": order})
	if err != nil {
		fmt.Fprintf(stderr, "%s standing add: %v\n", brand.CLI, err)
		return 1
	}
	o, _ := res["order"].(map[string]any)
	fmt.Fprintf(stdout, "Added:\n%s\n", renderStandingOrder(o))
	if initiativeMode(o) == "ask" {
		if now, err := c.Call(ctx, opapi.EdictShow, map[string]any{}); err == nil {
			askingNote(now, stdout)
		}
	}
	return 0
}

func cmdStandingSetEnabled(args []string, stdout, stderr io.Writer, enabled bool) int {
	verb := "pause"
	if enabled {
		verb = "resume"
	}
	if len(args) == 0 || args[0] == "" {
		fmt.Fprintf(stderr, "%s standing %s: an order id is required\n", brand.CLI, verb)
		return 2
	}
	id := args[0]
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
	res, err := c.Call(ctx, opapi.StandingSetEnabled, map[string]any{"id": id, "enabled": enabled})
	if err != nil {
		fmt.Fprintf(stderr, "%s standing %s: %v\n", brand.CLI, verb, err)
		return 1
	}
	o, _ := res["order"].(map[string]any)
	name, _ := o["name"].(string)
	fmt.Fprintf(stdout, "standing order %q %sd\n", name, verb)
	return 0
}

func cmdStandingRemove(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 || args[0] == "" {
		fmt.Fprintf(stderr, "%s standing remove: an order id is required\n", brand.CLI)
		return 2
	}
	id := args[0]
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
	res, err := c.Call(ctx, opapi.StandingRemove, map[string]any{"id": id})
	if err != nil {
		fmt.Fprintf(stderr, "%s standing remove: %v\n", brand.CLI, err)
		return 1
	}
	if removed, _ := res["removed"].(bool); !removed {
		fmt.Fprintf(stderr, "%s standing remove: no order with id %s\n", brand.CLI, id)
		return 1
	}
	fmt.Fprintf(stdout, "standing order %s removed\n", id)
	return 0
}

// cmdStandingRun starts an order now, whatever its triggers and also while it is paused.
func cmdStandingRun(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 || args[0] == "" {
		fmt.Fprintf(stderr, "%s standing run: which one? Its id or a word of its name\n", brand.CLI)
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
	res, err := c.Call(ctx, opapi.StandingFire, map[string]any{"id": id})
	if err != nil {
		fmt.Fprintf(stderr, "%s standing run: %v\n", brand.CLI, err)
		return 1
	}
	if fired, _ := res["fired"].(bool); !fired {
		fmt.Fprintf(stderr, "%s standing run: it is not there any more\n", brand.CLI)
		return 3
	}
	fmt.Fprintf(stdout, "Started. `%s runs` shows what comes of it.\n", brand.CLI)
	return 0
}
