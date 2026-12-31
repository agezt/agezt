// SPDX-License-Identifier: MIT

package health

import (
	"fmt"
	"path/filepath"
	"sort"
	"strings"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/internal/strutil"
	"github.com/agezt/agezt/kernel/meshctx"
	"github.com/agezt/agezt/kernel/planner"
	"github.com/agezt/agezt/kernel/platform/filestore"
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
		return Warn(name, "none: agents can only talk", "check AGEZT_TOOLS and the plugins")
	}
	return Pass(name, count(n, "tool")+" to work with")
}

// checkBrowser says that agents have no browser although the owner switched it on: the
// daemon tells it only when it starts, where nobody looks.
func checkBrowser(tools map[string]any) Check {
	const name = "browser"
	for _, row := range list(tools["tools"]) {
		if t, _ := row.(map[string]any); text(t["name"]) == "browser.action" {
			return Pass(name, "agents can use one")
		}
	}
	return Warn(name, "switched on, but none was found on this computer, so agents have none",
		"install Chrome or Edge, or give the path of a browser in AGEZT_BROWSER_PATH; then restart AGEZT")
}

func checkHalt(status map[string]any) Check {
	const name = "halt state"
	if halted, _ := status["halted"].(bool); halted {
		return Warn(name, "everything is stopped", fmt.Sprintf("start work again in the console or with `%s resume`", brand.CLI))
	}
	return Pass(name, "running")
}

func checkModelReadiness(status map[string]any, warningsOf func(string) ([]string, bool)) Check {
	const name = "model readiness"
	model, _ := status["model"].(string)
	if model == "" || model == "mock" {
		return Pass(name, "no default model is set")
	}
	warnings, known := warningsOf(model)
	if !known {
		return Pass(name, fmt.Sprintf("%s, which is not in the model list, so what it can do is not known", model))
	}
	if len(warnings) > 0 {
		return Warn(name, fmt.Sprintf("%s: %s", model, strings.Join(warnings, "; ")),
			"choose a default model that can use tools (AGEZT_MODEL)")
	}
	return Pass(name, model+", which can use tools")
}

func checkExposure(status map[string]any) Check {
	const name = "network exposure"
	var exposed, wrong, hints []string
	for _, raw := range list(status["http_servers"]) {
		m, _ := raw.(map[string]any)
		if lb, _ := m["loopback"].(bool); !lb {
			exposed = append(exposed, fmt.Sprintf("%s (%s)", text(m["name"]), text(m["addr"])))
		}
	}
	if len(exposed) > 0 {
		wrong = append(wrong, "other computers can reach "+strings.Join(exposed, ", "))
		hints = append(hints, "whoever gets the token or password can give your agents orders; listen on 127.0.0.1 and put an HTTPS proxy in front, or close the port in the firewall")
	}
	tun, _ := status["tunnel"].(map[string]any)
	url, problem := text(tun["url"]), text(tun["problem"])
	open, _ := tun["no_password"].(bool)
	fine := "only programs on this computer can reach AGEZT"
	switch {
	case problem != "":
		wrong = append(wrong, "the tunnel does not work: "+problem)
		hints = append(hints, "look at Tunnel / External Access in the settings, or empty it there if you do not need it")
	case url != "" && open:
		wrong = append(wrong, "the console can be reached at "+url+" and has no password")
		hints = append(hints, "set one with `agt web password set`")
	case url != "":
		fine = "AGEZT can be reached at " + url + ", through the tunnel"
	case tun != nil:
		fine = "a tunnel is open, but its program does not say at which address"
	}
	if len(wrong) > 0 {
		return Warn(name, strings.Join(wrong, "; "), strings.Join(hints, "; "))
	}
	return Pass(name, fine)
}

func budgetCheckFromBudget(res map[string]any) Check {
	const name = "budget"
	spent := num(res["spent_mc"])
	ceiling := num(res["ceiling_mc"])
	if ceiling <= 0 {
		return Pass(name, fmt.Sprintf("%s spent today (no daily limit)", usd(spent)))
	}
	used := float64(spent) / float64(ceiling) * 100
	detail := fmt.Sprintf("%s of %s spent today (%.0f%%)", usd(spent), usd(ceiling), used)
	switch {
	case spent >= ceiling:
		return Warn(name, detail+": the daily limit is reached",
			"new work waits until midnight UTC, or until you raise the limit")
	case used >= budgetWarnPct:
		return Warn(name, detail+": close to the daily limit",
			"at the limit all work stops until midnight UTC; raise it if today needs more")
	default:
		return Pass(name, detail)
	}
}

// usd writes an amount with two decimals, or four where they say something.
func usd(mc int64) string { return strings.TrimSuffix(planner.FormatUSD(mc), "00") }

func diskCheckFromStats(res map[string]any) Check {
	const name = "disk"
	journal := num(res["journal_bytes"])
	avail, _ := res["disk_available"].(bool)
	if !avail {
		return Pass(name, fmt.Sprintf("the journal takes %s; free space is not known", strutil.Bytes(journal)))
	}
	free := num(res["disk_free_bytes"])
	pct, _ := res["disk_free_pct"].(float64)
	detail := fmt.Sprintf("%.0f%% of the disk is free (%s); the journal takes %s", pct, strutil.Bytes(free), strutil.Bytes(journal))
	if pct < diskCritPct {
		return Fail(name, detail,
			"soon nothing can be written and AGEZT stops working; free some space now, or make a copy with `agt backup` and move to a larger disk")
	}
	if pct < DiskWarnPct {
		return Warn(name, detail,
			"free some space or plan a larger disk: the journal only grows; `agt journal stats` shows what fills it")
	}
	return Pass(name, detail)
}

