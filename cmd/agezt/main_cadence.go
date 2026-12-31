// SPDX-License-Identifier: MIT

package main

// Provenance: Cadence/scheduled-task helpers extracted from main.go during Day 211
//             god-file refactor (#43, #52). Public API unchanged.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/cadence"
	"github.com/agezt/agezt/kernel/cadence/systemtasks"
	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/workflowapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/modules/runs/resume"
	"github.com/agezt/agezt/kernel/modules/runs/runctx"
	kernelruntime "github.com/agezt/agezt/kernel/runtime"
)

// buildCadence starts the typed schedule resident.
//
// The store is the DAEMON's (W3.49): the daemon opened the library and handed
// the kernel the contract's host port; the resident is built over this very
// store, so the kernel's port and the resident read the same rows.
func buildCadence(ctx context.Context, k *kernelruntime.Kernel, store *cadence.Store, workspace string, stdout io.Writer, onAnswer func(ctx context.Context, id, answer string), reply scheduleReply, cutOff *interruptedRuns) string {
	if store == nil {
		return ""
	}
	// Sync AGEZT_SCHEDULE env jobs into the store (idempotent: replaces the
	// previous env-sourced entries, leaves operator-managed ones untouched).
	if spec := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "SCHEDULE")); spec != "" {
		jobs, err := cadence.ParseJobs(spec)
		if err != nil {
			return "disabled (" + err.Error() + ")"
		}
		if err := store.SyncEnv(jobs, time.Now()); err != nil {
			return "disabled (" + err.Error() + ")"
		}
	} else {
		_ = store.SyncEnv(nil, time.Now()) // env cleared → drop stale env entries
	}
	// The engine always runs (so operator-added schedules fire even with no env
	// spec). With no entries it simply ticks idly.
	run := reply.reportFailures(store, unfinished, scheduleFire(k, store, workspace, onAnswer, reply))
	eng := cadence.NewEngine(store, run, 0, stdout)
	// Injection tripwire (M886): a suspicious scheduled intent journals an
	// anomaly.detected warning on every firing (it still fires — default-allow).
	eng.Bus = k.Bus()
	// Backstop each firing with a deadline so a single hung run can't permanently
	// stall its schedule (its in-flight guard would never clear). Default 1h is
	// generous for any reasonable agentic run; AGEZT_SCHEDULE_RUN_TIMEOUT overrides
	// (a value of 0/"off" disables the backstop). Must be set before Start.
	eng.RunTimeout = time.Hour
	if v := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "SCHEDULE_RUN_TIMEOUT")); v != "" {
		if strings.EqualFold(v, "off") || v == "0" {
			eng.RunTimeout = 0
		} else if d, err := time.ParseDuration(v); err == nil && d > 0 {
			eng.RunTimeout = d
		}
	}
	eng.Paused = k.LifecycleService().IsHalted
	eng.Unfinished = unfinished
	k.SetScheduleEngine(eng)
	cutOff.hold(eng)
	eng.Start(ctx)

	entries := store.List()
	if len(entries) == 0 {
		return "active (no schedules yet — add with `agt schedule add`)"
	}
	return cadence.Describe(entries)
}

// errCutOff marks a tool, a workflow or a system task that ended because the daemon goes down
// for a restart. An agent run has a ticket for that, which goes on with it.
var errCutOff = errors.New("AGEZT restarts")

// unfinished tells work that was refused or cut off because AGEZT stops from work that
// failed. What `agt halt` cut off has ended for good.
func unfinished(err error) bool {
	return errors.Is(err, errCutOff) || errors.Is(err, kernelruntime.ErrHalted) || errors.Is(err, workflowapi.ErrHalted)
}

