package main

// Provenance: SPDX-License-Identifier: MIT cmd/agt agent sub-command top-level
//             handlers + small helpers (cmdAgent, agentUsage, agentNamed,
//             agentState). Extracted from agent.go during Day 211
//             god-file refactor (#41, #60). Public API unchanged.

import (
	"cmp"
	"fmt"
	"io"
	"regexp"
	"slices"
	"strings"
	"unicode"

	"github.com/agezt/agezt/internal/brand"
)

func cmdAgent(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return agentUsage(stderr)
	}
	if sub, ok := cliAgent.lookup(args[0]); ok {
		if len(args) > 1 && (args[1] == "-h" || args[1] == "--help") && args[0] != "remove" && args[0] != "rm" {
			agentUsage(stdout)
			return 0
		}
		// "Cook" is the agent cook. Only the first words after these name an agent.
		if len(args) > 1 && slices.Contains([]string{"show", "authority", "impact", "tombstone", "set", "edit", "wake", "repair",
			"repair-status", "pause", "resume", "retire", "revive", "remove", "rm"}, args[0]) {
			args = slices.Clone(args)
			args[1] = agentNamed(args[1])
		}
		return sub.run(nil, args, stdout, stderr)
	}
	fmt.Fprintf(stderr, "%s agent: unknown subcommand %q\n", brand.CLI, args[0])
	return agentUsage(stderr)
}
func agentUsage(w io.Writer) int {
	fmt.Fprintf(w, "usage: %s agent %s\n", brand.CLI, cliAgent.synopsis())
	fmt.Fprintf(w, "  list [--json]                                  show the agent roster\n")
	fmt.Fprintf(w, "  add <slug> [--name N] [--soul TEXT] [--model M] [--fallbacks m1,m2]\n")
	fmt.Fprintf(w, "      [--task TYPE] [--max-cost USD] [--max-daily USD] [--memory-scope S] [--workdir DIR] [--desc TEXT]\n")
	fmt.Fprintf(w, "      [--owner-agent SLUG] [--parent-agent SLUG] [--direct-callable true|false]\n")
	fmt.Fprintf(w, "      [--instructions TEXT] [--tool-allow csv] [--tool-deny csv] [--trust-ceiling L0..L4] [--exec PROFILE] [--config KEY=VALUE,...]\n")
	fmt.Fprintf(w, "      [--lifecycle persistent|cycle|retire_on_complete] [--max-cycles N] [--cycle-task TEXT] [--total-task TEXT]\n")
	fmt.Fprintf(w, "      [--retry-attempts N] [--retry-backoff fixed|exponential] [--retry-base-sec N] [--retry-max-sec N] [--retry-on csv]\n")
	fmt.Fprintf(w, "      [--doctor-agent SLUG] [--health-stale-sec N] [--health-window N] [--health-threshold N]\n")
	fmt.Fprintf(w, "      [--self-repair true|false] [--self-repair-attempts N] [--self-repair-escalate SLUG]\n")
	fmt.Fprintf(w, "      [--silent-on-success true|false] [--disable-memory-writes true|false] [--notify-min-severity info|warning|critical]\n")
	fmt.Fprintf(w, "      [--notify-cooldown-sec N]\n")
	fmt.Fprintf(w, "  show <slug|id> [--json]                        one agent's full profile\n")
	fmt.Fprintf(w, "  authority <slug|id> [--json]                   effective runtime authority: tools, trust ceiling, memory, policy overlay\n")
	fmt.Fprintf(w, "  impact <slug|id>                               show lifecycle dependencies before retire/remove\n")
	fmt.Fprintf(w, "  tombstone <slug|id> [--json]                   read-only death certificate: identity, retirement, resource footprint\n")
	fmt.Fprintf(w, "  graveyard [--older-than DAYS] [--json]         list retired agents by age (retention-eligibility view; reports only)\n")
	fmt.Fprintf(w, "  set <slug|id> [same flags as add]              edit an agent (slug is immutable)\n")
	fmt.Fprintf(w, "  task add <slug|id> <title> [--id ID] [--scope cycle|total] [--status todo|doing|done|blocked|retired] [--desc TEXT]\n")
	fmt.Fprintf(w, "  task set <slug|id> <task-id> [--title TEXT] [--scope cycle|total] [--status ...] [--desc TEXT]\n")
	fmt.Fprintf(w, "  task <done|doing|todo|blocked|retired|remove> <slug|id> <task-id>\n")
	fmt.Fprintf(w, "  wake <slug|id> [intent text] [--reason TEXT] [--incident ID] [--root ID] [--parent ID]\n")
	fmt.Fprintf(w, "  repair <slug|id> [--reason TEXT] [--incident ID] [--root ID] [--parent ID]\n")
	fmt.Fprintf(w, "  repair-status <slug|id> [--limit N]          show repair history and inflight work\n")
	fmt.Fprintf(w, "  pause <slug|id>                                disable an agent (runs refused)\n")
	fmt.Fprintf(w, "  resume <slug|id>                               re-enable an agent\n")
	fmt.Fprintf(w, "  retire <slug|id> [reason]                      move a dead agent to the graveyard (paused; delegation refused)\n")
	fmt.Fprintf(w, "  revive <slug|id>                               bring a retired agent back from the graveyard\n")
	fmt.Fprintf(w, "  remove <slug|id> [--yes] [--with-all|--with-schedules|--with-memory|--with-authored-memory|--with-skills|--with-config|--with-workspace|--with-standing|--with-subagents]\n")
	fmt.Fprintf(w, "                                                   delete an agent for good; retire puts it away and revive brings it back\n")
	fmt.Fprintf(w, "notes:\n")
	fmt.Fprintf(w, "  managed sub-agents (kind=subagent or --direct-callable false) are woken/repaired through their parent/owner agent\n")
	fmt.Fprintf(w, "  --with-memory cleans private memory; --with-authored-memory cleans shared memory records written by the agent\n")
	fmt.Fprintf(w, "  --with-subagents retires dependent sub-agents before parent removal; it does not hard-delete child profiles\n")
	fmt.Fprintf(w, "run as an agent:  %s run --agent <slug> \"intent\"\n", brand.CLI)
	return 0
}

