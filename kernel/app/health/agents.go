// SPDX-License-Identifier: MIT

package health

import (
	"fmt"
	"strings"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/guardianapi"
	"github.com/agezt/agezt/kernel/edict"
)

// guardianNotifyCooldownSec is the least time between two notices of a guardian.
const guardianNotifyCooldownSec = 8 * 3600

func agentHealthCheckFromScan(res map[string]any) Check {
	const name = "agents"
	rows, _ := res["degraded_agents"].([]any)
	misconfigured, _ := res["misconfigured_agents"].([]any)
	if len(rows) == 0 && len(misconfigured) == 0 {
		return Pass(name, "no degraded agents")
	}
	if len(rows) == 0 {
		first, _ := misconfigured[0].(map[string]any)
		slug, _ := first["slug"].(string)
		if slug == "" {
			slug = "agent"
		}
		detail := fmt.Sprintf("%d misconfigured agent(s); %s needs attention", len(misconfigured), slug)
		if issues, ok := first["issues"].([]any); ok && len(issues) > 0 {
			if issue, _ := issues[0].(string); issue != "" {
				detail += ": " + issue
			}
		}
		hint := fmt.Sprintf("inspect with `%s agent show %s` and repair owner/parent/config settings", brand.CLI, slug)
		if doctor, _ := first["doctor_agent"].(string); doctor != "" {
			hint += fmt.Sprintf("; doctor agent: %s", doctor)
		}
		if repair, _ := first["self_repair_enabled"].(bool); repair {
			hint += "; self-repair enabled"
		}
		return Warn(name, detail, hint)
	}
	first, _ := rows[0].(map[string]any)
	slug, _ := first["slug"].(string)
	if slug == "" {
		slug = "agent"
	}
	failures := num(first["failures"])
	threshold := num(first["threshold"])
	doctor, _ := first["doctor_agent"].(string)
	repair, _ := first["self_repair_enabled"].(bool)
	detail := fmt.Sprintf("%d degraded agent(s); %s has %d failure(s)", len(rows), slug, failures)
	if threshold > 0 {
		detail += fmt.Sprintf(" (threshold %d)", threshold)
	}
	hint := fmt.Sprintf("inspect with `%s agent activity %s`", brand.CLI, slug)
	if doctor != "" {
		hint += fmt.Sprintf("; doctor agent: %s", doctor)
	}
	if repair {
		hint += "; self-repair enabled"
	}
	return Warn(name, detail, hint)
}

func guardianNoiseCheckFromList(res map[string]any) Check {
	const name = "guardian noise"
	profiles, _ := res["profiles"].([]any)
	active := 0
	targets := noisyGuardianProfiles(profiles)
	for _, raw := range profiles {
		p, _ := raw.(map[string]any)
		if isActiveSystemGuardian(p) {
			active++
		}
	}
	if active == 0 {
		return Pass(name, "no active system guardians")
	}
	if len(targets) == 0 {
		return Pass(name, fmt.Sprintf("%d system guardian profile(s) quiet", active))
	}
	first := targets[0]
	slug := text(first["slug"])
	if slug == "" {
		slug = "guardian"
	}
	issues := guardianNoiseIssues(first)
	detail := fmt.Sprintf("%d/%d system guardian profile(s) need quieting; %s: %s", len(targets), active, slug, strings.Join(issues, ", "))
	hint := fmt.Sprintf("run `%s doctor --repair` to enforce memory off, notify >= warning, cooldown >=8h, caps, isolated memory scope, and trust <= L2", brand.CLI)
	return Warn(name, detail, hint)
}

func noisyGuardianProfiles(profiles []any) []map[string]any {
	var out []map[string]any
	for _, raw := range profiles {
		p, _ := raw.(map[string]any)
		if !isActiveSystemGuardian(p) {
			continue
		}
		if len(guardianNoiseIssues(p)) > 0 {
			out = append(out, p)
		}
	}
	return out
}

