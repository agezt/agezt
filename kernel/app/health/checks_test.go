// SPDX-License-Identifier: MIT

package health

import (
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/guardianapi"
)

func TestAPluginThatDidNotStartIsNamed(t *testing.T) {
	got := pluginChecks(map[string]any{"plugins": []any{
		map[string]any{"prefix": "good"},
		map[string]any{"prefix": "bad", "error": "wrong pin"},
	}})
	if len(got) != 1 || got[0].Name != "plugin bad" || got[0].Status == Pass("", "").Status || !strings.Contains(got[0].Detail, "wrong pin") {
		t.Fatalf("%+v", got)
	}
}

func TestAgentHealthCheckFromScan(t *testing.T) {
	c := agentHealthCheckFromScan(map[string]any{"degraded_agents": []any{}})
	if c.Status != StatusOK {
		t.Fatalf("empty degraded list should be OK, got %+v", c)
	}
	c = agentHealthCheckFromScan(map[string]any{
		"degraded_agents": []any{
			map[string]any{
				"slug": "worker", "failures": float64(3), "threshold": float64(2),
				"doctor_agent": "guardian-health", "self_repair_enabled": true,
			},
		},
	})
	if c.Status != StatusWarn {
		t.Fatalf("degraded agent should warn, got %+v", c)
	}
	if !strings.Contains(c.Detail, "worker") || !strings.Contains(c.Hint, "guardian-health") || !strings.Contains(c.Hint, "repair itself") {
		t.Fatalf("agent health warning missing detail/hint: %+v", c)
	}

	c = agentHealthCheckFromScan(map[string]any{
		"degraded_agents": []any{},
		"misconfigured_agents": []any{
			map[string]any{
				"slug": "worker", "issues": []any{"parent_agent: lead is paused"},
				"doctor_agent": "guardian-doctor", "self_repair_enabled": true,
			},
		},
	})
	if c.Status != StatusWarn {
		t.Fatalf("misconfigured agent should warn, got %+v", c)
	}
	if !strings.Contains(c.Detail, "worker") || !strings.Contains(c.Detail, "parent_agent: lead is paused") ||
		!strings.Contains(c.Hint, "agent show worker") || !strings.Contains(c.Hint, "guardian-doctor") {
		t.Fatalf("misconfigured warning missing detail/hint: %+v", c)
	}
}

func TestCheckModelReadiness(t *testing.T) {
	warnings := func(model string) ([]string, bool) {
		switch model {
		case "large":
			return nil, true
		case "mini":
			return []string{"model does not advertise tool-use"}, true
		}
		return nil, false
	}
	for model, want := range map[string]Status{"large": StatusOK, "mini": StatusWarn, "ghost": StatusOK, "": StatusOK, "mock": StatusOK} {
		c := checkModelReadiness(map[string]any{"model": model}, warnings)
		if c.Status != want || want == StatusWarn && (!strings.Contains(c.Detail, "tool-use") || c.Hint == "") {
			t.Errorf("model %q = %+v, want %s", model, c, want)
		}
	}
}

// TestSandboxCheckFromStats — the doctor's sandbox verdict: WARN on downgraded
// isolation or limit breaches, OK on full isolation / no executions (M98).
func sandboxLinux(res map[string]any) Check { return sandboxCheckFromStats(res, "linux") }

func TestSandboxCheckFromStats(t *testing.T) {
	// Downgraded → WARN.
	w := sandboxLinux(map[string]any{
		"executions": float64(3), "downgraded": float64(2), "downgrade_rate": 0.667,
	})
	if w.Status != StatusWarn {
		t.Errorf("downgraded: status = %v want WARN", w.Status)
	}
	// Limit breach (no downgrade) → WARN.
	lb := sandboxLinux(map[string]any{
		"executions": float64(2), "downgraded": float64(0), "limit_breaches": float64(1),
	})
	if lb.Status != StatusWarn {
		t.Errorf("limit breach: status = %v want WARN", lb.Status)
	}
	// Full isolation → OK.
	good := sandboxLinux(map[string]any{
		"executions": float64(5), "downgraded": float64(0),
	})
	if good.Status != StatusOK {
		t.Errorf("full isolation: status = %v want OK", good.Status)
	}
	// No executions → OK.
	// Nothing to act on where the system has no isolation at all.
	other := sandboxCheckFromStats(map[string]any{"executions": float64(3), "downgraded": float64(3)}, "windows")
	if other.Status != StatusOK || !strings.Contains(other.Detail, "without isolation") {
		t.Errorf("windows = %+v, want OK that says so", other)
	}
	none := sandboxLinux(map[string]any{"executions": float64(0)})
	if none.Status != StatusOK {
		t.Errorf("no execs: status = %v want OK", none.Status)
	}
}

