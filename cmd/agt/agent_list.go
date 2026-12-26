package main

// Provenance: SPDX-License-Identifier: MIT cmd/agt agent list sub-command handler
//             (cmdAgentList). Extracted from agent.go during Day 211 god-file
//             refactor (#60). Public API unchanged.

import (
	"context"
	"fmt"
	"io"
	"strings"
	"time"

	dialpkg "github.com/agezt/agezt/cmd/agt/dial"
	"github.com/agezt/agezt/cmd/agt/jsonout"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

func cmdAgentList(args []string, stdout, stderr io.Writer) int {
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
	res, err := c.Call(ctx, opapi.AgentList, nil)
	if err != nil {
		fmt.Fprintf(stderr, "%s agent list: %v\n", brand.CLI, err)
		return 1
	}
	if asJSON {
		return jsonout.Write(stdout, res)
	}
	profiles, _ := res["profiles"].([]any)
	if len(profiles) == 0 {
		fmt.Fprintf(stdout, "no agents yet — create one with `%s agent add <slug> --soul \"...\"`\n", brand.CLI)
		return 0
	}
	var own, shipped []map[string]any
	for _, raw := range profiles {
		if p, _ := raw.(map[string]any); p != nil {
			if system, _ := p["system"].(bool); system || str(p["kind"]) == "system" {
				shipped = append(shipped, p)
			} else {
				own = append(own, p)
			}
		}
	}
	if len(own) == 0 {
		fmt.Fprintf(stdout, "You have no agents of your own yet. Create one: %s agent add <name> --soul \"...\"\n", brand.CLI)
	}
	printAgents(stdout, own)
	if len(shipped) > 0 {
		fmt.Fprintln(stdout, "\nBuilt in, they watch over the rest:")
		printAgents(stdout, shipped)
	}
	return 0
}

func printAgents(w io.Writer, agents []map[string]any) {
	for _, p := range agents {
		line := fmt.Sprintf("  %-20s  %-8s %s", str(p["slug"]), agentState(p), agentAbout(p))
		if model := str(p["model"]); model != "" {
			line += " · " + model
		}
		st, _ := p["status"].(map[string]any)
		if denied := intNumber(st["policy_denied_count"]); denied > 0 {
			line += fmt.Sprintf(" · refused %d %s", denied, plural(denied, "time", "times"))
		}
		fmt.Fprintln(w, strings.TrimRight(line, " "))
	}
}
