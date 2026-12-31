// SPDX-License-Identifier: MIT

package runner

// Provenance: Runner lifecycle + maybe-helpers: CompleteAgentLifecycle + RunAssured
//             + MaybeDistill + MaybeForge + MaybeShadowEval. Code extracted from
//             runner.go during the Day-63 god-file split. Public API unchanged.

import (
	"context"
	"fmt"
	"strings"

	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/assureapi"
	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/modules/runs/resume"
	"github.com/agezt/agezt/kernel/modules/runs/runctx"
)

func (r *Runner) CompleteAgentLifecycle(ctx context.Context, corr string) {
	slug := runctx.AgentSlugFromCtx(ctx)
	if slug == "" {
		return
	}
	current, ok := r.k.RosterGet(slug)
	if !ok || current.Retired {
		return
	}
	lifecycle := current.Lifecycle
	if shouldRetireAgentAfterComplete(lifecycle) {
		r.retireAgent(slug, "completed run "+corr)
		return
	}
	if strings.TrimSpace(lifecycle.Mode) != agentapi.LifecycleCycle && lifecycle.MaxCycles <= 0 {
		return
	}
	var completed, max int
	var advanced bool
	_, found, err := r.updateAgent(slug, func(p *agentapi.Profile) {
		// Idempotency: one logical run (correlation) advances the cycle
		// exactly once. RunAssured/RunWithRetry re-invoke RunWith
		// under the SAME corr (re-running until the work verifies
		// complete / a transient error clears); each inner success
		// calls here, so without this guard a single logical run would
		// double-count. The check sits inside the atomic UpdateProfile,
		// so it is race-free, and the marker is durable across
		// restarts. A correlation-less completion (corr=="") is never
		// guarded.
		if corr != "" && strings.TrimSpace(p.Lifecycle.LastCompletedRun) == corr {
			completed = p.Lifecycle.CompletedCycles
			max = p.Lifecycle.MaxCycles
			return
		}
		if strings.TrimSpace(p.Lifecycle.Mode) == "" {
			p.Lifecycle.Mode = agentapi.LifecycleCycle
		}
		p.Lifecycle.CompletedCycles++
		if corr != "" {
			p.Lifecycle.LastCompletedRun = corr
		}
		resetCompletedCycleTasks(p.TaskList)
		completed = p.Lifecycle.CompletedCycles
		max = p.Lifecycle.MaxCycles
		advanced = true
	})
	if err != nil || !found || !advanced {
		return
	}
	_, _ = r.k.Bus().Publish(event.Spec{
		Subject:       "roster." + slug,
		Kind:          event.KindRosterUpdated,
		Actor:         "roster",
		CorrelationID: corr,
		Payload: map[string]any{
			"slug":             slug,
			"action":           "lifecycle_cycle_completed",
			"completed_cycles": completed,
			"max_cycles":       max,
			"run":              corr,
		},
	})
	if max > 0 && completed >= max {
		r.retireAgent(slug, fmt.Sprintf("completed %d/%d cycles on run %s", completed, max, corr))
	}
}

// retireAgent moves an agent to the graveyard through the AGENTS MODULE's
// roster service (W3.76o).
//
// The write is the module's operation; the run engine asks the module for it.
// A host that wired no roster service has no roster to retire — the run
// engine's own business (the run finished) is done either way.
func (r *Runner) retireAgent(slug, reason string) {
	if r.roster == nil {
		return
	}
	_, _ = r.roster.SetRetired(slug, true, reason)
}

// updateAgent edits an agent's profile through the AGENTS MODULE's roster
// service (W3.76o).
//
// The second result says whether the agent was there at all (the standing
// pattern: an unknown ref is no row, no problem) and the error is the
// module's.
func (r *Runner) updateAgent(slug string, mutate func(*agentapi.Profile)) (agentapi.Profile, bool, error) {
	if r.roster == nil {
		return agentapi.Profile{}, false, nil
	}
	return r.roster.Update(slug, mutate)
}

// RunAssured is the "do-it-for-sure" loop (M651). Body migrated
// from kernel/runtime/runexec.go (Day 33). Same Resume-ticket
// ownership dance as before; the inner RunWith / RunWithRetry
// calls already route through the Runner (or *Kernel for
// RunWith, which still lives on the host — Day 23+ documented
// gap).
func (r *Runner) RunAssured(ctx context.Context, corr, intent string, maxAttempts int) (string, assureapi.Result, error) {
	ctx, owns := r.tickets.Claim(ctx, corr, intent, resume.KindAssured, maxAttempts)
	first, gap := resume.TryFromCtx(ctx, resume.KindAssured)
	ctx, track := resume.WithTrack(ctx, corr)
	var last string
	res, err := assureapi.Until(ctx, intent, maxAttempts, first, gap,
		func(ctx context.Context, attempt int, task string) (string, error) {
			if attempt > first { // the first one is on the ticket, perhaps with its conversation
				messages, iter := track.Last()
				if len(messages) > 0 {
					if strings.TrimSpace(last) != "" {
						messages = append(messages, llm.Message{Role: llm.RoleAssistant, Content: last})
					}
					messages = append(messages, llm.Message{Role: llm.RoleUser, Content: goOnWith(gap)})
					ctx, iter = resume.WithSeed(ctx, messages, iter+1), iter+1
				}
				r.tickets.BeginTry(ctx, corr, resume.KindAssured, attempt, gap, messages, iter)
			}
			if pol, ok := runctx.AgentRetryPolicyFromCtx(ctx); ok && pol.MaxAttempts > 1 {
				return r.RunWithRetry(ctx, corr, task, pol)
			}
			return r.RunWith(ctx, corr, task)
		},
		func(ctx context.Context, task, answer string) (assureapi.Verdict, error) {
			v, err := r.VerifyCompletion(ctx, corr, task, answer)
			last, gap = answer, v.Gap
			return v, err
		},
	)
	if owns {
		r.tickets.Finalize(corr, err)
	}
	return res.Answer, res, err
}