func TestProviderCheckFromStats(t *testing.T) {
	// Fallbacks present → WARN, hint names the worst primary.
	w := providerCheckFromStats(map[string]any{
		"routed": float64(10), "fallbacks": float64(3), "fallback_rate": 0.3,
		"fallbacks_by_primary": map[string]any{"openai": float64(2), "anthropic": float64(1)},
	})
	if w.Status != StatusWarn {
		t.Fatalf("fallbacks: status = %v want WARN", w.Status)
	}
	if !strings.Contains(w.Hint, "openai") {
		t.Errorf("hint = %q want to name the worst provider openai", w.Hint)
	}
	// No fallbacks → OK.
	good := providerCheckFromStats(map[string]any{
		"routed": float64(8), "fallbacks": float64(0),
	})
	if good.Status != StatusOK {
		t.Errorf("no fallbacks: status = %v want OK", good.Status)
	}
	// No routing yet → OK.
	none := providerCheckFromStats(map[string]any{"routed": float64(0)})
	if none.Status != StatusOK {
		t.Errorf("no routing: status = %v want OK", none.Status)
	}
}

func TestApprovalsCheckFromStats(t *testing.T) {
	// Timeouts present → WARN.
	w := approvalsCheckFromStats(map[string]any{
		"total": float64(5), "timeout": float64(2), "pending": float64(0),
	})
	if w.Status != StatusWarn {
		t.Errorf("timeouts: status = %v want WARN", w.Status)
	}
	// Some pending, no timeouts → OK (in-flight is normal).
	p := approvalsCheckFromStats(map[string]any{
		"total": float64(3), "timeout": float64(0), "pending": float64(1),
	})
	if p.Status != StatusOK {
		t.Errorf("pending: status = %v want OK", p.Status)
	}
	// All resolved, none timed out → OK.
	good := approvalsCheckFromStats(map[string]any{
		"total": float64(4), "timeout": float64(0), "pending": float64(0),
	})
	if good.Status != StatusOK {
		t.Errorf("resolved: status = %v want OK", good.Status)
	}
	// No approvals yet → OK.
	none := approvalsCheckFromStats(map[string]any{"total": float64(0)})
	if none.Status != StatusOK {
		t.Errorf("no approvals: status = %v want OK", none.Status)
	}
}

func TestTopFailingProvider(t *testing.T) {
	got := topFailingProvider(map[string]any{"a": float64(1), "b": float64(5), "c": float64(2)})
	if got != "b" {
		t.Errorf("topFailingProvider = %q want b", got)
	}
	if topFailingProvider(map[string]any{}) != "" {
		t.Errorf("empty map should yield \"\"")
	}
	if topFailingProvider(nil) != "" {
		t.Errorf("nil should yield \"\"")
	}
}

func TestWebhookCheckFromStats(t *testing.T) {
	// Failures present → WARN, hint names the worst sink.
	w := webhookCheckFromStats(map[string]any{
		"total": float64(10), "delivered": float64(7), "failed": float64(3), "failure_rate": 0.3,
		"by_url": map[string]any{
			"https://a.example/hook": map[string]any{"delivered": float64(5), "failed": float64(1)},
			"https://b.example/hook": map[string]any{"delivered": float64(2), "failed": float64(2)},
		},
	})
	if w.Status != StatusWarn {
		t.Fatalf("failures: status = %v want WARN", w.Status)
	}
	if !strings.Contains(w.Hint, "b.example") {
		t.Errorf("hint = %q want to name the worst sink b.example", w.Hint)
	}
	// All delivered → OK.
	good := webhookCheckFromStats(map[string]any{
		"total": float64(8), "delivered": float64(8), "failed": float64(0),
	})
	if good.Status != StatusOK {
		t.Errorf("all delivered: status = %v want OK", good.Status)
	}
	// No deliveries yet → OK.
	none := webhookCheckFromStats(map[string]any{"total": float64(0)})
	if none.Status != StatusOK {
		t.Errorf("no deliveries: status = %v want OK", none.Status)
	}
}

