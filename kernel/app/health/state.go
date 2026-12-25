// SPDX-License-Identifier: MIT

package health

import (
	"fmt"
	"sort"
	"strings"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/internal/strutil"
	"github.com/agezt/agezt/kernel/meshctx"
	"github.com/agezt/agezt/kernel/planner"
)

// Free disk space, in percent: below diskCritPct the journal is about to fail to
// write.
const (
	DiskWarnPct = 10.0
	diskCritPct = 3.0
)

// budgetWarnPct is the used part of the daily limit at which runs are soon blocked.
const budgetWarnPct = 90.0

func checkProvider(ready bool) Check {
	const name = "model provider"
	if !ready {
		return Warn(name, "none set up: the agent cannot answer", "run `"+brand.CLI+" quickstart`, or open Setup in the console")
	}
	return Pass(name, "set up")
}

func checkTools(status map[string]any) Check {
	const name = "tools"
	n := num(status["tools"])
	if n == 0 {
		return Warn(name, "0 registered", "no capabilities available — check tool plugins / AGEZT_TOOLS")
	}
	return Pass(name, fmt.Sprintf("%d registered", n))
}

func checkHalt(status map[string]any) Check {
	const name = "halt state"
	if halted, _ := status["halted"].(bool); halted {
		return Warn(name, "system is HALTED", fmt.Sprintf("resume work with `%s resume`", brand.CLI))
	}
	return Pass(name, "running")
}

func checkModelReadiness(status map[string]any, warningsOf func(string) ([]string, bool)) Check {
	const name = "model readiness"
	model, _ := status["model"].(string)
	if model == "" || model == "mock" {
		return Pass(name, "no default model, or the mock one: nothing to assess")
	}
	warnings, known := warningsOf(model)
	if !known {
		return Pass(name, fmt.Sprintf("%s (not in catalog — capabilities unknown)", model))
	}
	if len(warnings) > 0 {
		return Warn(name, fmt.Sprintf("%s — %s", model, strings.Join(warnings, "; ")),
			"pick a tool-capable model (AGEZT_MODEL) or set AGEZT_MODEL_STRICT=on to fail fast")
	}
	return Pass(name, model+" (agent-ready: advertises tool-use)")
}

func checkExposure(status map[string]any) Check {
	const name = "network exposure"
	servers, _ := status["http_servers"].([]any)
	if len(servers) == 0 {
		return Pass(name, "no HTTP servers exposed (control plane is loopback-only)")
	}
	var exposed []string
	for _, raw := range servers {
		m, _ := raw.(map[string]any)
		if lb, _ := m["loopback"].(bool); !lb {
			n, _ := m["name"].(string)
			a, _ := m["addr"].(string)
			exposed = append(exposed, fmt.Sprintf("%s (%s)", n, a))
		}
	}
	if len(exposed) > 0 {
		return Warn(name,
			fmt.Sprintf("%d HTTP server(s) reachable beyond localhost: %s", len(exposed), strings.Join(exposed, ", ")),
			"the agent (shell/file/http tools) is exposed to the network, gated only by a token — bind to 127.0.0.1 and front it with a TLS reverse proxy, or restrict with a firewall")
	}
	return Pass(name, fmt.Sprintf("%d HTTP server(s), all loopback-bound", len(servers)))
}

func budgetCheckFromBudget(res map[string]any) Check {
	const name = "budget"
	spent := num(res["spent_mc"])
	ceiling := num(res["ceiling_mc"])
	if ceiling <= 0 {
		return Pass(name, fmt.Sprintf("%s spent today (no daily ceiling)", planner.FormatUSD(spent)))
	}
	used := float64(spent) / float64(ceiling) * 100
	detail := fmt.Sprintf("%s / %s today (%.0f%%)", planner.FormatUSD(spent), planner.FormatUSD(ceiling), used)
	switch {
	case spent >= ceiling:
		return Warn(name, detail+" — daily ceiling reached",
			"new runs are blocked until the daily spend window resets at UTC midnight")
	case used >= budgetWarnPct:
		return Warn(name, detail+" — near the daily ceiling",
			"runs are blocked once the ceiling is hit (resets at UTC midnight); reduce usage to avoid mid-run failures")
	default:
		return Pass(name, detail)
	}
}

func diskCheckFromStats(res map[string]any) Check {
	const name = "disk"
	journal := num(res["journal_bytes"])
	avail, _ := res["disk_available"].(bool)
	if !avail {
		return Pass(name, fmt.Sprintf("journal %s (free space unknown)", strutil.Bytes(journal)))
	}
	free := num(res["disk_free_bytes"])
	pct, _ := res["disk_free_pct"].(float64)
	detail := fmt.Sprintf("journal %s; disk %.0f%% free (%s)", strutil.Bytes(journal), pct, strutil.Bytes(free))
	if pct < diskCritPct {
		return Fail(name, detail,
			"disk almost full — the append-only journal will soon fail to write; archive with `agt backup` and move to a larger disk (the journal is full-retention; see `agt journal stats`)")
	}
	if pct < DiskWarnPct {
		return Warn(name, detail,
			"disk low and the journal only grows (full retention) — archive with `agt backup` and plan a larger disk; `agt journal stats` shows what's filling it")
	}
	return Pass(name, detail)
}

