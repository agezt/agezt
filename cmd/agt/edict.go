// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"time"

	dialpkg "github.com/agezt/agezt/cmd/agt/dial"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

// cmdEdict dispatches `agt edict <subcommand>`. The only
// subcommand today is `show`; left as a dispatcher so future
// additions (`agt edict explain <capability>`, `agt edict
// test <input>`) slot in without renaming.
func cmdEdict(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return cmdEdictShow(nil, stdout, stderr)
	}
	if sub, ok := cliEdict.lookup(args[0]); ok {
		return sub.run(nil, args, stdout, stderr)
	}
	fmt.Fprintf(stderr, "%s edict: unknown subcommand %q (show|test|deny|level|mode|log)\n", brand.CLI, args[0])
	return 2
}

// cmdEdictLog implements `agt edict log [N] [--denied] [--tenant <id>] [--json]`
// — a read-only audit of recent policy.decision events (M63). `edict show` lists
// the rules; this lists the decisions they produced.
func cmdEdictMode(args []string, stdout, stderr io.Writer) int {
	tenant, args := extractTenantFlag(args)
	asJSON := false
	var mode string
	for _, a := range args {
		switch a {
		case "--json":
			asJSON = true
		case "-h", "--help":
			fmt.Fprintf(stdout, "usage: %s edict mode <allow|deny|prompt> [--tenant <id>] [--json]\n", brand.CLI)
			fmt.Fprintf(stdout, "allow = fold Ask to allow; deny = strict (only L4); prompt = live HITL\n")
			return 0
		default:
			if mode == "" {
				mode = a
				continue
			}
			fmt.Fprintf(stderr, "%s edict mode: unexpected arg %q (mode already set)\n", brand.CLI, a)
			return 2
		}
	}
	if mode == "" {
		fmt.Fprintf(stderr, "%s edict mode: mode required (allow|deny|prompt)\n", brand.CLI)
		return 2
	}

	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.EdictSetMode, withTenant(tenant, map[string]any{"mode": mode}))
	if err != nil {
		fmt.Fprintf(stderr, "%s edict mode: %v\n", brand.CLI, err)
		return 1
	}
	if asJSON {
		enc := json.NewEncoder(stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(res)
		return 0
	}
	from, _ := res["from"].(string)
	to, _ := res["to"].(string)
	fmt.Fprintf(stdout, "approval mode: %s → %s\n", from, to)
	return 0
}

// cmdEdictLevel implements `agt edict level <capability> <level> [--json]`.
// Changes a capability's trust level on the running daemon (M19). The
// hard-deny floor still fires regardless of level, so loosening a level
// can't unlock a catastrophic command. The change is journaled as a
// policy.changed event. Use `edict show` to read the current ladder.
func cmdEdictLevel(args []string, stdout, stderr io.Writer) int {
	tenant, args := extractTenantFlag(args)
	asJSON := false
	var capability, level string
	for _, a := range args {
		switch a {
		case "--json":
			asJSON = true
		case "-h", "--help":
			fmt.Fprintf(stdout, "usage: %s edict level <capability> <level> [--tenant <id>] [--json]\n", brand.CLI)
			fmt.Fprintf(stdout, "level is allow, ask or deny (the log calls them L0..L4)\n")
			fmt.Fprintf(stdout, "the hard-deny floor still applies regardless of level\n")
			return 0
		default:
			if capability == "" {
				capability = a
				continue
			}
			if level == "" {
				level = a
				continue
			}
			fmt.Fprintf(stderr, "%s edict level: unexpected arg %q (capability and level already set)\n", brand.CLI, a)
			return 2
		}
	}
	if capability == "" || level == "" {
		fmt.Fprintf(stderr, "%s edict level: capability and level required (e.g. `%s edict level shell L4`)\n", brand.CLI, brand.CLI)
		return 2
	}

	if level == "ask" { // the console's "Ask me"
		level = "L2"
	}
	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.EdictSetLevel, withTenant(tenant, map[string]any{
		"capability": capability,
		"level":      level,
	}))
	if err != nil {
		fmt.Fprintf(stderr, "%s edict level: %v\n", brand.CLI, err)
		return 1
	}
	if asJSON {
		enc := json.NewEncoder(stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(res)
		return 0
	}
	cap, _ := res["capability"].(string)
	from, _ := res["from"].(string)
	to, _ := res["to"].(string)
	fmt.Fprintf(stdout, "%s: %s (before: %s)\n", cap, levelInWords(to), levelInWords(from))
	if levelInWords(to) == levelInWords("L2") {
		if now, err := c.Call(ctx, opapi.EdictShow, withTenant(tenant, map[string]any{})); err == nil {
			askingNote(now, stdout)
		}
	}
	return 0
}

// cmdEdictDeny dispatches `agt edict deny <list|add|rm>`. Runtime
// management of the hard-deny floor (M18): operators can tighten the
// floor without a restart, but `rm` only touches runtime-added rules —
// the built-in and AGEZT_EDICT_DENY rules stay put. Every add/rm is
// journaled as a policy.changed event.