func TestSchedulesCheckFromList(t *testing.T) {
	mk := func(rows ...map[string]any) map[string]any {
		arr := make([]any, len(rows))
		for i, r := range rows {
			arr[i] = r
		}
		return map[string]any{"schedules": arr, "count": float64(len(rows))}
	}

	// No schedules → OK.
	statusWithResident := map[string]any{"schedules": map[string]any{"resident": true}}

	if c := schedulesCheckFromList(map[string]any{"schedules": []any{}}, statusWithResident); c.Status != StatusOK {
		t.Errorf("no schedules: status = %v want OK", c.Status)
	}

	// An enabled schedule whose last firing failed → WARN, hint names it.
	w := schedulesCheckFromList(mk(
		map[string]any{"id": "morning", "enabled": true, "last_status": "completed", "last_fired_unix_ms": float64(100)},
		map[string]any{"id": "nightly", "enabled": true, "last_status": "failed", "last_fired_unix_ms": float64(200)},
	), statusWithResident)
	if w.Status != StatusWarn {
		t.Fatalf("a failed firing: status = %v want WARN", w.Status)
	}
	if !strings.Contains(w.Hint, "nightly") {
		t.Errorf("hint = %q want to name the failed schedule nightly", w.Hint)
	}

	// "abandoned" counts as a failure too; the most-recent failure wins the hint.
	w2 := schedulesCheckFromList(mk(
		map[string]any{"id": "old", "enabled": true, "last_status": "abandoned", "last_fired_unix_ms": float64(10)},
		map[string]any{"id": "new", "enabled": true, "last_status": "failed", "last_fired_unix_ms": float64(99)},
	), statusWithResident)
	if w2.Status != StatusWarn || !strings.Contains(w2.Hint, "new") {
		t.Errorf("abandoned+failed: status=%v hint=%q want WARN naming 'new'", w2.Status, w2.Hint)
	}

	// A DISABLED schedule with a past failure is ignored (operator turned it off).
	dis := schedulesCheckFromList(mk(
		map[string]any{"id": "off", "enabled": false, "last_status": "failed", "last_fired_unix_ms": float64(5)},
	), statusWithResident)
	if dis.Status != StatusOK {
		t.Errorf("disabled failed schedule: status = %v want OK", dis.Status)
	}

	// Enabled, healthy last firing → OK.
	good := schedulesCheckFromList(mk(
		map[string]any{"id": "ok1", "enabled": true, "last_status": "completed", "last_fired_unix_ms": float64(1)},
	), statusWithResident)
	if good.Status != StatusOK {
		t.Errorf("healthy: status = %v want OK", good.Status)
	}

	noisy := schedulesCheckFromList(mk(
		map[string]any{"id": "guardian-fast", "enabled": true, "last_status": "completed", "last_fired_unix_ms": float64(1), "frequency_warning": "system agent schedule is more frequent than the guardian quiet window"},
	), statusWithResident)
	if noisy.Status != StatusWarn {
		t.Fatalf("frequency warning: status=%v want WARN", noisy.Status)
	}
	if !strings.Contains(noisy.Detail, "more often than needed: 1 of ") || !strings.Contains(noisy.Hint, "guardian-fast") {
		t.Errorf("frequency warning detail=%q hint=%q", noisy.Detail, noisy.Hint)
	}

	blocked := schedulesCheckFromList(mk(
		map[string]any{"id": "stale-flow", "enabled": true, "last_status": "completed", "target_status": "blocked", "target_error": "unknown workflow: stale"},
	), statusWithResident)
	if blocked.Status != StatusWarn {
		t.Fatalf("blocked target: status=%v want WARN", blocked.Status)
	}
	if !strings.Contains(blocked.Detail, "cannot start") || !strings.Contains(blocked.Hint, "stale-flow") {
		t.Errorf("blocked target detail=%q hint=%q", blocked.Detail, blocked.Hint)
	}

	disabledNoisy := schedulesCheckFromList(mk(
		map[string]any{"id": "off-fast", "enabled": false, "frequency_warning": "agent wake schedule is very frequent"},
	), statusWithResident)
	if disabledNoisy.Status != StatusOK {
		t.Errorf("disabled frequency warning: status=%v want OK", disabledNoisy.Status)
	}
	if got := scheduleAttentionIDs(mk(
		map[string]any{"id": "guardian-fast", "enabled": true, "frequency_warning": "system agent schedule is more frequent than the guardian quiet window"},
		map[string]any{"id": "stale-flow", "enabled": true, "target_status": "blocked", "target_error": "unknown workflow: stale"},
		map[string]any{"id": "off-fast", "enabled": false, "frequency_warning": "agent wake schedule is very frequent"},
		map[string]any{"id": "off-stale", "enabled": false, "target_status": "blocked", "target_error": "unknown tool: stale"},
		map[string]any{"id": "healthy", "enabled": true},
	)); !reflect.DeepEqual(got, []string{"guardian-fast", "stale-flow"}) {
		t.Fatalf("scheduleAttentionIDs = %v, want [guardian-fast stale-flow]", got)
	}

	residentMissing := schedulesCheckFromList(mk(
		map[string]any{"id": "armed", "enabled": true, "last_status": "completed", "last_fired_unix_ms": float64(1)},
	), map[string]any{"schedules": map[string]any{"resident": false}})
	if residentMissing.Status != StatusWarn {
		t.Fatalf("resident missing: status=%v want WARN", residentMissing.Status)
	}
	if !strings.Contains(residentMissing.Detail, "the clock that starts them does not run") {
		t.Errorf("resident missing detail = %q", residentMissing.Detail)
	}

	// Enabled but never fired (no last_status) → healthy-by-default OK.
	pending := schedulesCheckFromList(mk(
		map[string]any{"id": "fresh", "enabled": true},
	), statusWithResident)
	if pending.Status != StatusOK {
		t.Errorf("never-fired: status = %v want OK", pending.Status)
	}
}