// agentNamed is what a person wrote, as the daemon knows it. An id and a flag stay.
func agentNamed(s string) string {
	if strings.HasPrefix(s, "-") || ulidPattern.MatchString(s) || agentSlug.MatchString(s) {
		return s
	}
	return cmp.Or(slugOf(s), s)
}

var (
	ulidPattern = regexp.MustCompile(`^[0-9A-HJKMNP-TV-Z]{26}$`)
	agentSlug   = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{0,63}$`)
)

// slugOf makes the short name of an agent out of what a person calls it: "Weekly
// Report" is weekly-report. A letter that has a plain form in Latin keeps it.
func slugOf(name string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(plainLetters.Replace(strings.TrimSpace(name))) {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9', r == '.', r == '_', r == '-':
			b.WriteRune(r)
		case unicode.IsSpace(r):
			b.WriteByte('-')
		}
	}
	out := strings.Trim(b.String(), "._-")
	return out[:min(len(out), 64)]
}

var plainLetters = strings.NewReplacer(
	"ı", "i", "İ", "I", "ş", "s", "Ş", "S", "ğ", "g", "Ğ", "G",
	"ü", "u", "Ü", "U", "ö", "o", "Ö", "O", "ç", "c", "Ç", "C",
	"ä", "a", "Ä", "A", "ß", "ss", "é", "e", "É", "E", "è", "e", "à", "a", "ñ", "n", "Ñ", "N",
)

// agentState is what an agent does now, in a word.
func agentState(p map[string]any) string {
	st, _ := p["status"].(map[string]any)
	enabled, _ := p["enabled"].(bool)
	switch retired, _ := p["retired"].(bool); {
	case retired:
		return "retired"
	case !enabled:
		return "paused"
	case intNumber(st["active_run_count"]) > 0:
		return "working"
	}
	return "ready"
}

// agentAbout says what an agent is for: its description, or how its instructions begin.
func agentAbout(p map[string]any) string {
	return oneLine(cmp.Or(str(p["description"]), str(p["soul"])), 70)
}