// scheduleFire is what a due schedule does: it starts the run, workflow, system task or
// tool of the entry and waits for its end.
func scheduleFire(k *kernelruntime.Kernel, store *cadence.Store, workspace string, onAnswer func(ctx context.Context, id, answer string), reply scheduleReply) cadence.RunFunc {
	return func(runCtx context.Context, id, intent, model string) error {
		corr := k.NewCorrelation()
		asked := store.TookAsk(id)
		ent, ok := store.Get(id)
		if !ok {
			return fmt.Errorf("schedule %s: not found", id)
		}
		var prof *agentapi.Profile
		if slug := strings.TrimSpace(ent.Agent); slug != "" {
			p, ok := k.RosterGet(slug)
			if !ok {
				return fmt.Errorf("schedule %s: unknown agent %s", id, slug)
			}
			if p.Retired {
				return fmt.Errorf("schedule %s: agent %s is retired — revive it first", id, p.Slug)
			}
			if !p.Enabled {
				return fmt.Errorf("schedule %s: agent %s is paused", id, p.Slug)
			}
			if !p.AllowsDirectCall() {
				manager := strings.TrimSpace(p.ParentAgent)
				if manager == "" {
					manager = strings.TrimSpace(p.OwnerAgent)
				}
				hint := "route the work through its parent/owner agent"
				if manager != "" {
					hint = "wake " + manager + " or delegate through it"
				}
				return fmt.Errorf("schedule %s: agent %s is a managed sub-agent and cannot be scheduled directly; %s", id, p.Slug, hint)
			}
			prof = &p
		}
		mctx := scheduledRunContext(runCtx, model, prof)
		mctx = runctx.WithWakeContext(mctx, runctx.WakeContext{
			Source:     "schedule",
			Reason:     ent.Target,
			ScheduleID: id,
		})
		if ent.Target == cadence.TargetWorkflow {
			var payload any
			if len(ent.Payload) > 0 {
				if err := json.Unmarshal(ent.Payload, &payload); err != nil {
					return fmt.Errorf("schedule %s: workflow payload: %w", id, err)
				}
			}
			_, _ = k.Bus().Publish(event.Spec{
				Subject:       "schedule.fired",
				Kind:          event.KindScheduleFired,
				Actor:         "schedule",
				CorrelationID: corr,
				Payload:       scheduleFiredEventPayload(id, intent, model, ent, prof),
			})
			return runScheduledTrackedTarget(mctx, k, corr, ent, intent, func(ctx context.Context) (string, error) {
				engine := k.WorkflowEngine()
				if engine == nil {
					return "", fmt.Errorf("schedule %s: %w", id, workflowapi.ErrNoEngine)
				}
				res, err := engine.Run(ctx, corr, ent.Workflow, payload)
				if err != nil {
					return "", err
				}
				return fmt.Sprintf("workflow %s completed (%d nodes)", ent.Workflow, len(res.Executed)), nil
			})
		}
		if ent.Target == cadence.TargetSystemTask {
			_, _ = k.Bus().Publish(event.Spec{
				Subject:       "schedule.fired",
				Kind:          event.KindScheduleFired,
				Actor:         "schedule",
				CorrelationID: corr,
				Payload:       scheduleFiredEventPayload(id, intent, model, ent, prof),
			})
			return runScheduledTrackedTarget(mctx, k, corr, ent, intent, func(ctx context.Context) (string, error) {
				if err := systemtasks.Run(ctx, k.SystemTaskPorts(), corr, id, ent.SystemTask); err != nil {
					return "", err
				}
				return "system task " + ent.SystemTask + " completed", nil
			})
		}
		if ent.Target == cadence.TargetTool {
			payload := ent.Payload
			if len(payload) == 0 {
				payload = json.RawMessage(`{}`)
			}
			_, _ = k.Bus().Publish(event.Spec{
				Subject:       "schedule.fired",
				Kind:          event.KindScheduleFired,
				Actor:         "schedule",
				CorrelationID: corr,
				Payload:       scheduleFiredEventPayload(id, intent, model, ent, prof),
			})
			return runScheduledTrackedTarget(mctx, k, corr, ent, intent, func(ctx context.Context) (string, error) {
				res, err := k.RunTool(ctx, corr, "schedule-"+id, ent.Tool, payload)
				if err != nil {
					return "", err
				}
				if res.IsError {
					return "", fmt.Errorf("tool %s failed: %s", ent.Tool, res.Output)
				}
				if strings.TrimSpace(res.Output) == "" {
					return "tool " + ent.Tool + " completed", nil
				}
				return res.Output, nil
			})
		}
		if ent.Target != cadence.TargetIntent {
			return fmt.Errorf("schedule %s: unknown target %q", id, ent.Target)
		}
		fired := scheduleFiredEventPayload(id, intent, model, ent, prof)
		look := guardianLook(k, workspace, ent, prof, time.Now())
		if look.code != "" {
			fired[codeFingerprintKey] = look.code
		}
		if look.seq != nil {
			fired[lookedToKey] = *look.seq
		}
		_, notKept := k.Bus().Publish(event.Spec{
			Subject:       "schedule.fired",
			Kind:          event.KindScheduleFired,
			Actor:         "schedule",
			CorrelationID: corr,
			// schedule_id (M55) attributes the firing to its schedule entry, so
			// `agt schedule fires --id <sched>` can filter and `agt schedule list`
			// can show a schedule's last outcome.
			Payload: fired,
		})
		// A guardian on a timer costs a model run, also when there is nothing to look at.
		// One that a person asked for always runs, and so does one whose firing the journal
		// did not keep: that is trouble in itself.
		if look.nothing != "" && !asked && notKept == nil {
			return runScheduledTrackedTarget(mctx, k, corr, ent, intent, func(context.Context) (string, error) {
				return look.nothing, nil
			})
		}
		// Do-it-for-sure firings (M654): when the entry carries an assure budget,
		// each firing runs-verifies-retries until the task is judged complete (or
		// the budget is spent), so an unattended schedule/continuous loop actually
		// gets its task done rather than firing once and hoping.
		if answersChat(ent) {
			intent += scheduledChatNote
			mctx = resume.WithAnswerTo(mctx, *ent.ReplyTo)
		}
		var ans string
		var err error
		if ent.Assure > 0 {
			ans, _, err = k.RunnerService().RunAssured(mctx, corr, intent, ent.Assure)
		} else if prof != nil && prof.RetryPolicy != nil && prof.RetryPolicy.MaxAttempts > 1 {
			ans, err = k.RunnerService().RunWithRetry(mctx, corr, intent, *prof.RetryPolicy)
		} else {
			ans, err = k.RunnerService().RunWith(mctx, corr, intent)
		}
		// Deliver the scheduled run's answer to the operator's channels when
		// AGEZT_SCHEDULE_NOTIFY is on (M152): a proactive morning digest reaches
		// you instead of sitting silently in the journal. Only on success with a
		// non-empty answer; off entirely when onAnswer is nil.
		switch {
		case err != nil:
		case answersChat(ent):
			reply.send(runCtx, *ent.ReplyTo, scheduledAnswer(ans))
		case onAnswer != nil:
			onAnswer(runCtx, id, ans)
		}
		return err
	}
}