func TestStandingCheckFromList(t *testing.T) {
	mk := func(rows ...map[string]any) map[string]any {
		arr := make([]any, 0, len(rows))
		for _, r := range rows {
			arr = append(arr, r)
		}
		return map[string]any{"orders": arr}
	}

	none := standingCheckFromList(mk())
	if none.Status != StatusOK || !strings.Contains(none.Detail, "no standing orders") {
		t.Fatalf("empty standing check = %v %q, want OK/no standing orders", none.Status, none.Detail)
	}

	good := standingCheckFromList(mk(
		map[string]any{"id": "ops-ready", "enabled": true, "target_status": "ready"},
	))
	if good.Status != StatusOK {
		t.Fatalf("ready standing check = %v, want OK", good.Status)
	}

	noisy := standingCheckFromList(mk(
		map[string]any{"id": "ops-fast", "enabled": true, "frequency_warning": "event cooldown is below the default 15m guard"},
	))
	if noisy.Status != StatusWarn {
		t.Fatalf("frequency warning: status=%v want WARN", noisy.Status)
	}
	if !strings.Contains(noisy.Detail, "more often than needed: 1 of ") || !strings.Contains(noisy.Hint, "ops-fast") {
		t.Errorf("frequency warning detail=%q hint=%q", noisy.Detail, noisy.Hint)
	}

	blocked := standingCheckFromList(mk(
		map[string]any{"id": "ops-dead", "enabled": true, "target_status": "blocked", "target_error": "standing agent ops is retired"},
	))
	if blocked.Status != StatusWarn {
		t.Fatalf("blocked target: status=%v want WARN", blocked.Status)
	}
	if !strings.Contains(blocked.Detail, "cannot start") || !strings.Contains(blocked.Hint, "ops-dead") {
		t.Errorf("blocked target detail=%q hint=%q", blocked.Detail, blocked.Hint)
	}

	disabledNoisy := standingCheckFromList(mk(
		map[string]any{"id": "off-fast", "enabled": false, "frequency_warning": "event cooldown is below the default 15m guard"},
	))
	if disabledNoisy.Status != StatusOK {
		t.Errorf("disabled frequency warning: status=%v want OK", disabledNoisy.Status)
	}
	if got := standingAttentionIDs(mk(
		map[string]any{"id": "ops-fast", "enabled": true, "frequency_warning": "event cooldown is below the default 15m guard"},
		map[string]any{"id": "ops-dead", "enabled": true, "target_status": "blocked", "target_error": "standing agent ops is retired"},
		map[string]any{"id": "off-fast", "enabled": false, "frequency_warning": "event cooldown is below the default 15m guard"},
		map[string]any{"id": "healthy", "enabled": true},
	)); !reflect.DeepEqual(got, []string{"ops-fast", "ops-dead"}) {
		t.Fatalf("standingAttentionIDs = %v, want [ops-fast ops-dead]", got)
	}
}

