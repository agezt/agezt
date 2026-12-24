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
		return Pass(name, "no commands run in the last 24h")
	}
	downgraded := num(res["downgraded"])
	rate, _ := res["downgrade_rate"].(float64)
	if downgraded > 0 && goos == "linux" {
		return Warn(name,
			fmt.Sprintf("%d/%d execution(s) ran with downgraded isolation (%.0f%%) in the last 24h", downgraded, total, rate*100),
			"the host lacks the requested sandbox backend; on Linux build with full-namespace support, or accept the reduced isolation knowingly")
	}
	if breaches := num(res["limit_breaches"]); breaches > 0 {
		return Warn(name, fmt.Sprintf("%d execution(s), %d limit breach(es) in the last 24h", total, breaches),
			"a tool hit a warden resource cap; check `agt warden log --issues`")
	}
	if downgraded > 0 {
		// Nothing to act on: only Linux has isolation to offer.
		return Pass(name, fmt.Sprintf("%d execution(s) in the last 24h, without isolation: this system has none to offer", total))
	}
	return Pass(name, fmt.Sprintf("%d execution(s) in the last 24h, full requested isolation", total))
}

func providerCheckFromStats(res map[string]any) Check {
	const name = "provider routing"
	routed := num(res["routed"])
	fallbacks := num(res["fallbacks"])
	if fallbacks == 0 {
		if routed == 0 {
			return Pass(name, "no model calls in the last 24h")
		}
		return Pass(name, fmt.Sprintf("%d routed call(s) in the last 24h, no fallbacks", routed))
	}
	rate, _ := res["fallback_rate"].(float64)
	detail := fmt.Sprintf("%d/%d routed call(s) fell back to a secondary provider (%.0f%%) in the last 24h", fallbacks, routed, rate*100)
	hint := "the primary provider is failing (bad key, outage, or rate limit); check `agt provider stats`"
	if worst := topFailingProvider(res["fallbacks_by_primary"]); worst != "" {
		hint = fmt.Sprintf("%q is failing most often (bad key, outage, or rate limit); check `agt provider stats`", worst)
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
		return Pass(name, "no API catalog synced (offline/mock, or pre-sync)")
	}
	t, err := time.Parse(time.RFC3339, apiSyncedAt)
	if err != nil || t.Year() <= 1 {
		return Pass(name, "no API catalog synced (offline/mock, or pre-sync)")
	}
	age := now.Sub(t)
	days := int(age.Hours() / 24)
	if age > catalogStaleAfter {
		return Warn(name,
			fmt.Sprintf("API catalog last synced %d day(s) ago — model pricing may be stale", days),
			"refresh with `agt catalog sync` so cost estimates and budget enforcement use current prices")
	}
	return Pass(name, fmt.Sprintf("API catalog synced %d day(s) ago", days))
}

func approvalsCheckFromStats(res map[string]any) Check {
	const name = "approvals (HITL)"
	total := num(res["total"])
	if total == 0 {
		return Pass(name, "no approvals requested in the last 24h")
	}
	timeouts := num(res["timeout"])
	if timeouts > 0 {
		return Warn(name,
			fmt.Sprintf("%d/%d approval(s) expired with no operator response in the last 24h", timeouts, total),
			"HITL requests are going unanswered — runs auto-deny and stall; respond promptly, lengthen "+brand.EnvPrefix+"APPROVAL_TIMEOUT, or change "+brand.EnvPrefix+"APPROVAL_MODE")
	}
	if pending := num(res["pending"]); pending > 0 {
		return Pass(name, fmt.Sprintf("%d resolved, %d awaiting operator", total-pending, pending))
	}
	return Pass(name, fmt.Sprintf("%d approval(s), none timed out", total))
}

func webhookCheckFromStats(res map[string]any) Check {
	const name = "webhooks"
	total := num(res["total"])
	if total == 0 {
		return Pass(name, "no webhook deliveries in the last 24h")
	}
	failed := num(res["failed"])
	if failed == 0 {
		return Pass(name, fmt.Sprintf("%d delivery(ies), all delivered", total))
	}
	rate, _ := res["failure_rate"].(float64)
	detail := fmt.Sprintf("%d/%d webhook delivery(ies) failed (%.0f%%) in the last 24h", failed, total, rate*100)
	hint := "a notification sink is unreachable or erroring; check `agt webhook log --failed`"
	if worst := topFailingWebhook(res["by_url"]); worst != "" {
		hint = fmt.Sprintf("%q is failing; check `agt webhook log --failed`", worst)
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
		return Pass(name, "no runs ended in the last 24h")
	}
	slices.SortFunc(ends, func(a, b runEnd) int { return cmp.Compare(b.seq, a.seq) })
	failed := 0
	for failed < len(ends) && ends[failed].failed {
		failed++
	}
	if failed < min(failuresInRow, len(ends)) {
		return Pass(name, fmt.Sprintf("%d run(s) ended in the last 24h, %d failed after the last success", len(ends), failed))
	}
	return Warn(name, fmt.Sprintf("the last %d run(s) all failed: %s", failed, strutil.Ellipsis(ends[0].err, 300, "…")),
		"see what the error names, often the model provider's key, balance or address; `agt runs` lists the runs")
}

// netguardCheck takes the refusals newest first.
func netguardCheck(blocks []any) Check {
	const name = "netguard"
	n := len(blocks)
	if n == 0 {
		return Pass(name, "no egress blocked in the last 24h")
	}
	target := ""
	if first, _ := blocks[0].(map[string]any); first != nil {
		ip, _ := first["ip"].(string)
		tool, _ := first["tool"].(string)
		switch {
		case ip != "" && tool != "":
			target = tool + "→" + ip
		case ip != "":
			target = ip
		}
	}
	detail := fmt.Sprintf("%d egress connection(s) blocked in the last 24h", n)
	hint := "the guard prevented them — review `agt netguard log` (a host to allowlist, or an SSRF/injection attempt)"
	if target != "" {
		hint = fmt.Sprintf("most recent: %s — review `agt netguard log` (allowlist a host, or an SSRF/injection attempt)", target)
	}
	return Warn(name, detail, hint)
}

func rateLimitCheckFromStats(res map[string]any) Check {
	const name = "ratelimit"
	throttled := num(res["throttled"])
	if throttled <= 0 {
		return Pass(name, "no requests throttled in the last 24h")
	}
	limit := num(res["limit_per_min"])
	worst := num(res["worst_used"])
	detail := fmt.Sprintf("%d request(s) throttled in the last 24h", throttled)
	if limit > 0 {
		detail = fmt.Sprintf("%d request(s) throttled in the last 24h (cap %d/min, peak %d)", throttled, limit, worst)
	}
	hint := "a caller is exceeding its per-minute rate cap; raise the limit or pace the caller (`agt ratelimit log`)"
	return Warn(name, detail, hint)
}

func meshLoopCheck(n int) Check {
	return Warn("mesh-loops",
		fmt.Sprintf("%d mesh delegation loop(s) refused in the last 24h (incoming hop limit exceeded)", n),
		"a peer is delegating back into this node — check the federation topology for a cycle")
}
