// SPDX-License-Identifier: MIT

package health

import (
	"context"
	"fmt"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

// Repair fixes what can be fixed without a decision: it pauses schedules and
// standing orders that fire too often or cannot run, and quiets noisy guardians.
// It returns the outcome of each problem in checks that it took on, by name.
func Repair(ctx context.Context, call Caller, checks []Check) []Check {
	repairs := map[string]func(context.Context, Caller) Check{
		"schedules": repairSchedules, "standing": repairStanding, "guardian noise": repairGuardians,
	}
	out := make([]Check, len(checks))
	for i, c := range checks {
		out[i] = c
		if repair := repairs[c.Name]; repair != nil && c.Status == StatusWarn {
			out[i] = repair(ctx, call)
		}
	}
	return out
}

func repairSchedules(ctx context.Context, call Caller) Check {
	res, err := call(ctx, opapi.ScheduleList, nil)
	if err != nil {
		return Warn("schedules", "could not be repaired: "+err.Error(), "")
	}
	check := schedulesCheckFromList(res, nil)
	if check.Status != StatusWarn {
		return check
	}
	ids := scheduleAttentionIDs(res)
	if len(ids) == 0 {
		return check
	}
	paused := 0
	for _, id := range ids {
		out, err := call(ctx, opapi.ScheduleEnable, map[string]any{"id": id, "enabled": false})
		if err != nil {
			return Warn("schedules",
				fmt.Sprintf("%s; repair paused %d/%d attention schedule(s)", check.Detail, paused, len(ids)),
				fmt.Sprintf("failed to pause %s: %v; inspect with `%s schedule list`", id, err, brand.CLI))
		}
		if updated, _ := out["updated"].(bool); updated {
			paused++
		}
	}
	return Pass("schedules", fmt.Sprintf("paused %d attention schedule(s) with unsafe cadence or blocked targets", paused))
}

func repairStanding(ctx context.Context, call Caller) Check {
	res, err := call(ctx, opapi.StandingList, nil)
	if err != nil {
		return Warn("standing", "could not be repaired: "+err.Error(), "")
	}
	check := standingCheckFromList(res)
	if check.Status != StatusWarn {
		return check
	}
	ids := standingAttentionIDs(res)
	if len(ids) == 0 {
		return check
	}
	paused := 0
	for _, id := range ids {
		out, err := call(ctx, opapi.StandingSetEnabled, map[string]any{"id": id, "enabled": false})
		if err != nil {
			return Warn("standing",
				fmt.Sprintf("%s; repair paused %d/%d attention standing order(s)", check.Detail, paused, len(ids)),
				fmt.Sprintf("failed to pause %s: %v; inspect with `%s standing list`", id, err, brand.CLI))
		}
		if _, ok := out["order"].(map[string]any); ok {
			paused++
		}
	}
	return Pass("standing", fmt.Sprintf("paused %d attention standing order(s) with unsafe cadence or blocked targets", paused))
}

func repairGuardians(ctx context.Context, call Caller) Check {
	res, err := call(ctx, opapi.AgentList, nil)
	if err != nil {
		return Warn("guardian noise", "could not be repaired: "+err.Error(), "")
	}
	check := guardianNoiseCheckFromList(res)
	if check.Status != StatusWarn {
		return check
	}
	profiles, _ := res["profiles"].([]any)
	targets := noisyGuardianProfiles(profiles)
	repaired := 0
	for _, p := range targets {
		slug := text(p["slug"])
		if slug == "" {
			continue
		}
		if _, err := call(ctx, opapi.AgentCapabilities, guardianQuietPatch(p)); err != nil {
			return Warn("guardian noise",
				fmt.Sprintf("%s; repair quieted %d/%d guardian profile(s)", check.Detail, repaired, len(targets)),
				fmt.Sprintf("failed to quiet %s: %v; inspect with `%s agent show %s`", slug, err, brand.CLI, slug))
		}
		repaired++
	}
	return Pass("guardian noise", fmt.Sprintf("quieted %d noisy system guardian profile(s)", repaired))
}
