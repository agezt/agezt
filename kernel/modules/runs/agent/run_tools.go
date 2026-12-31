// SPDX-License-Identifier: MIT

package agent

// Provenance: Agent run-tools: toolJob + runState types + newRunState +
//             executeToolJobs + invokeToolJob + finalizeToolJobs +
//             policyDecisionPayload. Code extracted from run_tools.go during the
//             Day-127 god-file split. Public API unchanged.

import (
	"strings"
	"sync/atomic"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/contract/toolphaseapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/platform/toolpipeline"
)

// The loop's tool turn, extracted from Run (refactor Phase 3.2).
//
// A model turn that requests tools moves through three phases (M880):
//
//	gate     — sequentially, in call order: availability, schema, loop guard,
//	           policy, memo. Journals policy.decision / tool.invoked, so the
//	           audit trail and any HITL approval prompts stay deterministic.
//	execute  — the allowed invocations run, concurrently when the turn carries
//	           more than one (bounded by MaxParallelTools).
//	finalize — classify, journal tool.result, and append the tool messages in
//	           the ORIGINAL call order, so the conversation the model sees is
//	           identical to what a fully sequential build would have produced.
//
// The phases share mutable per-run state (the loop guard's call counts, the
// policy denial tallies, the observation cache, and the untrusted-observation
// taint) which lives in runState below — deliberately together, because the
// prompt-injection causal window is a two-sided invariant (finalize records WHEN
// a directive-like observation arrived; gate decides whether a proposed action is
// still inside the window) and reviewing it used to mean reading 300 interleaved
// lines of the loop body.

// maxToolDenials is how many policy refusals a tool gets before it stops being
// offered to the model at all (M605). A hard-deny counts as all of them at once.
const maxToolDenials = 2

// toolJob is one requested tool call as it moves through the three phases.
// A nil `tool` after gating means the call was refused/short-circuited and its
// synthesized `result` is already final — execute skips it, finalize journals it.
type toolJob struct {
	tc           llm.ToolCall
	tool         toolapi.Tool // non-nil ⇒ execute runs it
	result       toolapi.Result
	invokeErr    error
	toolTimedOut bool
	panicked     bool
	skipped      bool // admitted but not executed after an earlier sequential panic
	memoEligible bool
	memoHit      bool
	memoSource   *toolJob
	repeat       bool         // refused: this exact call was made too often
	helperRead   atomic.Bool  // what this call started read text from outside
	runRead      *atomic.Bool // the run's own mark, for helpers in the background
}

// runState is the mutable state one run carries across its iterations. Hoisted
// out of Run's body so each piece has a name and a documented invariant instead
// of being one of a dozen loop-locals captured by closures.
type runState struct {
	cfg     LoopConfig
	publish func(kind event.Kind, suffix string, payload any) (*event.Event, error)

	// The conversation is deliberately NOT held here: the loop appends to it from
	// several places (steering, the model turn, auto-continue) and compaction
	// rewrites it wholesale, so a second copy in this struct would be a
	// dual-source-of-truth waiting to silently drop a turn. finalizeToolJobs
	// takes it and returns it instead.

	// callCounts counts how many times each exact (tool, input) has been
	// requested in this run, for the M116 loop guard.
	callCounts map[string]int

	// badCalls counts the same for calls that never got as far as the loop guard: a tool
	// that is not there, or input that the schema refuses.
	badCalls map[string]int

	// repeatTurns counts the turns in a row in which every call was refused as a repeat.
	repeatTurns int

	// observations holds the last successful output per exact (tool, input) so a
	// repeated observation can be delivered to the model as a delta (CH-04).
	observations map[string]string

	// toolDenials counts policy refusals per tool this run (M605). Once a tool
	// reaches maxToolDenials — or is hard-denied even once — it is dropped from
	// the set offered to the model, so it stops burning iterations (and tokens)
	// requesting a call the policy will always refuse. The M116 guard only
	// catches an identical (tool,input) repeat; this catches the same tool
	// retried with new inputs.
	toolDenials map[string]int

	// --- prompt-injection causal window (M-injection) -----------------------
	// untrustedTaint carries external-observation provenance forward to policy.
	// It is set by the tool-result boundary, NOT by the model, so a hostile web
	// page cannot erase that it was the source of a downstream proposal.
	untrustedTaint UntrustedObservationTaint
	// helperRead is set by an agent that this run started, once it read text from outside.
	helperRead atomic.Bool
	// directiveObsIter is the iteration at which the most recent directive-like
	// untrusted observation arrived (-1 = none yet).
	directiveObsIter int
	// directiveWindow is how many iterations after that observation the gate
	// still treats a proposed action as potentially caused by it.
	directiveWindow int
}