func TestGuardianNoiseCheckFromList(t *testing.T) {
	mk := func(rows ...map[string]any) map[string]any {
		arr := make([]any, 0, len(rows))
		for _, r := range rows {
			arr = append(arr, r)
		}
		return map[string]any{"profiles": arr}
	}

	none := guardianNoiseCheckFromList(mk())
	if none.Status != StatusOK || !strings.Contains(none.Detail, "no guardian is at work") {
		t.Fatalf("empty guardian noise = %v %q, want OK/no guardian at work", none.Status, none.Detail)
	}

	quiet := guardianNoiseCheckFromList(mk(map[string]any{
		"slug":          "guardian-health",
		"system":        true,
		"memory_scope":  "system/guardian-health",
		"max_cost_mc":   float64(guardianapi.MaxCostMc),
		"max_daily_mc":  float64(guardianapi.MaxCostMc),
		"trust_ceiling": "L2",
		"tool_deny":     []any{"memory"},
		"noise_policy": map[string]any{
			"silent_on_success":       true,
			"disable_memory_writes":   true,
			"min_notify_severity":     "warning",
			"min_notify_interval_sec": float64(8 * 3600),
		},
	}))
	if quiet.Status != StatusOK || !strings.Contains(quiet.Detail, "none of them noisy") {
		t.Fatalf("quiet guardian noise = %v %q, want OK/quiet", quiet.Status, quiet.Detail)
	}

	noisy := guardianNoiseCheckFromList(mk(
		map[string]any{
			"slug":          "guardian-fast",
			"system":        true,
			"memory_scope":  "shared",
			"max_cost_mc":   float64(0),
			"max_daily_mc":  float64(20_000_000_000),
			"trust_ceiling": "L4",
			"noise_policy": map[string]any{
				"min_notify_severity":     "info",
				"min_notify_interval_sec": float64(60),
			},
		},
		map[string]any{"slug": "guardian-old", "system": true, "retired": true},
	))
	if noisy.Status != StatusWarn {
		t.Fatalf("noisy guardian noise = %v, want WARN", noisy.Status)
	}
	for _, want := range []string{"guardian-fast", "writes to the memory", "tells you small things", "no small limit for a day", "may act without asking", "shares its memory"} {
		if !strings.Contains(noisy.Detail, want) {
			t.Fatalf("noisy guardian detail %q missing %q", noisy.Detail, want)
		}
	}
	if !strings.Contains(noisy.Hint, "doctor --repair") {
		t.Fatalf("noisy guardian hint = %q, want doctor --repair", noisy.Hint)
	}
}

func TestGuardianQuietPatch(t *testing.T) {
	got := guardianQuietPatch(map[string]any{
		"slug":          "guardian-fast",
		"trust_ceiling": "L4",
		"tool_allow":    []any{"memory", "notify"},
		"tool_deny":     []any{"notify"},
		"noise_policy": map[string]any{
			"min_notify_severity":     "info",
			"min_notify_interval_sec": float64(60),
		},
	})
	if got["ref"] != "guardian-fast" || got["memory_scope"] != "system/guardian-fast" ||
		got["max_cost_mc"] != guardianapi.MaxCostMc || got["max_daily_mc"] != guardianapi.MaxDailyMc ||
		got["trust_ceiling"] != "L2" {
		t.Fatalf("quiet patch core fields wrong: %v", got)
	}
	allow, _ := got["tool_allow"].([]any)
	if !reflect.DeepEqual(allow, []any{"notify"}) {
		t.Fatalf("quiet patch allow = %v, want notify only", allow)
	}
	deny, _ := got["tool_deny"].([]any)
	if !reflect.DeepEqual(deny, []any{"notify", "memory"}) {
		t.Fatalf("quiet patch deny = %v, want notify+memory", deny)
	}
	noise, _ := got["noise_policy"].(map[string]any)
	if noise["silent_on_success"] != true || noise["disable_memory_writes"] != true ||
		noise["min_notify_severity"] != "warning" || num(noise["min_notify_interval_sec"]) != guardianNotifyCooldownSec {
		t.Fatalf("quiet patch noise wrong: %v", noise)
	}
}

func TestNetguardCheckFromLog(t *testing.T) {
	// No blocks → OK.
	if c := netguardCheck([]any{}); c.Status != StatusOK {
		t.Errorf("no blocks: status = %v want OK", c.Status)
	}
	// Missing key → OK (best-effort).
	if c := netguardCheck(nil); c.Status != StatusOK {
		t.Errorf("missing blocks: status = %v want OK", c.Status)
	}

	// Blocks present → WARN; hint names the most recent target (newest-first).
	w := netguardCheck([]any{
		map[string]any{"ts_unix_ms": float64(200), "ip": "169.254.169.254", "tool": "http", "reason": "link-local"},
		map[string]any{"ts_unix_ms": float64(100), "ip": "10.0.0.5", "tool": "browser.read", "reason": "private"},
	})
	if w.Status != StatusWarn {
		t.Fatalf("blocks present: status = %v want WARN", w.Status)
	}
	if !strings.Contains(w.Detail, "2 connections") {
		t.Errorf("detail = %q want to mention the count", w.Detail)
	}
	if !strings.Contains(w.Hint, "http to 169.254.169.254") {
		t.Errorf("hint = %q want to name the most recent target", w.Hint)
	}

	// A block with no tool still names the ip.
	w2 := netguardCheck([]any{map[string]any{"ip": "172.16.0.1"}})
	if w2.Status != StatusWarn || !strings.Contains(w2.Hint, "172.16.0.1") {
		t.Errorf("ip-only: status=%v hint=%q want WARN naming the ip", w2.Status, w2.Hint)
	}
}

