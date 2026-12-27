// SPDX-License-Identifier: MIT

package health

import (
	"cmp"
	"fmt"
	"runtime"
	"slices"
	"time"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/internal/strutil"
)

// catalogStaleAfter is how old the price list may get: spending is counted with it.
const catalogStaleAfter = 21 * 24 * time.Hour

func sandboxCheck(res map[string]any) Check { return sandboxCheckFromStats(res, runtime.GOOS) }

func sandboxCheckFromStats(res map[string]any, goos string) Check {
	const name = "sandbox (warden)"
	total := num(res["executions"])
	if total == 0 {
		return Pass(name, "no commands ran in the last 24 hours")
	}
	downgraded := num(res["downgraded"])
	rate, _ := res["downgrade_rate"].(float64)
	if downgraded > 0 && goos == "linux" {
		return Warn(name,
			fmt.Sprintf("%d of %s in the last 24 hours ran less isolated than asked (%.0f%%)", downgraded, count(total, "command"), rate*100),
			"this computer does not offer the isolation that was asked for; allow user namespaces on it, or use Docker")
	}
	if breaches := num(res["limit_breaches"]); breaches > 0 {
		return Warn(name, fmt.Sprintf("%s in the last 24 hours, and %d went over a limit", count(total, "command"), breaches),
			"a command used more time, memory or output than it may; `agt warden log --issues` shows which")
	}
	if downgraded > 0 {
		// Nothing to act on: only Linux has isolation to offer.
		return Pass(name, fmt.Sprintf("%s in the last 24 hours, without isolation: this system has none to offer", count(total, "command")))
	}
	return Pass(name, fmt.Sprintf("%s in the last 24 hours, all as isolated as asked", count(total, "command")))
}

func providerCheckFromStats(res map[string]any) Check {
	const name = "provider routing"
	routed := num(res["routed"])
	fallbacks := num(res["fallbacks"])
	if fallbacks == 0 {
		if routed == 0 {
			return Pass(name, "no model was asked in the last 24 hours")
		}
		return Pass(name, fmt.Sprintf("%s in the last 24 hours, no backup model needed", count(routed, "model call")))
	}
	rate, _ := res["fallback_rate"].(float64)
	detail := fmt.Sprintf("a backup had to answer %d of %s in the last 24 hours (%.0f%%)", fallbacks, count(routed, "model call"), rate*100)
	hint := "the first choice does not answer: a wrong key, an outage or a limit; `agt provider stats` shows more"
	if worst := topFailingProvider(res["fallbacks_by_primary"]); worst != "" {
		hint = fmt.Sprintf("%s fails most often: a wrong key, an outage or a limit; `agt provider stats` shows more", worst)
	}
	return Warn(name, detail, hint)
}

func topFailingProvider(raw any) string {
	m, _ := raw.(map[string]any)
	worst := ""
	worstN := int64(0)
	for name, v := range m {
		n := num(v)
		if n > worstN || (n == worstN && name < worst) {
			worst, worstN = name, n
		}
	}
	return worst
}

func catalogCheckFromSync(apiSyncedAt string, now time.Time) Check {
	const name = "catalog freshness"
	if apiSyncedAt == "" {
		return Pass(name, "the price list that came with AGEZT is used; it was not updated yet")
	}
	t, err := time.Parse(time.RFC3339, apiSyncedAt)
	if err != nil || t.Year() <= 1 {
		return Pass(name, "the price list that came with AGEZT is used; it was not updated yet")
	}
	age := now.Sub(t)
	days := int(age.Hours() / 24)
	if age > catalogStaleAfter {
		return Warn(name,
			fmt.Sprintf("the price list is %s old, so costs may be wrong", count(int64(days), "day")),
			"update it on the Models & Keys page or with `agt catalog sync`: spending is counted with it")
	}
	if days == 0 {
		return Pass(name, "the price list was updated in the last day")
	}
	return Pass(name, fmt.Sprintf("the price list was updated %s ago", count(int64(days), "day")))
}

func approvalsCheckFromStats(res map[string]any) Check {
	const name = "approvals (HITL)"
	total := num(res["total"])
	if total == 0 {
		return Pass(name, "nothing had to be approved in the last 24 hours")
	}
	timeouts := num(res["timeout"])
	if timeouts > 0 {
		return Warn(name,
			fmt.Sprintf("nobody answered %d of %s in the last 24 hours", timeouts, count(total, "request")),
			"a request that nobody answers is denied, and the work stops there; give yourself more time with "+brand.EnvPrefix+"APPROVAL_TIMEOUT, or choose on the Policy page what needs a yes")
	}
	if pending := num(res["pending"]); pending > 0 {
		return Pass(name, fmt.Sprintf("%d answered, %d waiting for you", total-pending, pending))
	}
	return Pass(name, fmt.Sprintf("%s in the last 24 hours, all answered", count(total, "request")))
}