func isActiveSystemGuardian(p map[string]any) bool {
	if p == nil {
		return false
	}
	system, _ := p["system"].(bool)
	retired, _ := p["retired"].(bool)
	return system && !retired
}

func guardianNoiseIssues(p map[string]any) []string {
	if p == nil {
		return nil
	}
	slug := text(p["slug"])
	noise, _ := p["noise_policy"].(map[string]any)
	var issues []string
	if noise == nil {
		issues = append(issues, "no noise policy")
	} else {
		silent, _ := noise["silent_on_success"].(bool)
		disableMemory, _ := noise["disable_memory_writes"].(bool)
		if !silent {
			issues = append(issues, "success notifications enabled")
		}
		if !disableMemory && !guardianToolDenyHasMemory(p) {
			issues = append(issues, "memory writes enabled")
		}
		if notifySeverityRank(text(noise["min_notify_severity"])) < notifySeverityRank("warning") {
			issues = append(issues, "notify below warning")
		}
		if num(noise["min_notify_interval_sec"]) < guardianNotifyCooldownSec {
			issues = append(issues, "notify cooldown <8h")
		}
	}
	if num(p["max_cost_mc"]) <= 0 || num(p["max_cost_mc"]) > guardianapi.MaxCostMc {
		issues = append(issues, "run cap missing/high")
	}
	if num(p["max_daily_mc"]) <= 0 || num(p["max_daily_mc"]) > guardianapi.MaxDailyMc {
		issues = append(issues, "daily cap missing/high")
	}
	if guardianTrustRank(text(p["trust_ceiling"])) > guardianTrustRank("L2") {
		issues = append(issues, "trust above L2")
	}
	if slug != "" && text(p["memory_scope"]) != "system/"+slug {
		issues = append(issues, "memory scope not isolated")
	}
	return issues
}

// capped keeps a lower spending cap that someone chose.
func capped(v any, limit int64) int64 {
	if n := num(v); n > 0 && n < limit {
		return n
	}
	return limit
}

func guardianToolDenyHasMemory(p map[string]any) bool {
	for _, raw := range list(p["tool_deny"]) {
		if strings.EqualFold(strings.TrimSpace(text(raw)), "memory") {
			return true
		}
	}
	return false
}

// guardianTrustRank orders trust levels, 4 being no limit, as nothing set is.
func guardianTrustRank(level string) int {
	l, err := edict.ParseTrustLevel(level)
	if err != nil {
		return int(edict.LevelAllow)
	}
	return int(l)
}

func notifySeverityRank(severity string) int {
	switch strings.ToLower(strings.TrimSpace(severity)) {
	case "critical":
		return 3
	case "warning", "warn":
		return 2
	case "info":
		return 1
	default:
		return 0
	}
}

// guardianQuietPatch only ever takes away: a tighter setting that someone chose stays.
func guardianQuietPatch(p map[string]any) map[string]any {
	slug := text(p["slug"])
	policy, _ := p["noise_policy"].(map[string]any)
	notifySeverity := text(policy["min_notify_severity"])
	if notifySeverityRank(notifySeverity) < notifySeverityRank("warning") {
		notifySeverity = "warning"
	}
	cooldown := num(policy["min_notify_interval_sec"])
	if cooldown < guardianNotifyCooldownSec {
		cooldown = guardianNotifyCooldownSec
	}
	toolDeny := list(p["tool_deny"])
	hasMemory := false
	for _, raw := range toolDeny {
		if strings.EqualFold(strings.TrimSpace(text(raw)), "memory") {
			hasMemory = true
			break
		}
	}
	if !hasMemory {
		toolDeny = append(toolDeny, "memory")
	}
	toolAllow := make([]any, 0, len(list(p["tool_allow"])))
	for _, raw := range list(p["tool_allow"]) {
		if strings.EqualFold(strings.TrimSpace(text(raw)), "memory") {
			continue
		}
		toolAllow = append(toolAllow, raw)
	}
	if len(toolAllow) == 0 {
		// An empty list allows every tool. The deny list keeps memory out by itself.
		toolAllow = append(toolAllow, list(p["tool_allow"])...)
	}
	trust := text(p["trust_ceiling"])
	if guardianTrustRank(trust) > guardianTrustRank("L2") {
		trust = "L2"
	}
	return map[string]any{
		"ref":           slug,
		"memory_scope":  "system/" + slug,
		"max_cost_mc":   capped(p["max_cost_mc"], guardianapi.MaxCostMc),
		"max_daily_mc":  capped(p["max_daily_mc"], guardianapi.MaxDailyMc),
		"trust_ceiling": trust,
		"tool_allow":    toolAllow,
		"tool_deny":     toolDeny,
		"noise_policy": map[string]any{
			"silent_on_success":       true,
			"disable_memory_writes":   true,
			"min_notify_severity":     notifySeverity,
			"min_notify_interval_sec": cooldown,
		},
	}
}

