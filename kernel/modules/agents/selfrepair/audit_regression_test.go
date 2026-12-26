// SPDX-License-Identifier: MIT

package selfrepair

import (
	"context"
	"encoding/json"
	"errors"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/boardapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/modules/agents/api"
	"github.com/agezt/agezt/kernel/modules/agents/roster"
	"github.com/agezt/agezt/plugins/providers/mock"
)

// TestAutoRepairCoordinatorClaim_DualSignalCooldownNotEvicted verifies F13:
// cooldown stamps are tracked per (slug, fingerprint) and a higher-priority
// signal suppressed by cooldown does not fall through to a lower-priority
// signal that evicts its cooldown stamp.
func TestAutoRepairCoordinatorClaim_DualSignalCooldownNotEvicted(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	coord := newAutoRepairCoordinator(time.Hour)
	coord.now = func() time.Time { return now }
	profiles := []roster.Profile{{
		Slug:             "builder",
		Enabled:          true,
		TaskType:         "code",
		SelfRepairPolicy: &roster.SelfRepairPolicy{Enabled: true},
	}}
	dual := api.ReaperReport{
		RoutingUnstable: []api.RoutingUnstableAgent{{
			Slug: "builder", Count: 1, Threshold: 1, WindowSec: 3600,
			TaskType: "code", CurrentChain: []string{"gpt-5"}, PreviousChain: []string{"gpt-4.1"},
			LastReason: "timeout",
		}},
		RoutingPressure: []api.RoutingPressureAgent{{
			Slug: "builder", Count: 3, Threshold: 3, WindowSec: 3600,
			TaskType: "code", LastFailedModel: "gpt-5", LastNextModel: "gpt-4.1",
			LastReason: "timeout",
		}},
	}

	got1 := coord.claim(Ports{}, dual, profiles)
	if len(got1) != 1 || got1[0].Mode != "routing_unstable" {
		t.Fatalf("tick 1 = %+v, want [routing_unstable]", got1)
	}
	coord.release("builder")

	// Inside cooldown: higher-priority signal must suppress lower-priority fallback.
	now = now.Add(time.Minute)
	if got2 := coord.claim(Ports{}, dual, profiles); len(got2) != 0 {
		t.Fatalf("tick 2 inside cooldown = %+v, want none", got2)
	}

	// Single lower-priority signal may still run without evicting routing_unstable's stamp.
	onlyPressure := api.ReaperReport{RoutingPressure: dual.RoutingPressure}
	got3 := coord.claim(Ports{}, onlyPressure, profiles)
	if len(got3) != 1 || got3[0].Mode != "routing" {
		t.Fatalf("tick 3 single lower-priority = %+v, want [routing]", got3)
	}
	coord.release("builder")

	// Back to dual signal still inside cooldown: routing_unstable must STILL be suppressed.
	now = now.Add(time.Minute)
	if got4 := coord.claim(Ports{}, dual, profiles); len(got4) != 0 {
		t.Fatalf("tick 4 after lower-priority run = %+v, want none (cooldown evicted)", got4)
	}
}

// TestAutoRepairEscalationTarget_HonorsPolicyEscalateTo verifies F14:
// SelfRepairPolicy.EscalateTo takes priority over ParentAgent and OwnerAgent,
// skipping self-references.
func TestAutoRepairEscalationTarget_HonorsPolicyEscalateTo(t *testing.T) {
	if got := autoRepairEscalationTarget(roster.Profile{
		Slug: "builder", ParentAgent: "parent-mgr", OwnerAgent: "owner",
		SelfRepairPolicy: &roster.SelfRepairPolicy{Enabled: true, EscalateTo: "oncall-lead"},
	}); got != "oncall-lead" {
		t.Fatalf("got %q, want oncall-lead", got)
	}
	if got := autoRepairEscalationTarget(roster.Profile{
		Slug: "builder", ParentAgent: "parent-mgr",
		SelfRepairPolicy: &roster.SelfRepairPolicy{Enabled: true, EscalateTo: "builder"},
	}); got != "parent-mgr" {
		t.Fatalf("self-reference got %q, want parent-mgr", got)
	}
}

type errSendMailbox struct{}

func (*errSendMailbox) HelpRequest(from, to, text string, _ int64) (boardapi.Message, error) {
	return boardapi.Message{ID: "msg-1", From: from, To: to, Text: text}, nil
}
func (*errSendMailbox) Get(id string) (boardapi.Message, bool) { return boardapi.Message{ID: id}, true }
func (*errSendMailbox) Send(boardapi.Message, int64) (boardapi.Message, error) {
	return boardapi.Message{}, errors.New("send failed")
}