// goOnWith asks for what the check found missing, in the conversation that did the rest.
func goOnWith(gap string) string {
	if gap = strings.TrimSpace(gap); gap == "" {
		gap = "it does not say what."
	}
	return "A check of your work says that the task is not complete. What is missing: " + gap + "\n" +
		"Finish it now. What you have done stays done: do not do it again, and above all do not send anything twice. " +
		"If the check is wrong, say what you did and how that shows."
}

// MaybeDistill folds the run's journal and, if the run made at
// least MemoryDistillMinTools tool calls, runs one best-effort
// distillation pass over a compact transcript (Day 32). Best-
// effort: a failure is journaled as a memory distill error and
// swallowed — distillation must not turn a successful task into
// a failed one. Body moved from kernel/runtime/runexec.go.
func (r *Runner) MaybeDistill(ctx context.Context, corr, intent, answer string) {
	minTools := r.k.MemoryDistillMinTools()
	if minTools <= 0 {
		minTools = 4
	}
	toolCount, names := r.k.Journal().FoldTools(corr)
	if toolCount < minTools {
		return
	}
	transcript := buildTranscript(names, answer)
	// A daemon that gave no memory has nothing to distil into — that is not a
	// failure, so the run does not journal a failure either (W3.57).
	mem := r.k.Memory()
	if mem == nil {
		return
	}
	if r.k.Journal().ReadOutside(corr) {
		ctx = toolapi.WithOutsideText(ctx)
	}
	if _, err := mem.Distill(ctx, corr, r.k.Provider(), r.k.Model(), intent, transcript); err != nil {
		_, _ = r.k.Bus().Publish(event.Spec{
			Subject:       "memory.distill_failed",
			Kind:          event.KindMemoryWritten,
			Actor:         "memory",
			CorrelationID: corr,
			Payload:       map[string]any{"action": "distill_failed", "error": err.Error()},
		})
	}
}

// MaybeForge proposes a DRAFT skill from the run's journal fold
// when the run made at least SkillForgeMinTools tool calls (Day 32).
// The operator promotes DRAFT skills — §5.1/§5.3. Same
// threshold-gated, never-fail-the-task contract as MaybeDistill.
func (r *Runner) MaybeForge(ctx context.Context, corr, intent, answer string) {
	minTools := r.k.SkillForgeMinTools()
	if minTools <= 0 {
		minTools = 4
	}
	toolCount, names := r.k.Journal().FoldTools(corr)
	if toolCount < minTools {
		return
	}
	transcript := buildTranscript(names, answer)
	// A daemon with NO skill library holds a nil port (W3.55): there is
	// nothing to propose into, and a port that calls into nothing would
	// answer with a panic.
	forge := r.k.Forge()
	if forge == nil {
		return
	}
	if _, err := forge.Propose(ctx, corr, r.k.Provider(), r.k.Model(), intent, transcript); err != nil {
		_, _ = r.k.Bus().Publish(event.Spec{
			Subject:       "skill.propose_failed",
			Kind:          event.KindSkillCreated,
			Actor:         "forge",
			CorrelationID: corr,
			Payload:       map[string]any{"action": "propose_failed", "error": err.Error()},
		})
	}
}

// MaybeShadowEval judges the shadow skills relevant to a just-
// completed run (SPEC-05 §5.2, Day 32). Best-effort: a judge
// failure is journaled but never affects the run, which has
// already returned its answer.
func (r *Runner) MaybeShadowEval(ctx context.Context, corr, intent, answer string) {
	// A daemon with NO skill library holds a nil port (W3.55).
	forge := r.k.Forge()
	if forge == nil {
		return
	}
	if err := forge.ShadowEvaluate(ctx, corr, r.k.Provider(), r.k.Model(), intent, answer, shadowEvalLimit); err != nil {
		_, _ = r.k.Bus().Publish(event.Spec{
			Subject:       "skill.shadow_eval_failed",
			Kind:          event.KindSkillShadowEval,
			Actor:         "forge",
			CorrelationID: corr,
			Payload:       map[string]any{"error": err.Error()},
		})
	}
}

// errStubOnly was removed. It was declared as a sentinel for stub entry points
// and its comment claimed it was "kept as a guard against silent regressions on
// future KernelAPI additions" — but an unreferenced var guards nothing: it is
// never returned, so no caller can fail loudly on it, and interface compliance
// is already enforced at compile time by the KernelAPI assertion below. All it
// did was trip staticcheck, which this repo runs zero-tolerance.

// keep package-level references live so the imports in this
// file stay used after the body moves settle. Removing them
// would force a churn round for the next refactor slice.
var (
	_ = llm.RoleUser
	_ = assureapi.Result{}
)
