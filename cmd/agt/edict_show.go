// SPDX-License-Identifier: MIT

package main

// agt edict SHOW + TEST subcommands: cmdEdictShow + cmdEdictTest.
// Carved out of edict_deny.go during the Day 188 god-file split so the
// deny file can stay focused on the deny-list CRUD ops (List/Add/Remove)
// and the helpers file can stay focused on the shared tenant/caps helpers.
// Public API unchanged.

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"slices"
	"sort"
	"strings"
	"time"

	dialpkg "github.com/agezt/agezt/cmd/agt/dial"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

// cmdEdictShow implements `agt edict show [--json]`. Operators
// debugging "why was my shell call denied?" / "is the daemon
// actually in prompt mode?" — this is where the answer lives.
func cmdEdictShow(args []string, stdout, stderr io.Writer) int {
	tenant, args := extractTenantFlag(args)
	asJSON := false
	for _, a := range args {
		switch a {
		case "--json":
			asJSON = true
		case "-h", "--help":
			fmt.Fprintf(stdout, "usage: %s edict show [--tenant <id>] [--json]\n", brand.CLI)
			fmt.Fprintf(stdout, "display the policy snapshot the daemon's edict engine loaded\n")
			return 0
		default:
			fmt.Fprintf(stderr, "%s edict show: unexpected arg %q\n", brand.CLI, a)
			return 2
		}
	}

	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.EdictShow, withTenant(tenant, nil))
	if err != nil {
		fmt.Fprintf(stderr, "%s edict show: %v\n", brand.CLI, err)
		return 1
	}

	if asJSON {
		enc := json.NewEncoder(stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(res)
		return 0
	}

	printPolicy(res, stdout)
	return 0
}

// levelInWords is what a trust level does; the console uses the same words. The daemon
// treats the three that ask alike: it asks every time.
func levelInWords(level string) string {
	switch level {
	case "L0":
		return "never"
	case "L1", "L2", "L3":
		return "after asking you"
	case "L4":
		return "without asking"
	}
	return level
}

// printPolicy lists what agents may do, by what happens and not by name.
func printPolicy(res map[string]any, stdout io.Writer) {
	levels, _ := res["levels"].(map[string]any)
	byLevel := map[string][]string{}
	for name, l := range levels {
		level, _ := l.(string)
		how := levelInWords(level)
		byLevel[how] = append(byLevel[how], name)
	}
	fmt.Fprintf(stdout, "What agents may do:\n")
	for _, level := range []string{levelInWords("L4"), levelInWords("L2"), levelInWords("L0")} {
		names := byLevel[level]
		if len(names) == 0 {
			continue
		}
		sort.Strings(names)
		fmt.Fprintf(stdout, "\n  %s\n", level)
		for chunk := range slices.Chunk(names, 5) {
			fmt.Fprintf(stdout, "    %s\n", strings.Join(chunk, ", "))
		}
	}
	if len(byLevel[levelInWords("L2")]) > 0 {
		askingNote(res, stdout)
	}

	rules, _ := res["hard_deny"].([]any)
	if len(rules) > 0 {
		fmt.Fprintf(stdout, "\nRefused always, whatever is set above:\n")
	}
	for _, raw := range rules {
		r, _ := raw.(map[string]any)
		what, _ := r["substring"].(string)
		where := ""
		if names, _ := r["applies_to"].([]any); len(names) == 0 {
			where = "  (everywhere)"
		} else if len(names) > 1 || names[0] != "shell" {
			where = fmt.Sprintf("  (%v)", names[0])
		}
		fmt.Fprintf(stdout, "    %s%s\n", oneLine(what, 200), where)
	}
	fmt.Fprintf(stdout, "\nChange one: %s edict level <name> allow|ask|deny. Try one: %s edict test shell \"rm -rf build\"\n", brand.CLI, brand.CLI)
}