func schedulesCheckFromList(res map[string]any, status map[string]any) Check {
	const name = "schedules"
	rows, _ := res["schedules"].([]any)
	if len(rows) == 0 {
		return Pass(name, "no schedules configured")
	}
	enabled := 0
	var failedIDs []string
	var noisyIDs []string
	var blockedIDs []string
	worst := "" // id of the most recently-failed schedule, for the hint
	worstMS := int64(-1)
	for _, r := range rows {
		row, _ := r.(map[string]any)
		if row == nil {
			continue
		}
		if on, _ := row["enabled"].(bool); !on {
			continue
		}
		enabled++
		if warning, _ := row["frequency_warning"].(string); strings.TrimSpace(warning) != "" {
			if id, _ := row["id"].(string); strings.TrimSpace(id) != "" {
				noisyIDs = append(noisyIDs, id)
			}
		}
		if scheduleTargetBlocked(row) {
			if id, _ := row["id"].(string); strings.TrimSpace(id) != "" {
				blockedIDs = append(blockedIDs, id)
			}
		}
		switch s, _ := row["last_status"].(string); s {
		case "failed", "abandoned":
			id, _ := row["id"].(string)
			failedIDs = append(failedIDs, id)
			if ms := num(row["last_fired_unix_ms"]); ms >= worstMS {
				worst, worstMS = id, ms
			}
		}
	}
	if enabled > 0 && !scheduleResident(status) {
		return Warn(name,
			fmt.Sprintf("%d enabled schedule(s), but the cadence resident is not attached", enabled),
			fmt.Sprintf("restart the daemon or inspect `%s status --json` schedules.resident", brand.CLI))
	}
	if len(blockedIDs) > 0 {
		id := blockedIDs[0]
		return Warn(name,
			fmt.Sprintf("%d/%d enabled schedule(s) have blocked targets", len(blockedIDs), enabled),
			fmt.Sprintf("inspect `%s schedule list`; pause with `%s schedule enable %s false` or fix the target", brand.CLI, brand.CLI, id))
	}
	if len(failedIDs) == 0 {
		if enabled == 0 {
			return Pass(name, fmt.Sprintf("%d schedule(s), none enabled", len(rows)))
		}
		if len(noisyIDs) > 0 {
			id := noisyIDs[0]
			return Warn(name,
				fmt.Sprintf("%d/%d enabled schedule(s) are more frequent than their quiet cadence", len(noisyIDs), enabled),
				fmt.Sprintf("inspect `%s schedule list`; pause with `%s schedule enable %s false` or increase its interval", brand.CLI, brand.CLI, id))
		}
		return Pass(name, fmt.Sprintf("%d enabled schedule(s), recent firings healthy", enabled))
	}
	detail := fmt.Sprintf("%d/%d enabled schedule(s) last firing failed", len(failedIDs), enabled)
	hint := fmt.Sprintf("inspect with `agt schedule fires --id %s` (or `agt runs`)", worst)
	return Warn(name, detail, hint)
}

