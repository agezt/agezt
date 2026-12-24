// SPDX-License-Identifier: MIT

package governor_test

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/governor"
	"github.com/agezt/agezt/kernel/journal"
	"github.com/agezt/agezt/plugins/providers/mock"
)

// spender is a governor whose every call costs $1.05 (100k in, 50k out).
func spender(t *testing.T, j *journal.Journal, ceiling int64, now func() time.Time) *governor.Governor {
	t.Helper()
	reg := governor.NewRegistry()
	answer := llm.CompletionResponse{Message: llm.Message{Role: llm.RoleAssistant, Content: "ok"},
		StopReason: llm.StopEndTurn, Usage: llm.Usage{InputTokens: 100_000, OutputTokens: 50_000, Model: "claude-sonnet-4-6"}}
	if err := reg.Register(&governor.ProviderInfo{Name: "mock", AuthMode: governor.AuthAPIKey,
		Provider: mock.New(answer, answer, answer, answer, answer, answer)}); err != nil {
		t.Fatal(err)
	}
	g, err := governor.New(governor.Config{Registry: reg, DailyCeilingMicrocents: ceiling, Now: now,
		TaskBudgets: map[string]int64{"plan": 1_500_000_000}})
	if err != nil {
		t.Fatal(err)
	}
	g.SetBus(bus.New(j))
	return g
}

func spend(g *governor.Governor, agent, task string, agentCap int64) error {
	_, err := g.Complete(context.Background(), llm.CompletionRequest{Model: "claude-sonnet-4-6", Agent: agent, TaskType: task, AgentDailyCeilingMc: agentCap})
	return err
}

func TestARestartKeepsTodaysSpend(t *testing.T) {
	j, err := journal.Open(t.TempDir(), journal.Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer j.Close()
	first := spender(t, j, 3_000_000_000, time.Now)
	for range 2 {
		if err := spend(first, "ada", "plan", 0); err != nil {
			t.Fatal(err)
		}
	}
	spent := first.SpentMicrocents()
	if spent < 2_000_000_000 {
		t.Fatalf("the test spends too little: %d", spent)
	}

	second := spender(t, j, 3_000_000_000, time.Now)
	if err := second.RestoreSpend(j.RangeBack); err != nil {
		t.Fatal(err)
	}
	if got := second.SpentMicrocents(); got != spent {
		t.Errorf("spent today is %d after a restart, want %d", got, spent)
	}
	if err := spend(second, "ada", "", 2_000_000_000); !errors.Is(err, governor.ErrAgentBudgetExceeded) {
		t.Errorf("the agent's own limit started over: %v", err)
	}
	if err := spend(second, "", "plan", 0); !errors.Is(err, governor.ErrTaskBudgetExceeded) {
		t.Errorf("the task's limit started over: %v", err)
	}
	if err := spend(second, "bob", "", 0); err != nil {
		t.Errorf("there was room left: %v", err)
	}
	if err := spend(second, "bob", "", 0); !errors.Is(err, governor.ErrBudgetExceeded) {
		t.Errorf("the day's limit started over: %v", err)
	}

	// Yesterday's spend is not today's.
	tomorrow := spender(t, j, 3_000_000_000, func() time.Time { return time.Now().Add(24 * time.Hour) })
	if err := tomorrow.RestoreSpend(j.RangeBack); err != nil {
		t.Fatal(err)
	}
	if got := tomorrow.SpentMicrocents(); got != 0 {
		t.Errorf("%d was carried into the next day", got)
	}
}

func TestOneWarningAtEightyPercent(t *testing.T) {
	j, err := journal.Open(t.TempDir(), journal.Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer j.Close()
	g := spender(t, j, 5_000_000_000, time.Now) // calls end at 1.05, 2.10, 3.15, 4.20, 5.25
	for i := range 5 {
		if err := spend(g, "ada", "", 2_200_000_000*int64(i/2*10+1)); err != nil {
			t.Fatal(i, err)
		}
	}
	scopes := map[string]int{}
	if err := j.Range(func(e *event.Event) error {
		if e.Kind == event.KindBudgetNearLimit {
			var p struct {
				Scope   string `json:"scope"`
				Agent   string `json:"agent"`
				Spent   int64  `json:"spent_microcents"`
				Ceiling int64  `json:"ceiling_microcents"`
			}
			if err := json.Unmarshal(e.Payload, &p); err != nil {
				return err
			}
			scopes[p.Scope+p.Agent]++
			if p.Spent < p.Ceiling/5*4 || p.Ceiling == 0 {
				t.Errorf("warned at %d of %d", p.Spent, p.Ceiling)
			}
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if scopes["global"] != 1 || scopes["agentada"] != 1 || len(scopes) != 2 {
		t.Errorf("warnings: %v, want one for the day and one for the agent", scopes)
	}
}

func TestDailyCeilingText(t *testing.T) {
	for text, want := range map[string]int64{
		"": governor.DefaultDailyCeilingMicrocents, " $1.50 ": 1_500_000_000, "0": 0, "0.001": 1_000_000, "250": 250_000_000_000,
	} {
		got, err := governor.ParseDailyCeiling(text)
		if err != nil || got != want {
			t.Errorf("%q is %d (%v), want %d", text, got, err, want)
		}
		if back, err := governor.ParseDailyCeiling(governor.FormatDailyCeiling(want)); err != nil || back != want {
			t.Errorf("%d reads back as %d (%v)", want, back, err)
		}
	}
	for _, text := range []string{"-1", "abc", "NaN", "Inf", "1e30"} {
		if got, err := governor.ParseDailyCeiling(text); err == nil {
			t.Errorf("%q was taken as %d", text, got)
		}
	}
}