// pluginChecks reports only plugins that are set up and did not start.
func pluginChecks(res map[string]any) []Check {
	var checks []Check
	rows, _ := res["plugins"].([]any)
	for _, raw := range rows {
		row, _ := raw.(map[string]any)
		if why := text(row["error"]); why != "" {
			checks = append(checks, Fail("plugin "+text(row["prefix"]), "it did not start: "+why, "agents do not have its tools; correct it and restart agezt"))
		}
	}
	return checks
}

func webhookCheckFromStats(res map[string]any) Check {
	const name = "webhooks"
	total := num(res["total"])
	if total == 0 {
		return Pass(name, "nothing was sent in the last 24 hours")
	}
	failed := num(res["failed"])
	if failed == 0 {
		return Pass(name, fmt.Sprintf("%s in the last 24 hours, all arrived", count(total, "notice")))
	}
	rate, _ := res["failure_rate"].(float64)
	detail := fmt.Sprintf("%d of %s did not arrive in the last 24 hours (%.0f%%)", failed, count(total, "notice"), rate*100)
	hint := "an address they go to does not answer or refuses them; `agt webhook log --failed` shows which"
	if worst := topFailingWebhook(res["by_url"]); worst != "" {
		hint = fmt.Sprintf("%s fails most often; `agt webhook log --failed` shows why", worst)
	}
	return Warn(name, detail, hint)
}

func topFailingWebhook(raw any) string {
	m, _ := raw.(map[string]any)
	worst := ""
	worstN := int64(0)
	for url, v := range m {
		entry, _ := v.(map[string]any)
		n := num(entry["failed"])
		if n > worstN || (n == worstN && n > 0 && url < worst) {
			worst, worstN = url, n
		}
	}
	if worstN == 0 {
		return ""
	}
	return worst
}

// runEnd is how a run ended.
type runEnd struct {
	seq    int64
	failed bool
	err    string
}

// failuresInRow is how many runs must fail after one another before it is the daemon
// that has a problem, and not the task.
const failuresInRow = 3

// runsCheck looks at the latest runs: one that succeeds clears it.
func runsCheck(ends []runEnd) Check {
	const name = "runs"
	if len(ends) == 0 {
		return Pass(name, "no work ended in the last 24 hours")
	}
	slices.SortFunc(ends, func(a, b runEnd) int { return cmp.Compare(b.seq, a.seq) })
	failed := 0
	for failed < len(ends) && ends[failed].failed {
		failed++
	}
	if failed < min(failuresInRow, len(ends)) {
		detail := count(int64(len(ends)), "run") + " in the last 24 hours"
		if failed > 0 {
			detail += fmt.Sprintf(", and the last %d failed", failed)
		}
		return Pass(name, detail)
	}
	return Warn(name, fmt.Sprintf("%s failed in a row: %s", count(int64(failed), "run"), strutil.Ellipsis(ends[0].err, 300, "…")),
		"see what the error names, often the model provider's key, balance or address; `agt runs` lists the runs")
}

// netguardCheck takes the refusals newest first.
func netguardCheck(blocks []any) Check {
	const name = "netguard"
	n := len(blocks)
	if n == 0 {
		return Pass(name, "nothing was blocked in the last 24 hours")
	}
	target := ""
	if first, _ := blocks[0].(map[string]any); first != nil {
		ip, _ := first["ip"].(string)
		tool, _ := first["tool"].(string)
		switch {
		case ip != "" && tool != "":
			target = tool + " to " + ip
		case ip != "":
			target = ip
		}
	}
	detail := fmt.Sprintf("%s blocked in the last 24 hours", count(int64(n), "connection"))
	hint := "either you want to allow this address, or a page tried to lead an agent into your network; `agt netguard log` lists them"
	if target != "" {
		hint = fmt.Sprintf("the last one was %s: either you want to allow this address, or a page tried to lead an agent into your network; `agt netguard log` lists them", target)
	}
	return Warn(name, detail, hint)
}

func rateLimitCheckFromStats(res map[string]any) Check {
	const name = "ratelimit"
	throttled := num(res["throttled"])
	if throttled <= 0 {
		return Pass(name, "no caller was slowed down in the last 24 hours")
	}
	limit := num(res["limit_per_min"])
	worst := num(res["worst_used"])
	detail := count(throttled, "request") + " refused in the last 24 hours for coming too fast"
	if limit > 0 {
		detail += fmt.Sprintf(" (%d a minute are allowed, %d came)", limit, worst)
	}
	hint := "slow the caller down or raise its limit; `agt ratelimit log` shows who it was"
	return Warn(name, detail, hint)
}

func meshLoopCheck(n int) Check {
	return Warn("mesh-loops",
		fmt.Sprintf("work was handed round in a circle and stopped %s in the last 24 hours", count(int64(n), "time")),
		"another computer hands work back to this one; see which computers may hand work to each other")
}