func scheduleResident(status map[string]any) bool {
	sched, _ := status["schedules"].(map[string]any)
	if sched == nil {
		return true
	}
	resident, ok := sched["resident"].(bool)
	if !ok {
		return true
	}
	return resident
}

func scheduleAttentionIDs(res map[string]any) []string {
	rows, _ := res["schedules"].([]any)
	out := []string{}
	for _, r := range rows {
		row, _ := r.(map[string]any)
		if row == nil {
			continue
		}
		if on, _ := row["enabled"].(bool); !on {
			continue
		}
		warning, _ := row["frequency_warning"].(string)
		if strings.TrimSpace(warning) == "" && !scheduleTargetBlocked(row) {
			continue
		}
		id, _ := row["id"].(string)
		if id = strings.TrimSpace(id); id != "" {
			out = append(out, id)
		}
	}
	return out
}

func scheduleTargetBlocked(row map[string]any) bool {
	if status, _ := row["target_status"].(string); strings.EqualFold(strings.TrimSpace(status), "blocked") {
		return true
	}
	err, _ := row["target_error"].(string)
	return strings.TrimSpace(err) != ""
}

func standingCheckFromList(res map[string]any) Check {
	const name = "standing"
	rows, _ := res["orders"].([]any)
	if len(rows) == 0 {
		return Pass(name, "no standing wake rules configured")
	}
	enabled := 0
	var noisyIDs []string
	var blockedIDs []string
	for _, r := range rows {
		row, _ := r.(map[string]any)
		if row == nil {
			continue
		}
		if on, _ := row["enabled"].(bool); !on {
			continue
		}
		enabled++
		if warning, _ := row["frequency_warning"].(string); strings.TrimSpace(warning) != "" {
			if id, _ := row["id"].(string); strings.TrimSpace(id) != "" {
				noisyIDs = append(noisyIDs, id)
			}
		}
		if scheduleTargetBlocked(row) {
			if id, _ := row["id"].(string); strings.TrimSpace(id) != "" {
				blockedIDs = append(blockedIDs, id)
			}
		}
	}
	if enabled == 0 {
		return Pass(name, fmt.Sprintf("%d standing wake rule(s), none enabled", len(rows)))
	}
	if len(blockedIDs) > 0 {
		id := blockedIDs[0]
		return Warn(name,
			fmt.Sprintf("%d/%d enabled standing wake rule(s) have blocked targets", len(blockedIDs), enabled),
			fmt.Sprintf("inspect `%s standing list`; pause with `%s standing pause %s` or fix the target agent", brand.CLI, brand.CLI, id))
	}
	if len(noisyIDs) > 0 {
		id := noisyIDs[0]
		return Warn(name,
			fmt.Sprintf("%d/%d enabled standing wake rule(s) are more frequent than their quiet cadence", len(noisyIDs), enabled),
			fmt.Sprintf("inspect `%s standing list`; pause with `%s standing pause %s` or increase its interval/cooldown", brand.CLI, brand.CLI, id))
	}
	return Pass(name, fmt.Sprintf("%d enabled standing wake rule(s)", enabled))
}

func standingAttentionIDs(res map[string]any) []string {
	rows, _ := res["orders"].([]any)
	out := []string{}
	for _, r := range rows {
		row, _ := r.(map[string]any)
		if row == nil {
			continue
		}
		if on, _ := row["enabled"].(bool); !on {
			continue
		}
		warning, _ := row["frequency_warning"].(string)
		if strings.TrimSpace(warning) == "" && !scheduleTargetBlocked(row) {
			continue
		}
		id, _ := row["id"].(string)
		if id = strings.TrimSpace(id); id != "" {
			out = append(out, id)
		}
	}
	return out
}
