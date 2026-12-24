// SPDX-License-Identifier: MIT

// The daily spend ceilings, as one shape. Split from governor.go (Phase 3.6).

package governor

import (
	"fmt"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/event"
)

// budgetScope is one daily spend ceiling. Three of them exist — the daemon-wide
// cap, the per-task-type cap (M1.zz), and a named agent's own cap (M793) — and
// they were three separate shapes: two returned (exceeded, spent, ceiling)
// triples that each caller unpacked and journaled itself, while the third was
// written inline in the middle of the pre-flight cascade. The result was three
// nearly-identical event payloads that had already drifted: the global one was
// the only one without a "scope" field, so a consumer filtering by scope
// silently saw no global-budget events at all.
//
// All three are the same decision: read today's spend for a scope under the
// rollover lock, compare it to that scope's ceiling, and on breach journal
// budget.exceeded and refuse. One shape, three instances.
type budgetScope struct {
	// Name is the scope's identity in the journal payload.
	Name string
	// Limits reports this scope's spend and ceiling for the request, and
	// whether the scope applies at all (a request with no TaskType has no
	// per-task ceiling; an unnamed agent has no agent ceiling). Reads happen
	// under g.mu after rollover so the decision is a consistent snapshot.
	Limits func(g *Governor, req *llm.CompletionRequest) (spent, ceiling int64, applies bool)
	// Detail adds the scope's identifying field to the journal payload
	// ("task_type", "agent"). Nil for the daemon-wide scope, which has none.
	Detail func(req *llm.CompletionRequest) (key, value string)
	// Err builds the refusal, wrapping this scope's sentinel error so callers
	// can still distinguish which ceiling stopped them.
	Err func(req *llm.CompletionRequest, spent, ceiling int64) error
}

// budgetScopes are checked in widening-to-narrowing order: the daemon-wide cap
// first (if the daemon is out of money, nothing else matters), then the task
// type's, then the individual agent's.
//
// Every one of these is a SOFT cap, not a reservation. The check and the later
// recordUsage are separate critical sections with the provider call between
// them, so N concurrent calls can all observe headroom, all proceed, and
// together overshoot by up to (N-1) calls' worth. That is the intended design
// for a $20/day-class cap with bounded per-call cost — reaffirmed 2026-06 — a
// hard cap would need a pessimistic pre-call cost estimate and would reject
// valid calls near the ceiling, which is the worse trade.
var budgetScopes = []budgetScope{
	{
		Name: "global",
		Limits: func(g *Governor, _ *llm.CompletionRequest) (int64, int64, bool) {
			g.mu.Lock()
			g.rolloverIfNeededLocked()
			ceiling := g.effectiveCeilingLocked()
			spent := g.spentToday.Load()
			g.mu.Unlock()
			return spent, ceiling, ceiling > 0
		},
		Err: func(_ *llm.CompletionRequest, spent, ceiling int64) error {
			return fmt.Errorf("%w (%s; the limit can be changed in Mission Control or with `agt budget set`)", ErrBudgetExceeded, ofLimit(spent, ceiling))
		},
	},
	{
		Name: "task",
		Limits: func(g *Governor, req *llm.CompletionRequest) (int64, int64, bool) {
			if req.TaskType == "" || len(g.cfg.TaskBudgets) == 0 {
				return 0, 0, false
			}
			ceiling, ok := g.cfg.TaskBudgets[req.TaskType]
			if !ok || ceiling <= 0 {
				return 0, 0, false
			}
			g.mu.Lock()
			g.rolloverIfNeededLocked()
			spent := g.spentByTaskToday[req.TaskType]
			g.mu.Unlock()
			return spent, ceiling, true
		},
		Detail: func(req *llm.CompletionRequest) (string, string) { return "task_type", req.TaskType },
		Err: func(req *llm.CompletionRequest, spent, ceiling int64) error {
			return fmt.Errorf("%w (task %s: %s)", ErrTaskBudgetExceeded, req.TaskType, ofLimit(spent, ceiling))
		},
	},
	{
		Name: "agent",
		Limits: func(g *Governor, req *llm.CompletionRequest) (int64, int64, bool) {
			if req.Agent == "" || req.AgentDailyCeilingMc <= 0 {
				return 0, 0, false
			}
			g.mu.Lock()
			g.rolloverIfNeededLocked()
			spent := g.spentByAgentToday[req.Agent]
			g.mu.Unlock()
			return spent, req.AgentDailyCeilingMc, true
		},
		Detail: func(req *llm.CompletionRequest) (string, string) { return "agent", req.Agent },
		Err: func(req *llm.CompletionRequest, spent, ceiling int64) error {
			return fmt.Errorf("%w (agent %s: %s)", ErrAgentBudgetExceeded, req.Agent, ofLimit(spent, ceiling))
		},
	},
}

// ofLimit is what the person whose work stopped reads.
func ofLimit(spent, ceiling int64) string {
	return fmt.Sprintf("$%.2f of $%.2f spent today, starts over at midnight UTC", float64(spent)/microcentsPerDollar, float64(ceiling)/microcentsPerDollar)
}

// evalBudgetScope is the single evaluation path for one ceiling: apply the
// scope's limits to the request and decide. A scope that does not apply reports
// "not exceeded" with a zero ceiling, which is what makes an unconfigured cap a
// no-op rather than a refusal.
func (g *Governor) evalBudgetScope(scope budgetScope, req *llm.CompletionRequest) (exceeded bool, spent, ceiling int64) {
	spent, ceiling, applies := scope.Limits(g, req)
	if !applies {
		return false, spent, 0
	}
	return spent >= ceiling, spent, ceiling
}

// The single-scope probes the budget tests drive — budgetScopeNamed,
// budgetExceeded, taskBudgetExceeded — live in budget_boundary_internal_test.go.
// They were here until 2026-08-12, described as "kept as a named helper because
// it is the boundary the budget tests drive directly", which was true and is
// exactly why no binary reached them: production goes through gateBudgets,
// which walks the whole table. Test-only helpers now sit with their tests.

// gateBudgets refuses the call if any applicable ceiling is already spent.
func (g *Governor) gateBudgets(req *llm.CompletionRequest) error {
	for _, scope := range budgetScopes {
		exceeded, spent, ceiling := g.evalBudgetScope(scope, req)
		if !exceeded {
			continue
		}
		payload := map[string]any{
			"scope":              scope.Name,
			"spent_microcents":   spent,
			"ceiling_microcents": ceiling,
		}
		if scope.Detail != nil {
			key, value := scope.Detail(req)
			payload[key] = value
		}
		g.publish(event.Spec{
			Subject:       "governor.budget",
			Kind:          event.KindBudgetExceeded,
			Actor:         "governor",
			CorrelationID: req.CorrelationID,
			Payload:       payload,
		})
		return scope.Err(req, spent, ceiling)
	}
	return nil
}