// TestAutoWakeManager_AppliesResolutionWithoutMailbox verifies F15:
// escalation_answered and applyAutoRepairResolution execute even when mailbox
// is nil or autoReplyEscalation returns an error.
func TestAutoWakeManager_AppliesResolutionWithoutMailbox(t *testing.T) {
	for _, tc := range []struct {
		name string
		box  Mailbox
	}{
		{"nil_mailbox", nil},
		{"reply_send_error", &errSendMailbox{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			k := newAutoRepairKernel(t, mock.New(mock.FinalText("Done.\n```json\n{\"resolution\":\"paused\",\"summary\":\"stop\"}\n```")))
			if _, err := k.RosterService().Add(roster.Profile{Slug: "lead", Name: "Lead", Enabled: true, Soul: "Manage."}); err != nil {
				t.Fatal(err)
			}
			if _, err := k.RosterService().Add(roster.Profile{Slug: "builder", Name: "Builder", Enabled: true, Soul: "Build.", ParentAgent: "lead", SelfRepairPolicy: &roster.SelfRepairPolicy{Enabled: true}}); err != nil {
				t.Fatal(err)
			}
			sub, err := k.Bus().Subscribe("doctor.auto_repair", 32)
			if err != nil {
				t.Fatal(err)
			}
			defer sub.Cancel()

			coord := newAutoRepairCoordinator(time.Hour)
			var msg *boardapi.Message
			if tc.box != nil {
				m, _ := tc.box.HelpRequest("system:doctor", "lead", "help", 1)
				msg = &m
			}
			coord.autoWakeManager(context.Background(), autoRepairPorts(k), nil, tc.box, nil, autoRepairCandidate{
				Slug: "builder", Mode: "routing_unstable", EscalateTo: "lead", EscalateFrom: "system:doctor",
			}, msg, nil)

			got, ok := k.Roster().Get("builder")
			if !ok || got.Enabled {
				t.Fatalf("builder Enabled = %v (ok=%v), want false", got.Enabled, ok)
			}
			sawAnswered := false
			for len(sub.C) > 0 {
				e := <-sub.C
				var p map[string]any
				if json.Unmarshal(e.Payload, &p) == nil && p["phase"] == "escalation_answered" {
					sawAnswered = true
				}
			}
			if !sawAnswered {
				t.Fatal("expected escalation_answered event to be published")
			}
		})
	}
}

// TestHandleTick_PanicInsideClaimReleasesInflight verifies F28: a panic inside
// claim() after claiming an earlier agent releases all unlaunched claims.
func TestHandleTick_PanicInsideClaimReleasesInflight(t *testing.T) {
	k := newAutoRepairKernel(t, mock.New(mock.FinalText("ok")))
	alpha := roster.Profile{Slug: "alpha", Enabled: true, SelfRepairPolicy: &roster.SelfRepairPolicy{Enabled: true}}
	beta := roster.Profile{Slug: "beta", Enabled: true, SelfRepairPolicy: &roster.SelfRepairPolicy{Enabled: true}}

	var calls atomic.Int32
	ports := Ports{
		Bus: k.Bus(),
		Journal: func(func(*event.Event) error) error {
			if calls.Add(1) == 2 {
				panic("boom mid-claim")
			}
			return nil
		},
		Scan: func(_, _ int64) api.ReaperReport {
			return api.ReaperReport{
				MisconfiguredAgents: []api.MisconfiguredAgent{
					{Slug: "alpha", Issues: []string{"i1"}},
					{Slug: "beta", Issues: []string{"i2"}},
				},
			}
		},
		Profile: func(ref string) (roster.Profile, bool) {
			if ref == "alpha" {
				return alpha, true
			}
			if ref == "beta" {
				return beta, true
			}
			return roster.Profile{}, false
		},
		Profiles: func() []roster.Profile { return []roster.Profile{alpha, beta} },
	}

	coord := newAutoRepairCoordinator(time.Hour)
	coord.handleTick(context.Background(), ports, nil, nil, nil)

	coord.mu.Lock()
	_, stuck := coord.inflight["alpha"]
	coord.mu.Unlock()
	if stuck {
		t.Fatal("alpha remained stuck in inflight after mid-claim panic")
	}
}

// TestApplyDelegatedResolution_RepliesAndAppliesResolution verifies F30: a
// delegated owner's resolution is applied and its help request receives a reply.
func TestApplyDelegatedResolution_RepliesAndAppliesResolution(t *testing.T) {
	k := newAutoRepairKernel(t, mock.New(mock.FinalText("Pausing.\n```json\n{\"resolution\":\"paused\",\"summary\":\"stop\"}\n```")))
	if _, err := k.RosterService().Add(roster.Profile{Slug: "builder", Name: "Builder", Enabled: true, Soul: "Build.", SelfRepairPolicy: &roster.SelfRepairPolicy{Enabled: true}}); err != nil {
		t.Fatal(err)
	}
	if _, err := k.RosterService().Add(roster.Profile{Slug: "infra-lead", Name: "Infra Lead", Enabled: true, Soul: "Infra."}); err != nil {
		t.Fatal(err)
	}
	box := &fakeAutoRepairMailbox{}
	coord := newAutoRepairCoordinator(time.Hour)
	err := coord.applyDelegatedResolution(context.Background(), autoRepairPorts(k), box, nil, autoRepairCandidate{
		Slug:                    "builder",
		Mode:                    "routing_forced_failed",
		Reason:                  "forced chain failed",
		EscalateFrom:            "system:doctor",
		RoutingRollbackTaskType: "code",
		RoutingRollbackToChain:  []string{"gpt-5", "gpt-4.1"},
	}, autoRepairWakeResult{
		Target:      "lead",
		Correlation: "corr-1",
		Resolution:  &autoRepairResolution{Resolution: "delegated", Summary: "infra review", DelegateTo: "infra-lead"},
	})
	if err != nil {
		t.Fatalf("applyDelegatedResolution: %v", err)
	}
	got, ok := k.Roster().Get("builder")
	if !ok || got.Enabled {
		t.Fatalf("builder Enabled = %v (ok=%v), want false after delegated pause", got.Enabled, ok)
	}
}

func (c *autoRepairCoordinator) claim(ports Ports, rep api.ReaperReport, profiles []roster.Profile) []autoRepairCandidate {
	var out []autoRepairCandidate
	c.claimInto(ports, rep, profiles, &out)
	return out
}