func checkCredentials(status map[string]any) Check {
	const name = "aws creds"
	chain, _ := status["cred_chain"].(string)
	if chain == "" {
		return Pass(name, "default chain (vault → env → ~/.aws → IMDS)")
	}
	for _, layer := range []string{"web_identity", "assume_role", "sso"} {
		if strings.Contains(chain, layer+"=") {
			return Pass(name, chain+"  [keyless: "+layer+"]")
		}
	}
	return Pass(name, chain)
}

func checkChannels(status, list map[string]any) Check {
	const name = "channels"
	if down := notWorking(list); len(down) > 0 {
		return Warn(name, fmt.Sprintf("%d channel account(s) do not work: %s", len(down), strings.Join(down, "; ")),
			"if the password or an address is wrong, correct it on the console's Channels page and restart the daemon; `"+brand.CLI+" channel list` shows the state now")
	}
	chans, _ := status["channels"].([]any)
	if len(chans) == 0 {
		return Pass(name, "no messaging channels configured")
	}
	var halfConfigured []string
	inbound := 0
	for _, raw := range chans {
		m, _ := raw.(map[string]any)
		isIn, _ := m["inbound"].(bool)
		addr, _ := m["addr"].(string)
		if isIn {
			inbound++
		}
		// A listen addr with inbound disabled = the endpoint is up but rejects
		// everything (missing secret/key). An addr-less outbound-only channel is a
		// deliberate, fine choice — not flagged.
		if addr != "" && !isIn {
			kind, _ := m["kind"].(string)
			halfConfigured = append(halfConfigured, fmt.Sprintf("%s (%s)", kind, addr))
		}
	}
	if len(halfConfigured) > 0 {
		return Warn(name,
			fmt.Sprintf("%d channel(s) listening but inbound DISABLED: %s", len(halfConfigured), strings.Join(halfConfigured, ", ")),
			"set the channel's signing secret / public key (AGEZT_SLACK_SIGNING_SECRET / AGEZT_DISCORD_PUBLIC_KEY) so inbound messages are accepted, or unset the addr to run outbound-only")
	}
	return Pass(name, fmt.Sprintf("%d configured, %d can receive commands", len(chans), inbound))
}

// notWorking names the accounts that cannot reach their service, stopped or lost an
// answer, and why.
func notWorking(list map[string]any) []string {
	var out []string
	rows, _ := list["channels"].([]any)
	for _, raw := range rows {
		row, _ := raw.(map[string]any)
		accounts, _ := row["accounts"].([]any)
		for _, raw := range accounts {
			account, _ := raw.(map[string]any)
			probe, _ := account["probe"].(map[string]any)
			problem := text(probe["problem"])
			if problem == "" {
				continue
			}
			who := text(row["kind"])
			if label := text(account["label"]); label != "" {
				who += "#" + label
			}
			out = append(out, who+" — "+problem)
		}
	}
	return out
}

func checkMeshHopLimit() Check {
	eff, raw, valid := meshctx.MaxHopsConfig()
	if valid {
		return Pass("mesh-hops", fmt.Sprintf("delegation hop limit = %d (AGEZT_MESH_MAX_HOPS)", eff))
	}
	return Warn("mesh-hops",
		fmt.Sprintf("AGEZT_MESH_MAX_HOPS=%q is invalid and ignored; using default %d", raw, eff),
		fmt.Sprintf("set an integer in [1, %d]", meshctx.MaxConfigurableHops))
}

// meshChecks reads the node registry: the peers, and whether they answer.
func meshChecks(res map[string]any) []Check {
	if problem := text(res["error"]); problem != "" {
		return []Check{Warn("mesh", "AGEZT_PEERS is malformed: "+problem, "fix the spec: AGEZT_PEERS=\"name=url|token,…\"")}
	}
	var names, down, open []string
	for _, raw := range list(res["nodes"]) {
		node, _ := raw.(map[string]any)
		if local, _ := node["local"].(bool); local {
			continue
		}
		name := text(node["name"])
		names = append(names, name)
		if up, _ := node["reachable"].(bool); !up {
			down = append(down, name)
		}
		if text(node["auth"]) == "none" {
			open = append(open, name)
		}
	}
	if len(names) == 0 {
		return []Check{Pass("mesh", "no peers configured (single-node)")}
	}
	sort.Strings(names)
	mesh := Pass("mesh", fmt.Sprintf("%d peer(s) reachable: %s", len(names), strings.Join(names, ", ")))
	if len(down) > 0 {
		sort.Strings(down)
		mesh = Warn("mesh", fmt.Sprintf("%d/%d peer(s) unreachable: %s", len(down), len(names), strings.Join(down, ", ")),
			fmt.Sprintf("check the peer URLs/tokens and that those daemons are running; `%s peers` for detail", brand.CLI))
	}
	auth := Pass("mesh-auth", fmt.Sprintf("all %d peer(s) authenticate with a token", len(names)))
	if len(open) > 0 {
		sort.Strings(open)
		auth = Warn("mesh-auth", fmt.Sprintf("%d/%d peer(s) have no token — unauthenticated delegation: %s", len(open), len(names), strings.Join(open, ", ")),
			"add a token: AGEZT_PEERS=\"name=url|token,…\"")
	}
	return []Check{mesh, auth}
}
