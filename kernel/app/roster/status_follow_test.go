// SPDX-License-Identifier: MIT

package roster

import (
	"fmt"
	"math/rand/v2"
	"reflect"
	"testing"

	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/journal"
)

// randomSpec is an event that means something to the status, about one of a few agents.
func randomSpec(rnd *rand.Rand, runs int) event.Spec {
	agent := []string{"a", "b", "c", "stranger"}[rnd.IntN(4)]
	corr := fmt.Sprint("run-", rnd.IntN(runs))
	book := map[string]any{"trigger_contract": fmt.Sprint("t", rnd.IntN(9))}
	msg := map[string]any{"id": fmt.Sprint("m", rnd.IntN(4)), "from": "b", "to": agent}
	pick := []event.Spec{
		{Kind: event.KindTaskReceived, Payload: map[string]any{"agent": agent, "intent": corr, "wake_source": "x"}},
		{Kind: event.KindTaskCompleted, Payload: map[string]any{"iters": 2}},
		{Kind: event.KindTaskFailed, Payload: map[string]any{"reason": "error"}},
		{Kind: event.KindLLMRequest, Payload: map[string]any{"model": "m", "iter": 1}},
		{Kind: event.KindLLMResponse, Payload: map[string]any{"tool_calls": rnd.IntN(2)}},
		{Kind: event.KindToolInvoked, Payload: map[string]any{"tool": "shell"}},
		{Kind: event.KindRunSteered, Payload: map[string]any{"directive": "left"}},
		{Kind: event.KindPolicyDecision, Payload: map[string]any{"allow": rnd.IntN(2) == 0, "tool": "http", "reason": corr}},
		{Kind: event.KindProviderFallback, Payload: map[string]any{"scope": "model-chain", "failed_model": []string{"m1", "m2"}[rnd.IntN(2)], "next_model": "m3", "reason": corr}},
		{Kind: event.KindProviderFallback, Payload: map[string]any{"failed": "p"}},
		{Kind: event.KindAgentRetry, Payload: map[string]any{"agent": []string{agent, ""}[rnd.IntN(2)], "reason": corr, "next_attempt": 1, "max_attempts": 3}},
		{Kind: event.KindScheduleFired, Payload: map[string]any{"agent": agent, "schedule_id": corr, "autonomy_runbook": book}},
		{Kind: event.KindStandingFired, Payload: map[string]any{"agent": agent, "id": corr, "trigger_subject": "board.to." + agent, "trigger_payload": msg, "autonomy_runbook": book}},
		{Kind: event.KindSubAgentSpawned, Payload: map[string]any{"agent": agent, "child_correlation": corr, "autonomy_runbook": book}},
		{Subject: "doctor.auto_repair", Kind: event.KindInfo, Payload: map[string]any{"agent": agent, "target_agent": "b", "phase": []string{"queued", "completed", "escalation_woke"}[rnd.IntN(3)], "fingerprint": fmt.Sprint("f", rnd.IntN(3)), "autonomy_runbook": book}},
		{Subject: "agent.wake", Kind: event.KindInfo, Payload: map[string]any{"agent": agent, "phase": "requested", "reason": corr, "autonomy_runbook": book}},
		{Subject: "agent.retire", Kind: event.KindInfo, Payload: map[string]any{"agent": agent}},
		{Kind: event.KindMemoryWritten, Payload: map[string]any{"actor": agent, "action": "add", "subject": corr}},
		{Kind: event.KindBoardPosted, Payload: map[string]any{"from": agent, "topic": corr}},
		{Kind: event.KindRosterUpdated, Payload: map[string]any{"slug": agent, "action": "paused"}},
		{Kind: "pulse.tick", Payload: map[string]any{"agent": agent}},
	}
	s := pick[rnd.IntN(len(pick))]
	s.Actor, s.CorrelationID = "test", corr
	if s.Subject == "" {
		s.Subject = "test"
	}
	return s
}

// However the events come in, the kept status is the one that the whole history gives.
func TestTheKeptStatusIsTheWholeHistorys(t *testing.T) {
	all := []agentapi.Profile{{Slug: "a", Model: "m1"}, {Slug: "b", Model: "m9", Fallbacks: []string{"m3"}}, {Slug: "c"}}
	for seed := range uint64(6) {
		rnd := rand.New(rand.NewPCG(seed, 7))
		j, err := journal.Open(t.TempDir(), journal.Options{SegmentBytes: 20_000})
		if err != nil {
			t.Fatal(err)
		}
		rows := func() ([]RunRow, error) {
			return []RunRow{
				{CorrelationID: "run-1", Agent: "a", StartedUnixMS: 1}, {CorrelationID: "run-2", Agent: "a", StartedUnixMS: 2},
				{CorrelationID: "run-3", Agent: "b", StartedUnixMS: 1}, {CorrelationID: "run-4", Agent: "c", Completed: true},
			}, nil
		}
		for step := range 25 {
			for range rnd.IntN(30) {
				if _, err := j.Append(randomSpec(rnd, 8)); err != nil {
					t.Fatal(err)
				}
			}
			profiles := all
			if step > 8 && step < 14 {
				profiles = all[:2] // an agent is removed, and comes back
			}
			var kept, whole StatusSnapshot
			CollectJournalStatus(StatusSources{Journal: j, Runs: rows}, profiles, 0, &kept)
			CollectJournalStatus(StatusSources{Journal: struct{ journal.Ranger }{j}, Runs: rows}, profiles, 0, &whole)
			if !reflect.DeepEqual(kept, whole) {
				t.Fatalf("seed %d step %d:\nkept  %+v\nwhole %+v", seed, step, kept, whole)
			}
		}
		j.Close()
	}
}