// cmdEdictTest implements `agt edict test <capability> [<input>] [--json]`.
// Dry-runs a policy decision without journaling or consuming
// approval slots. Exit codes:
//
//	0 — decision = allow (including AskAllow folded)
//	3 — decision = deny  (or RequiresApproval, since the call
//	    wouldn't proceed in that state either)
//	1 — daemon/network error
//	2 — usage error
//
// The non-zero "deny" exit (3, not 1) lets CI scripts distinguish
// "policy said no" from "couldn't reach the daemon".
func cmdEdictTest(args []string, stdout, stderr io.Writer) int {
	tenant, args := extractTenantFlag(args)
	asJSON := false
	var capability, input string
	for _, a := range args {
		switch a {
		case "--json":
			asJSON = true
		case "-h", "--help":
			fmt.Fprintf(stdout, "usage: %s edict test <capability> [<input>] [--tenant <id>] [--json]\n", brand.CLI)
			fmt.Fprintf(stdout, "dry-run a policy decision; never journals, never consumes approval slots\n")
			fmt.Fprintf(stdout, "exit 0 = allow, 3 = deny, 1 = error, 2 = usage\n")
			return 0
		default:
			if capability == "" {
				capability = a
				continue
			}
			if input == "" {
				input = a
				continue
			}
			fmt.Fprintf(stderr, "%s edict test: unexpected arg %q (capability and input already set)\n", brand.CLI, a)
			return 2
		}
	}
	if capability == "" {
		fmt.Fprintf(stderr, "%s edict test: capability required (e.g. shell, file_write, http_post)\n", brand.CLI)
		return 2
	}

	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.EdictTest, withTenant(tenant, map[string]any{
		"capability": capability,
		"input":      input,
	}))
	if err != nil {
		fmt.Fprintf(stderr, "%s edict test: %v\n", brand.CLI, err)
		return 1
	}

	if asJSON {
		enc := json.NewEncoder(stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(res)
	} else {
		printVerdict(capability, res, stdout)
	}

	// Map decision → exit code. RequiresApproval is treated as deny
	// for CI purposes: the call wouldn't proceed without a grant,
	// so a script wanting "is this safe to run?" should fail closed.
	decision, _ := res["decision"].(string)
	needsApproval, _ := res["requires_approval"].(bool)
	if decision == "deny" || needsApproval {
		return 3
	}
	return 0
}

// printVerdict says what would happen to a call.
func printVerdict(capability string, res map[string]any, stdout io.Writer) {
	flag := func(key string) bool { v, _ := res[key].(bool); return v }
	level, _ := res["level"].(string)
	reason, _ := res["reason"].(string)
	switch {
	case flag("hard_denied"):
		rule, _ := res["hard_deny_rule"].(string)
		fmt.Fprintf(stdout, "Refused, always (rule %s). No setting and no approval changes that.\n", rule)
	case flag("requires_approval"):
		fmt.Fprintf(stdout, "It waits for your approval first (%s is set to: %s).\n", capability, levelInWords(level))
	case res["decision"] == "allow" && flag("would_ask"):
		fmt.Fprintf(stdout, "It runs. %s is set to: %s, but asking is switched off.\n", capability, levelInWords(level))
	case res["decision"] == "allow":
		fmt.Fprintf(stdout, "It runs, without asking.\n")
	default:
		fmt.Fprintf(stdout, "Refused: %s\n", firstNonBlank(reason, levelInWords(level)))
	}
}

// extractTenantFlag pulls an optional "--tenant <id>" (or "--tenant=<id>")
// out of args, returning the id ("" if absent) and the remaining args. Lets
// every `agt edict` subcommand target a tenant's isolated policy engine
// (M22) without each reimplementing the flag. Place it after the subcommand,
// e.g. `agt edict deny add --tenant acme "shell:kubectl delete"`.

// askingNote says so when a level that asks does not ask.
func askingNote(res map[string]any, stdout io.Writer) {
	switch str(res["ask_policy"]) {
	case "allow":
		fmt.Fprintf(stdout, "\nAsking is switched off: what would ask runs. `%s edict mode prompt` switches it on.\n", brand.CLI)
	case "deny":
		fmt.Fprintf(stdout, "\nNobody is asked: what would ask is refused. `%s edict mode prompt` changes that.\n", brand.CLI)
	}
}
