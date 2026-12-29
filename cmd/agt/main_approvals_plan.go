package main

// Provenance: SPDX-License-Identifier: MIT cmd/agt approvals + decide sub-commands
//             (cmdApprovals, cmdDecide). Extracted from main_approvals_plan.go
//             during Day 211 god-file refactor (#42, #67). Public API unchanged.

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"slices"
	"strings"
	"time"

	dialpkg "github.com/agezt/agezt/cmd/agt/dial"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

func cmdApprovals(args []string, stdout, stderr io.Writer) int {
	// `agt approvals log` — the resolved/pending audit timeline (M87); plain
	// `agt approvals` stays the pending-only list.
	if len(args) > 0 && args[0] == "log" {
		return cmdApprovalsLog(args[1:], stdout, stderr)
	}
	if len(args) > 0 && args[0] == "stats" {
		return cmdApprovalsStats(args[1:], stdout, stderr)
	}
	asJSON := false
	for _, a := range args {
		switch a {
		case "--json":
			asJSON = true
		case "-h", "--help":
			fmt.Fprintf(stdout, "usage: %s approvals [log] [--json]\n", brand.CLI)
			fmt.Fprintf(stdout, "list pending HITL approval requests (or `approvals log` for the resolved audit)\n")
			fmt.Fprintf(stdout, "  --json   emit the full pending array (CI/automation pipelines)\n")
			return 0
		default:
			fmt.Fprintf(stderr, "%s approvals: unexpected arg %q\n", brand.CLI, a)
			return 2
		}
	}

	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.Approvals, nil)
	if err != nil {
		fmt.Fprintf(stderr, "%s approvals: %v\n", brand.CLI, err)
		return 1
	}

	if asJSON {
		// Pass the full response shape through — exits 0 even when
		// pending is empty (the empty array is the correct, valid
		// machine answer; jq pipelines should not need to special-
		// case "no approvals" via stderr scraping).
		enc := json.NewEncoder(stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(res)
		return 0
	}

	pending, _ := res["pending"].([]any)
	if len(pending) == 0 {
		fmt.Fprintf(stdout, "Nothing waits for your approval.\n")
		return 0
	}
	printApprovals(pending, stdout)
	return 0
}

// printApprovals lists what waits, with all of what a yes would allow.
func printApprovals(pending []any, stdout io.Writer) {
	fmt.Fprintf(stdout, "%d waiting for your approval:\n", len(pending))
	for _, raw := range pending {
		m, _ := raw.(map[string]any)
		text := func(key string) string { v, _ := m[key].(string); return oneLine(v, 200) }
		input, _ := m["input"].(string)
		fmt.Fprintf(stdout, "\n  %s: %s\n", text("tool_name"), wholeInput(json.RawMessage(input)))
		if v := text("tenant"); v != "" {
			fmt.Fprintf(stdout, "    tenant     : %s\n", v)
		}
		reason, _ := m["reason"].(string)
		if v := whyItAsks(reason); v != "" {
			fmt.Fprintf(stdout, "    why        : %s\n", v)
		}
		if v := text("capability"); v != text("tool_name") {
			fmt.Fprintf(stdout, "    needs      : %s\n", v)
		}
		if v := text("canonical_intent"); v != "" {
			fmt.Fprintf(stdout, "    asked for  : %s\n", v)
		}
		if resources := toStringSlice(m["affected_resources"]); len(resources) > 0 {
			fmt.Fprintf(stdout, "    touches    : %s\n", oneLine(strings.Join(resources, ", "), 2000))
		}
		if v := text("harmful_interpretation"); v != "" {
			fmt.Fprintf(stdout, "    risk       : %s\n", v)
		}
		if text("effect_class") == "irreversible" {
			fmt.Fprintf(stdout, "    careful    : this cannot be undone\n")
		}
		if until := intOfStatus(m["timeout_unix"]); until > 0 {
			left := time.Until(time.Unix(until, 0)).Round(time.Second)
			fmt.Fprintf(stdout, "    answer in  : %s, or the answer is no\n", max(left, 0))
		}
		fmt.Fprintf(stdout, "    answer     : %s approve %s   or   %s deny %s\n", brand.CLI, m["id"], brand.CLI, m["id"])
	}
	fmt.Fprintf(stdout, "\n`--run` after the id says yes for the rest of that run")
	if slices.ContainsFunc(pending, func(raw any) bool { m, _ := raw.(map[string]any); return m["rememberable"] == true }) {
		fmt.Fprintf(stdout, ", `--always` for good")
	}
	fmt.Fprintf(stdout, ". All details: %s approvals --json\n", brand.CLI)
}

// whyItAsks is the reason of a request, or nothing where it only says that this kind of
// call is asked about.
func whyItAsks(reason string) string {
	if strings.HasPrefix(reason, "level ") {
		return ""
	}
	return oneLine(reason, 1000)
}

func cmdDecide(decision string, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintf(stderr, "which one? `%s approvals` lists what waits, then: %s %s <id>\n", brand.CLI, brand.CLI, map[bool]string{true: "approve", false: "deny"}[decision == "grant"])
		return 2
	}
	id, words, remember := args[0], args[1:], ""
	if decision == "grant" && len(words) > 0 && (words[0] == "--run" || words[0] == "--always") {
		remember, words = strings.TrimPrefix(words[0], "--"), words[1:]
	}
	reason := strings.Join(words, " ")
	callArgs := map[string]any{"id": id, "decision": decision, "reason": reason}
	if remember != "" {
		callArgs["remember"] = remember
	}
	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.Decide, callArgs)
	if err != nil {
		if strings.Contains(err.Error(), "already-resolved") {
			fmt.Fprintf(stderr, "%s does not wait for an answer (any more). `%s approvals` lists what does, `%s approvals log` what was answered.\n", id, brand.CLI, brand.CLI)
			return 1
		}
		fmt.Fprintf(stderr, "%s %s: %v\n", brand.CLI, map[bool]string{true: "approve", false: "deny"}[decision == "grant"], err)
		return 1
	}
	kept, _ := res["remember"].(string)
	whose, here := "everything", ""
	if tenant, _ := res["tenant"].(string); tenant != "" {
		whose, here = "for the tenant "+tenant+" everything", " --tenant "+tenant
	}
	switch {
	case decision != "grant":
		fmt.Fprintln(stdout, "Denied. The agent goes on without it.")
	case kept == "always":
		fmt.Fprintf(stdout, "Approved, and from now on %s of this kind runs without asking.\n`%s edict show%s` shows what that covers; `%s edict level <name> ask%s` takes it back.\n", whose, brand.CLI, here, brand.CLI, here)
	case kept == "run":
		fmt.Fprintln(stdout, "Approved. For the rest of this run, everything of this kind runs without asking.")
	default:
		fmt.Fprintln(stdout, "Approved. The agent goes on.")
	}
	return 0
}
