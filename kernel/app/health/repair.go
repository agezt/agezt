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
// It returns checks with the outcome of what it did; a problem that it could do
// nothing about stays as it was.
func Repair(ctx context.Context, call Caller, checks []Check) []Check {
	repairs := map[string]func(context.Context, Caller, Check) Check{
		"schedules": repairSchedules, "standing": repairStanding, "guardian noise": repairGuardians,
	}
	out := make([]Check, len(checks))
	for i, c := range checks {
		out[i] = c
		if repair := repairs[c.Name]; repair != nil && c.Status == StatusWarn {
			out[i] = repair(ctx, call, c)
		}
	}
	return out
}

func repairSchedules(ctx context.Context, call Caller, check Check) Check {
	res, err := call(ctx, opapi.ScheduleList, nil)
	if err != nil {
		return Warn("schedules", "could not be repaired: "+err.Error(), "")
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
				fmt.Sprintf("%s; %d of %d are paused now", check.Detail, paused, len(ids)),
				fmt.Sprintf("%s could not be paused: %v; see `%s schedule list`", id, err, brand.CLI))
		}
		if updated, _ := out["updated"].(bool); updated {
			paused++
		}
	}
	if paused < len(ids) {
		return Warn("schedules",
			fmt.Sprintf("%s; %d of %d are paused now", check.Detail, paused, len(ids)),
			fmt.Sprintf("not all schedules could be paused; see `%s schedule list`", brand.CLI))
	}
	return Pass("schedules", "paused "+count(int64(paused), "schedule")+" that ran too often or could not start")
}

func repairStanding(ctx context.Context, call Caller, check Check) Check {
	res, err := call(ctx, opapi.StandingList, nil)
	if err != nil {
		return Warn("standing", "could not be repaired: "+err.Error(), "")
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
				fmt.Sprintf("%s; %d of %d are paused now", check.Detail, paused, len(ids)),
				fmt.Sprintf("%s could not be paused: %v; see `%s standing list`", id, err, brand.CLI))
		}
		if _, ok := out["order"].(map[string]any); ok {
			paused++
		}
	}
	if paused < len(ids) {
		return Warn("standing",
			fmt.Sprintf("%s; %d of %d are paused now", check.Detail, paused, len(ids)),
			fmt.Sprintf("not all standing orders could be paused; see `%s standing list`", brand.CLI))
	}
	return Pass("standing", "paused "+count(int64(paused), "standing order")+" that ran too often or could not start")
}

func repairGuardians(ctx context.Context, call Caller, check Check) Check {
	res, err := call(ctx, opapi.AgentList, nil)
	if err != nil {
		return Warn("guardian noise", "could not be repaired: "+err.Error(), "")
	}
	profiles, _ := res["profiles"].([]any)
	targets := noisyGuardianProfiles(profiles)
	if len(targets) == 0 {
		return check
	}
	repaired := 0
	for _, p := range targets {
		slug := text(p["slug"])
		if slug == "" {
			continue
		}
		if _, err := call(ctx, opapi.AgentCapabilities, guardianQuietPatch(p)); err != nil {
			return Warn("guardian noise",
				fmt.Sprintf("%s; %d of %d are quiet now", check.Detail, repaired, len(targets)),
				fmt.Sprintf("%s could not be made quiet: %v; see `%s agent show %s`", slug, err, brand.CLI, slug))
		}
		repaired++
	}
	if repaired < len(targets) {
		return Warn("guardian noise",
			fmt.Sprintf("%s; %d of %d are quiet now", check.Detail, repaired, len(targets)),
			fmt.Sprintf("not all guardians could be made quiet; see `%s agent list`", brand.CLI))
	}
	return Pass("guardian noise", count(int64(repaired), "guardian")+" made quiet")
}