func TestRateLimitCheckFromStats(t *testing.T) {
	// No throttling → OK.
	if c := rateLimitCheckFromStats(map[string]any{"throttled": float64(0)}); c.Status != StatusOK {
		t.Errorf("no throttle: status = %v want OK", c.Status)
	}
	// Missing key → OK (best-effort).
	if c := rateLimitCheckFromStats(map[string]any{}); c.Status != StatusOK {
		t.Errorf("missing throttled: status = %v want OK", c.Status)
	}

	// Throttling with cap/peak → WARN; detail carries the numbers.
	w := rateLimitCheckFromStats(map[string]any{
		"throttled": float64(12), "limit_per_min": float64(60), "worst_used": float64(75),
	})
	if w.Status != StatusWarn {
		t.Fatalf("throttled: status = %v want WARN", w.Status)
	}
	if !strings.Contains(w.Detail, "12 requests") || !strings.Contains(w.Detail, "60 a minute") || !strings.Contains(w.Detail, "75 came") {
		t.Errorf("detail = %q want count+cap+peak", w.Detail)
	}

	// Throttling without a recorded cap → WARN, simpler detail.
	w2 := rateLimitCheckFromStats(map[string]any{"throttled": float64(3)})
	if w2.Status != StatusWarn || strings.Contains(w2.Detail, "a minute") {
		t.Errorf("no-cap throttle: status=%v detail=%q want WARN without a cap clause", w2.Status, w2.Detail)
	}
}

func TestTopFailingWebhook(t *testing.T) {
	got := topFailingWebhook(map[string]any{
		"u1": map[string]any{"delivered": float64(3), "failed": float64(1)},
		"u2": map[string]any{"delivered": float64(0), "failed": float64(4)},
		"u3": map[string]any{"delivered": float64(9), "failed": float64(2)},
	})
	if got != "u2" {
		t.Errorf("topFailingWebhook = %q want u2", got)
	}
	// All-zero failures → "" (no sink to blame).
	if z := topFailingWebhook(map[string]any{
		"u1": map[string]any{"delivered": float64(3), "failed": float64(0)},
	}); z != "" {
		t.Errorf("no failures should yield \"\", got %q", z)
	}
	if topFailingWebhook(nil) != "" {
		t.Errorf("nil should yield \"\"")
	}
}

func TestCheckExposure(t *testing.T) {
	mk := func(servers ...map[string]any) map[string]any {
		arr := make([]any, len(servers))
		for i, s := range servers {
			arr[i] = s
		}
		return map[string]any{"http_servers": arr}
	}

	// A non-loopback server → WARN, naming it.
	w := checkExposure(mk(
		map[string]any{"name": "rest api", "addr": "0.0.0.0:8800", "loopback": false},
		map[string]any{"name": "web ui", "addr": "127.0.0.1:8787", "loopback": true},
	))
	if w.Status != StatusWarn {
		t.Errorf("exposed: status = %v want WARN", w.Status)
	}
	if !strings.Contains(w.Detail, "rest api") || strings.Contains(w.Detail, "web ui") {
		t.Errorf("detail should name only the exposed server: %q", w.Detail)
	}

	// All loopback → OK.
	good := checkExposure(mk(
		map[string]any{"name": "rest api", "addr": "127.0.0.1:8800", "loopback": true},
	))
	if good.Status != StatusOK {
		t.Errorf("all-loopback: status = %v want OK", good.Status)
	}

	// No HTTP servers → OK.
	if none := checkExposure(map[string]any{}); none.Status != StatusOK {
		t.Errorf("no servers: status = %v want OK", none.Status)
	}
}

func TestBudgetCheckFromBudget(t *testing.T) {
	// No ceiling → OK.
	if c := budgetCheckFromBudget(map[string]any{"spent_mc": 1.0e9, "ceiling_mc": 0.0}); c.Status != StatusOK {
		t.Errorf("no ceiling: status = %v want OK", c.Status)
	}
	// Well under → OK. ($5 of $20 = 25%)
	mc := func(usd float64) float64 { return usd * 100 * 10_000_000 }
	if c := budgetCheckFromBudget(map[string]any{"spent_mc": mc(5), "ceiling_mc": mc(20)}); c.Status != StatusOK {
		t.Errorf("25%%: status = %v want OK; detail=%q", c.Status, c.Detail)
	}
	// Near the ceiling (≥90%) → WARN. ($19 of $20 = 95%)
	near := budgetCheckFromBudget(map[string]any{"spent_mc": mc(19), "ceiling_mc": mc(20)})
	if near.Status != StatusWarn {
		t.Errorf("95%%: status = %v want WARN", near.Status)
	}
	if !strings.Contains(near.Detail, "close to the daily limit") {
		t.Errorf("95%% detail = %q want 'close to the daily limit'", near.Detail)
	}
	// At/over the ceiling → WARN (reached). ($20 of $20)
	reached := budgetCheckFromBudget(map[string]any{"spent_mc": mc(20), "ceiling_mc": mc(20)})
	if reached.Status != StatusWarn || !strings.Contains(reached.Detail, "$20.00 of $20.00 spent today (100%): the daily limit is reached") {
		t.Errorf("100%%: status=%v detail=%q want WARN + 'ceiling reached'", reached.Status, reached.Detail)
	}
}

