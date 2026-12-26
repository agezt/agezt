// SPDX-License-Identifier: MIT

package main

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	dialpkg "github.com/agezt/agezt/cmd/agt/dial"
	"github.com/agezt/agezt/cmd/agt/jsonout"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

// cmdWorkflow dispatches `agt workflow <subcommand>` — the operator surface
// of the workflow engine (M798): durable, named graphs of typed nodes
// (trigger/tool/llm/condition/transform/delay) saved as JSON, run on demand
// (cron/event triggers arrive with M799), every run arc journaled
// (workflow.*). The console canvas edits the same graphs.
func cmdWorkflow(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return workflowUsage(stderr)
	}
	if sub, ok := cliWorkflow.lookup(args[0]); ok {
		return sub.run(nil, args, stdout, stderr)
	}
	fmt.Fprintf(stderr, "%s workflow: unknown subcommand %q\n", brand.CLI, args[0])
	return workflowUsage(stderr)
}

func workflowUsage(w io.Writer) int {
	fmt.Fprintf(w, "usage: %s workflow %s\n", brand.CLI, cliWorkflow.synopsis())
	fmt.Fprint(w, `  list                                    your workflows and what starts them
  templates                               ready-made ones
  templates --use T [--name N]            make one from a template
  draft "WHAT IT SHOULD DO" [--name N] [--save]    a model draws it
  refine <name> "WHAT TO CHANGE" [--save]          a model changes it
  run <name> [--payload JSON] [--async]   run it now; --async does not wait
  runs <name> [N]                         how it went
  enable|disable <name>                   let it start by itself, or not
  show <name>                             all its steps
  save --file GRAPH.json                  make or replace one from a file
  remove <name>
list, templates, show and runs take --json.

Steps: trigger, tool {tool,args}, llm {prompt,system,model}, condition {left,op,right},
transform {template}, delay {seconds} and more. {{step_id.output}} puts in what a step gave,
{{trigger.payload}} what the workflow was started with.
`)
	return 0
}

func cmdWorkflowList(args []string, stdout, stderr io.Writer) int {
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
	res, err := c.Call(ctx, opapi.WorkflowList, nil)
	if err != nil {
		fmt.Fprintf(stderr, "%s workflow list: %v\n", brand.CLI, err)
		return 1
	}
	if asJSON {
		return jsonout.Write(stdout, res)
	}
	items, _ := res["workflows"].([]any)
	if len(items) == 0 {
		fmt.Fprintf(stdout, "no workflows yet — save one with `%s workflow save --file graph.json` or build it on the console canvas\n", brand.CLI)
		return 0
	}
	for _, raw := range items {
		w, _ := raw.(map[string]any)
		if w == nil {
			continue
		}
		state := "enabled"
		if en, _ := w["enabled"].(bool); !en {
			state = "disabled"
		}
		line := fmt.Sprintf("  %-24s %-9s %s", str(w["name"]), state, workflowStart(w))
		if d := str(w["description"]); d != "" {
			line += " · " + oneLine(d, 70)
		}
		fmt.Fprintln(stdout, line)
	}
	return 0
}

// workflowStart says in words what starts a workflow.
func workflowStart(w map[string]any) string {
	detail := str(w["trigger_detail"])
	switch kind := str(w["trigger_kind"]); kind {
	case "", "manual":
		return "when you run it"
	case "cron":
		return cmp.Or(detail, "by the clock")
	case "event":
		return "on " + cmp.Or(detail, "an event")
	default:
		return strings.TrimSpace(kind + " " + detail)
	}
}

// workflowTrigger reads the kind of trigger out of a workflow's graph.
func workflowTrigger(raw any) string {
	w, _ := raw.(map[string]any)
	nodes, _ := w["nodes"].([]any)
	for _, n := range nodes {
		if node := mapAny(n); str(node["type"]) == "trigger" {
			return str(mapAny(node["config"])["kind"])
		}
	}
	return ""
}

func cmdWorkflowShow(args []string, stdout, stderr io.Writer) int {
	asJSON := false
	ref := ""
	for _, a := range args {
		if a == "--json" {
			asJSON = true
		} else if !strings.HasPrefix(a, "--") && ref == "" {
			ref = a
		}
	}
	if ref == "" {
		fmt.Fprintf(stderr, "usage: %s workflow show <name|id> [--json]\n", brand.CLI)
		return 2
	}
	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.WorkflowShow, map[string]any{"ref": ref})
	if err != nil {
		fmt.Fprintf(stderr, "%s workflow show: %v\n", brand.CLI, err)
		return 1
	}
	w, _ := res["workflow"].(map[string]any)
	if w == nil {
		fmt.Fprintf(stderr, "%s workflow show: unknown workflow %q\n", brand.CLI, ref)
		return 1
	}
	// The graph IS the artifact — print it as JSON either way; --json just
	// skips the human header.
	if !asJSON {
		state := "enabled"
		if en, _ := w["enabled"].(bool); !en {
			state = "disabled"
		}
		fmt.Fprintf(stdout, "%s (%s) — %v node(s), %v edge(s)\n", str(w["name"]), state, w["node_count"], w["edge_count"])
	}
	return jsonout.Write(stdout, w)
}

func cmdWorkflowSave(args []string, stdout, stderr io.Writer) int {
	file := ""
	for i := 0; i < len(args); i++ {
		if args[i] == "--file" {
			if i+1 >= len(args) {
				fmt.Fprintf(stderr, "%s workflow save: --file needs a path\n", brand.CLI)
				return 2
			}
			i++
			file = args[i]
		}
	}
	if file == "" {
		fmt.Fprintf(stderr, "usage: %s workflow save --file GRAPH.json\n", brand.CLI)
		return 2
	}
	b, err := os.ReadFile(file)
	if err != nil {
		fmt.Fprintf(stderr, "%s workflow save: read %s: %v\n", brand.CLI, file, err)
		return 1
	}
	var graph map[string]any
	if err := json.Unmarshal(b, &graph); err != nil {
		fmt.Fprintf(stderr, "%s workflow save: %s is not valid JSON: %v\n", brand.CLI, file, err)
		return 1
	}
	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if name := str(graph["name"]); name != "" {
		if _, _, cerr := saveWorkflowSnapshotRollbackCheckpointIfFound(ctx, c, "workflow.save", name, ""); cerr != nil {
			fmt.Fprintf(stderr, "%s workflow save: checkpoint: %v\n", brand.CLI, cerr)
			return 1
		}
	}
	res, err := c.Call(ctx, opapi.WorkflowSave, map[string]any{"workflow": graph})
	if err != nil {
		fmt.Fprintf(stderr, "%s workflow save: %v\n", brand.CLI, err)
		return 1
	}
	w, _ := res["workflow"].(map[string]any)
	verb := "updated"
	if created, _ := res["created"].(bool); created {
		verb = "created"
	}
	fmt.Fprintf(stdout, "%s %s (%v node(s)) — run it with `%s workflow run %s`\n", verb, str(w["name"]), w["node_count"], brand.CLI, str(w["name"]))
	return 0
}

// cmdWorkflowDraft (M802): the copilot designs a workflow from plain
// language. The draft prints as JSON for review; --save persists it in one
// step (it arrives disabled either way).