func checkCredentials(status map[string]any) Check {
	const name = "aws creds"
	chain, _ := status["cred_chain"].(string)
	if chain == "" {
		return Pass(name, "looked for in the vault, the environment, ~/.aws and the machine itself, in this order")
	}
	places := []string{"the vault", "the environment"}
	keyless := false
	for _, layer := range strings.Split(strings.TrimPrefix(chain, "AWS chain: "), " → ") {
		what, value, ok := strings.Cut(layer, "=")
		if !ok {
			continue
		}
		words := map[string]string{"web_identity": "the web identity", "assume_role": "the role", "sso": "single sign-on"}[what]
		if words == "" {
			words = what
		}
		value, unusable := strings.CutSuffix(value, "(no-config)")
		if unusable {
			value += " (not set up in ~/.aws/config)"
		}
		keyless = keyless || !unusable
		places = append(places, words+" "+value)
	}
	detail := "looked for in this order: " + strings.Join(append(places, "~/.aws", "the machine itself"), ", ")
	if keyless {
		detail += "; it can sign in without a stored key"
	}
	return Pass(name, detail)
}

func checkChannels(status, list map[string]any) Check {
	const name = "channels"
	if down := notWorking(list); len(down) > 0 {
		return Warn(name, fmt.Sprintf("not working: %s", strings.Join(down, "; ")),
			"if the password or an address is wrong, correct it on the console's Channels page and restart the daemon; `"+brand.CLI+" channel list` shows the state now")
	}
	chans, _ := status["channels"].([]any)
	if len(chans) == 0 {
		return Pass(name, "none is set up")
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
			"messages are refused until a secret is set: "+strings.Join(halfConfigured, ", "),
			"add the secret or public key of the service (AGEZT_SLACK_SIGNING_SECRET, AGEZT_DISCORD_PUBLIC_KEY), or remove the address if the channel should only send")
	}
	return Pass(name, fmt.Sprintf("%d set up, %d of them can be written to", len(chans), inbound))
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
			out = append(out, who+": "+problem)
		}
	}
	return out
}

func checkMeshHopLimit() Check {
	eff, raw, valid := meshctx.MaxHopsConfig()
	if valid {
		return Pass("mesh-hops", fmt.Sprintf("work may be handed on %s (AGEZT_MESH_MAX_HOPS)", count(int64(eff), "time")))
	}
	return Warn("mesh-hops",
		fmt.Sprintf("AGEZT_MESH_MAX_HOPS=%q cannot be used; %d is used instead", raw, eff),
		fmt.Sprintf("set a whole number from 1 to %d", meshctx.MaxConfigurableHops))
}

// meshChecks reads the node registry: the peers, and whether they answer.
func meshChecks(res map[string]any) []Check {
	if problem := text(res["error"]); problem != "" {
		return []Check{Warn("mesh", "AGEZT_PEERS cannot be read: "+problem, "write it as AGEZT_PEERS=\"name=url|token,…\"")}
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
		return []Check{Pass("mesh", "this is the only computer")}
	}
	sort.Strings(names)
	mesh := Pass("mesh", "all answer: "+strings.Join(names, ", "))
	if len(down) > 0 {
		sort.Strings(down)
		mesh = Warn("mesh", fmt.Sprintf("%d of %d do not answer: %s", len(down), len(names), strings.Join(down, ", ")),
			fmt.Sprintf("see that AGEZT runs there and that the address and token are right; `%s peers` shows more", brand.CLI))
	}
	auth := Pass("mesh-auth", "all of them have a token")
	if len(open) > 0 {
		sort.Strings(open)
		auth = Warn("mesh-auth", fmt.Sprintf("%d of %d have no token, so they are asked without one: %s", len(open), len(names), strings.Join(open, ", ")),
			"add one: AGEZT_PEERS=\"name=url|token,…\"")
	}
	return []Check{mesh, auth}
}

// damagedFilesCheck names the files that could not be read and were given another name, so
// that AGEZT could start. It is told once when that happens, where nobody looks.
func damagedFilesCheck(home string) []Check {
	var found []string
	for _, pattern := range []string{"*", filepath.Join("*", "*"), filepath.Join("tenants", "*", "*"), filepath.Join("tenants", "*", "*", "*")} {
		files, _ := filepath.Glob(filepath.Join(home, pattern+filestore.DamagedMarker+"*"))
		for _, f := range files {
			if rel, err := filepath.Rel(home, f); err == nil {
				found = append(found, filepath.ToSlash(rel))
			}
		}
	}
	if len(found) == 0 {
		return nil
	}
	return []Check{Warn("damaged files", "could not be read and were set aside; what they hold is missing: "+strings.Join(found, ", "),
		"a backup may hold a good one. Once you moved these files out of "+home+" this line goes away")}
}