func TestCheckChannels(t *testing.T) {
	mk := func(chans ...map[string]any) map[string]any {
		arr := make([]any, len(chans))
		for i, c := range chans {
			arr[i] = c
		}
		return map[string]any{"channels": arr}
	}

	// A channel with a listen addr but inbound disabled → WARN, naming it.
	w := checkChannels(mk(
		map[string]any{"kind": "slack", "inbound": false, "addr": "127.0.0.1:8840", "allowlist": 1.0},
		map[string]any{"kind": "telegram", "inbound": true, "addr": "", "allowlist": 1.0},
	), nil)
	if w.Status != StatusWarn {
		t.Errorf("half-configured: status = %v want WARN", w.Status)
	}
	if !strings.Contains(w.Detail, "slack") || strings.Contains(w.Detail, "telegram") {
		t.Errorf("detail should name only the half-configured channel: %q", w.Detail)
	}

	// All healthy (inbound, or addr-less outbound-only) → OK.
	good := checkChannels(mk(
		map[string]any{"kind": "discord", "inbound": true, "addr": "127.0.0.1:8850", "allowlist": 2.0},
		map[string]any{"kind": "slack", "inbound": false, "addr": "", "allowlist": 0.0}, // outbound-only by choice
	), nil)
	if good.Status != StatusOK {
		t.Errorf("healthy: status = %v want OK; detail=%q", good.Status, good.Detail)
	}

	// No channels → OK.
	if none := checkChannels(map[string]any{}, nil); none.Status != StatusOK {
		t.Errorf("no channels: status = %v want OK", none.Status)
	}

	// One that cannot get in is named with its account and the reason.
	down := checkChannels(mk(map[string]any{"kind": "email", "inbound": true}), map[string]any{"channels": []any{
		map[string]any{"kind": "email", "accounts": []any{
			map[string]any{"label": "", "probe": map[string]any{}},
			map[string]any{"label": "work", "probe": map[string]any{"problem": "login refused"}},
		}},
	}})
	if down.Status != StatusWarn || !strings.Contains(down.Detail, "email#work: login refused") {
		t.Errorf("not connected: %+v", down)
	}
}

func TestDiskCheckFromStats(t *testing.T) {
	// Plenty free → OK.
	good := diskCheckFromStats(map[string]any{
		"journal_bytes": float64(5 << 20), "disk_available": true,
		"disk_free_bytes": float64(50 << 30), "disk_free_pct": 50.0,
	})
	if good.Status != StatusOK {
		t.Errorf("50%% free: status = %v want OK", good.Status)
	}
	// Low free → WARN.
	low := diskCheckFromStats(map[string]any{
		"journal_bytes": float64(1 << 30), "disk_available": true,
		"disk_free_bytes": float64(5 << 30), "disk_free_pct": 7.0,
	})
	if low.Status != StatusWarn {
		t.Errorf("7%% free: status = %v want WARN", low.Status)
	}
	// Critically low → FAIL.
	crit := diskCheckFromStats(map[string]any{
		"journal_bytes": float64(1 << 30), "disk_available": true,
		"disk_free_bytes": float64(200 << 20), "disk_free_pct": 1.5,
	})
	if crit.Status != StatusFail {
		t.Errorf("1.5%% free: status = %v want FAIL", crit.Status)
	}
	// No free-space probe → OK (informational, shows journal size).
	unk := diskCheckFromStats(map[string]any{
		"journal_bytes": float64(3 << 20), "disk_available": false,
	})
	if unk.Status != StatusOK {
		t.Errorf("unavailable: status = %v want OK", unk.Status)
	}
}