func newRunState(cfg LoopConfig, publish func(event.Kind, string, any) (*event.Event, error)) *runState {
	cfg.ToolPhases = loopToolPhases(cfg)
	s := &runState{
		cfg:              cfg,
		publish:          publish,
		callCounts:       map[string]int{},
		badCalls:         map[string]int{},
		observations:     map[string]string{},
		toolDenials:      map[string]int{},
		directiveObsIter: -1,
		directiveWindow:  resolveDirectiveWindow(cfg),
	}
	if len(cfg.PriorMessages) > 0 {
		// A run that goes on, after a restart or in another attempt, may have read text
		// from outside before, and a compacted conversation does not show it any more.
		// Take it that it did.
		s.untrustedTaint.Sources = []string{"an earlier part of this run"}
		s.recallDirective(cfg.PriorMessages, cfg.StartIter)
	}
	return s
}

// recallDirective opens the causal window again when the conversation with which a run goes
// on ends with an injection-shaped observation. Without it an error or a restart right after
// such a page let the next action pass that the gate would have stopped. A turn without a
// call took no action, so it does not make the observation older.
func (s *runState) recallDirective(prior []llm.Message, startIter int) {
	age := 0
	for i := len(prior) - 1; i >= 0 && age < s.directiveWindow; i-- {
		m := prior[i]
		if m.Role == llm.RoleAssistant && len(m.ToolCalls) > 0 {
			if !s.onlyLoadsTools(m.ToolCalls) {
				age++
			}
			continue
		}
		if m.Role != llm.RoleTool || !strings.HasPrefix(m.Content, untrustedHeader) {
			continue
		}
		if matches := directiveLikeMatches(m.Content); len(matches) > 0 || strings.Contains(m.Content, directiveNote) {
			s.untrustedTaint.DirectiveLike = true
			s.untrustedTaint.Matches = appendUnique(s.untrustedTaint.Matches, matches...)
			s.directiveObsIter = max(0, startIter-1-age)
			return
		}
	}
}

// Standalone loops and phase-level callers retain the canonical engine.
func loopToolPhases(cfg LoopConfig) toolphaseapi.Phases {
	if cfg.ToolPhases != nil {
		return cfg.ToolPhases
	}
	return toolpipeline.NewInvoker(toolpipeline.Dependencies{}).(toolphaseapi.Phases)
}

// directiveActive reports whether a directive-like untrusted observation is
// still close enough (in iterations) to have plausibly caused an action proposed
// at `iter`. Provenance (Sources/Matches) is ALWAYS carried for audit; only this
// gating flag decays — so one suspicious search early in a run stops forcing
// approval on every later action (the run-wide-sticky-taint fix), while an
// action taken right after the injection is still gated.
func (s *runState) directiveActive(iter int) bool {
	return s.directiveObsIter >= 0 && iter-s.directiveObsIter <= s.directiveWindow
}

// onlyLoadsTools reports a turn that did no more than look at the tools it has.
func (s *runState) onlyLoadsTools(calls []llm.ToolCall) bool {
	for _, call := range calls {
		if t, ok := s.cfg.Tools[call.Name]; !ok || !t.Definition().LoadsTools {
			return false
		}
	}
	return len(calls) > 0
}

// tookNoAction keeps the causal window open over a turn in which nothing could run: an
// empty reply, one that was cut off, or one that only loaded tools. Else such a turn would use the window up, and the
// action after it would pass.
func (s *runState) tookNoAction() {
	if s.directiveObsIter >= 0 {
		s.directiveObsIter++
	}
}

// offeredTools drops the tools the policy has repeatedly refused this run
// (M605). A no-op until a tool crosses the threshold, so the common case
// allocates nothing and returns the caller's slice unchanged.
func (s *runState) offeredTools(tools []toolapi.ToolDef) []toolapi.ToolDef {
	if len(s.toolDenials) == 0 {
		return tools
	}
	filtered := make([]toolapi.ToolDef, 0, len(tools))
	for _, t := range tools {
		if s.toolDenials[t.Name] >= maxToolDenials {
			continue
		}
		filtered = append(filtered, t)
	}
	return filtered
}

// gateToolCalls is phase 1: decide, in call order, which of this turn's calls
// may run. Every rejection path synthesizes the Result the model will see and
// leaves job.tool nil. Returns an error only for run-terminal conditions (a
// cancelled context, a failed journal publish) — a refused call is not an error.
