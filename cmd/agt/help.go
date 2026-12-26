// SPDX-License-Identifier: MIT

package main

// Provenance: agt help: commandHelp + helpGroup types + printHelp + helpHas +
//             cmdHelp + suggestCommands + editDistance. Code extracted from help.go
//             during the Day-109 god-file split. Public API unchanged.
//
// The table the help reads is the CLI's top-level command table
// (cmd/agt/commands_top.go): the overview and the registry are the same
// declaration read two ways.

import (
	"bytes"
	"fmt"
	"io"
	"slices"
	"sort"
	"strings"

	"github.com/agezt/agezt/internal/brand"
)

// commandHelp is one command's help: the overview line and the detail block.
type commandHelp struct {
	name    string   // the dispatch token (`agt <name> …`)
	summary string   // one line for the grouped overview
	detail  []string // full usage lines for `agt help <name>` (without the leading "usage:")
}

// helpGroup is a titled section of the overview.
type helpGroup struct {
	title    string
	commands []commandHelp
}

// everydayCommands is what the plain overview shows: setting up, using, watching
// and undoing. The rest works the same and is one flag away; showing all of it at
// once hid the few commands a new user needs.
var everydayCommands = map[string]bool{
	"quickstart": true, "doctor": true, "status": true, "help": true,
	"run": true, "runs": true, "why": true, "halt": true, "resume": true,
	"approvals": true, "approve": true, "deny": true,
	"schedule": true, "workflow": true, "agent": true, "mcp": true,
	"provider": true, "catalog": true, "budget": true,
	"memory": true, "skill": true,
	"journal": true, "edict": true,
	"config": true, "web": true, "backup": true, "restore": true,
	"channel": true, "inbox": true, "send": true,
	"shutdown": true,
}

func printHelp(w io.Writer, all bool) {
	fmt.Fprintf(w, "usage: %s <command> [args...]\n", brand.CLI)
	fmt.Fprintf(w, "       %s help <command>   full usage for one command (also: %s <command> -h)\n", brand.CLI, brand.CLI)
	fmt.Fprintf(w, "\n")
	fmt.Fprintf(w, "New here? Run `%s quickstart`: provider, model and Telegram in one go.\n", brand.CLI)
	hidden := 0
	for _, g := range helpGroups() {
		titled := false
		for _, c := range g.commands {
			if !all && !everydayCommands[c.name] {
				hidden++
				continue
			}
			if !titled {
				fmt.Fprintf(w, "\n%s:\n", g.title)
				titled = true
			}
			fmt.Fprintf(w, "  %-12s %s\n", c.name, c.summary)
		}
	}
	if hidden > 0 {
		fmt.Fprintf(w, "\n%d more commands: %s help --all\n", hidden, brand.CLI)
	}
}

// helpHas reports whether the help table documents the command — the gate for
// the uniform `agt <cmd> -h` interception in main.go.
func helpHas(name string) bool {
	for _, g := range helpGroups() {
		for _, c := range g.commands {
			if c.name == name {
				return true
			}
		}
	}
	return false
}

// cmdHelp implements `agt help [--all|<command>]`: the overview without an argument,
// one command's detail block with one. Reads only the table — it never runs
// the command, so `agt help halt` can't halt anything.
func cmdHelp(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 || (len(args) == 1 && args[0] == "--all") {
		printHelp(stdout, len(args) == 1)
		return 0
	}
	want := strings.TrimSpace(args[0])
	if c := CommandRegistry[want]; c != nil { // another name for it
		want = c.Name
	}
	for _, g := range helpGroups() {
		for _, c := range g.commands {
			if c.name != want {
				continue
			}
			fmt.Fprintf(stdout, "%s %s — %s\n\n", brand.CLI, c.name, c.summary)
			for _, d := range c.detail {
				// Lines starting with a space are flag/continuation lines of the
				// usage above them — indent, don't re-prefix with the binary name.
				if strings.HasPrefix(d, " ") {
					fmt.Fprintf(stdout, "     %s\n", d)
				} else {
					fmt.Fprintf(stdout, "  %s %s\n", brand.CLI, d)
				}
			}
			return 0
		}
	}
	fmt.Fprintf(stderr, "%s help: unknown command %q", brand.CLI, want)
	if sug := suggestCommands(want); len(sug) > 0 {
		fmt.Fprintf(stderr, " — did you mean %s?", strings.Join(sug, ", "))
	}
	fmt.Fprintf(stderr, "\n")
	return 2
}

// suggestCommands offers near-misses for an unknown command: prefix/substring
// matches plus a small edit-distance pass (≤2) so "jurnal" finds "journal". The
// nearest comes first.
func suggestCommands(typo string) []string {
	typo = strings.ToLower(typo)
	if typo == "" {
		return nil
	}
	var out []string
	near := map[string]int{}
	for _, g := range helpGroups() {
		for _, c := range g.commands {
			d := editDistance(typo, c.name)
			swapped := sameLetters(typo, c.name) // "statsu"
			// In a word of three letters two wrong ones are another word.
			if strings.Contains(c.name, typo) || strings.HasPrefix(typo, c.name) || swapped || d <= min(2, len(typo)/3) {
				near[c.name] = d
				if swapped {
					near[c.name] = 0
				}
				out = append(out, c.name)
			}
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if near[out[i]] != near[out[j]] {
			return near[out[i]] < near[out[j]]
		}
		return out[i] < out[j]
	})
	if len(out) > 4 {
		out = out[:4]
	}
	return out
}

func sameLetters(a, b string) bool {
	x, y := []byte(a), []byte(b)
	slices.Sort(x)
	slices.Sort(y)
	return bytes.Equal(x, y)
}

// editDistance is plain Levenshtein over two short ASCII-ish strings — small
// inputs, no allocation concerns beyond two rows.
func editDistance(a, b string) int {
	prev := make([]int, len(b)+1)
	cur := make([]int, len(b)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(a); i++ {
		cur[0] = i
		for j := 1; j <= len(b); j++ {
			cost := 1
			if a[i-1] == b[j-1] {
				cost = 0
			}
			cur[j] = min(prev[j]+1, min(cur[j-1]+1, prev[j-1]+cost))
		}
		prev, cur = cur, prev
	}
	return prev[len(b)]
}