func TestCatalogCheckFromSync(t *testing.T) {
	now := time.Date(2026, 6, 2, 12, 0, 0, 0, time.UTC)

	// Fresh sync (2 days ago) → OK.
	fresh := now.Add(-2 * 24 * time.Hour).Format(time.RFC3339)
	if c := catalogCheckFromSync(fresh, now); c.Status != StatusOK {
		t.Errorf("fresh: status=%v want OK", c.Status)
	}
	// Stale sync (30 days ago) → WARN.
	stale := now.Add(-30 * 24 * time.Hour).Format(time.RFC3339)
	if c := catalogCheckFromSync(stale, now); c.Status != StatusWarn {
		t.Errorf("stale: status=%v want WARN", c.Status)
	}
	// Never synced (empty) → OK.
	if c := catalogCheckFromSync("", now); c.Status != StatusOK {
		t.Errorf("empty: status=%v want OK", c.Status)
	}
	// Zero time.Time (pre-sync marshal) → OK, not a bogus huge age.
	if c := catalogCheckFromSync("0001-01-01T00:00:00Z", now); c.Status != StatusOK {
		t.Errorf("zero time: status=%v want OK", c.Status)
	}
	// Unparseable → OK (never a FAIL).
	if c := catalogCheckFromSync("not-a-time", now); c.Status != StatusOK {
		t.Errorf("bad time: status=%v want OK", c.Status)
	}
}

// TestCheckCredentials — the doctor's AWS credential-chain line (M308): always
// informational OK, with a keyless layer (IRSA / SSO / assume-role) called out.
func TestCheckCredentials(t *testing.T) {
	// Keyless IRSA layer → OK, highlighted.
	c := checkCredentials(map[string]any{
		"cred_chain": "AWS chain: vault → env → web_identity=EksRole → default(file+IMDS)",
	})
	if c.Status != StatusOK {
		t.Errorf("web identity: status=%v want OK", c.Status)
	}
	if !strings.Contains(c.Detail, "the web identity EksRole, ~/.aws, the machine itself; it can sign in without a stored key") {
		t.Errorf("web identity layer should be highlighted; detail=%q", c.Detail)
	}
	// Base chain (no opt-in) → OK, no keyless tag.
	base := checkCredentials(map[string]any{
		"cred_chain": "AWS chain: vault → env → default(file+IMDS)",
	})
	if base.Status != StatusOK {
		t.Errorf("base chain: status=%v want OK", base.Status)
	}
	if strings.Contains(base.Detail, "without a stored key") {
		t.Errorf("base chain must not claim a keyless layer; detail=%q", base.Detail)
	}
	// Absent → OK with the default-chain description (never a FAIL).
	none := checkCredentials(map[string]any{})
	if none.Status != StatusOK {
		t.Errorf("absent: status=%v want OK", none.Status)
	}
}

func TestCheckCredentialsNamesAProfileThatIsNotSetUp(t *testing.T) {
	c := checkCredentials(map[string]any{"cred_chain": "AWS chain: vault → env → sso=work(no-config) → default(file+IMDS)"})
	if !strings.Contains(c.Detail, "single sign-on work (not set up in ~/.aws/config)") || strings.Contains(c.Detail, "without a stored key") {
		t.Errorf("detail = %q", c.Detail)
	}
}

func TestBrowserCheck(t *testing.T) {
	row := func(name string) map[string]any {
		return map[string]any{"tools": []any{map[string]any{"name": "file"}, map[string]any{"name": name}}}
	}
	if c := checkBrowser(row("browser.action")); c.Status != StatusOK {
		t.Errorf("%+v", c)
	}
	if c := checkBrowser(row("browser.read")); c.Status != StatusWarn || c.Hint == "" {
		t.Errorf("%+v", c)
	}
}

func TestCheckExposureTunnel(t *testing.T) {
	for _, c := range []struct {
		tunnel map[string]any
		status Status
		says   string
	}{
		{map[string]any{"url": "https://x.example"}, StatusOK, "https://x.example"},
		{map[string]any{"url": "https://x.example", "no_password": true}, StatusWarn, "no password"},
		{map[string]any{"problem": "ngrok stopped"}, StatusWarn, "ngrok stopped"},
		{map[string]any{"service": "custom command"}, StatusOK, "does not say"},
	} {
		// The tunnel does not hide that the network can reach the console.
		lan := []any{map[string]any{"name": "console", "addr": "0.0.0.0:1"}}
		if got := checkExposure(map[string]any{"tunnel": c.tunnel, "http_servers": lan}); got.Status != StatusWarn || !strings.Contains(got.Detail, "0.0.0.0:1") {
			t.Errorf("%v: %+v", c.tunnel, got)
		}
		if got := checkExposure(map[string]any{"tunnel": c.tunnel}); got.Status != c.status || !strings.Contains(got.Detail, c.says) {
			t.Errorf("%v: %+v", c.tunnel, got)
		}
	}
}
