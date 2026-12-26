// SPDX-License-Identifier: MIT

package schedule

import (
	"context"
	"math"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/cadenceapi"
)

func TestEditTarget_EnforcesAgentToolDenyWhenTargetUnchanged(t *testing.T) {
	host := AdmissionHost{
		Agent: func(slug string) (agentapi.Profile, bool) {
			return agentapi.Profile{Slug: "restricted", Enabled: true, ToolDeny: []string{"shell"}}, slug == "restricted"
		},
		Tool: func(name string) bool { return name == "shell" },
	}
	adm := NewAdmission(host)
	_, err := adm.EditTarget(EditTargetInput{
		Current:      cadenceapi.Entry{Target: cadenceapi.TargetTool, Tool: "shell"},
		Agent:        "restricted",
		AgentPresent: true,
	})
	if err == nil {
		t.Fatal("expected agent tool denylist error when editing agent on existing tool schedule")
	}
}

func TestServiceTest_NilReaderReturnsError(t *testing.T) {
	svc := New(nil, Host{}, nil)
	if _, err := svc.Test(context.Background(), TestInput{ID: "any", Count: 5}); err == nil {
		t.Fatal("expected errNoScheduleLibrary instead of panic")
	}
}

func TestCreation_ModeOnceRejectsOutOfRangeFloat(t *testing.T) {
	c := NewCreation(nil, time.Now)
	// Test with non-nil store check only; let's use a stub store so we exercise ModeOnce bounds.
	_ = c
	st := &auditOnceStore{}
	c2 := NewCreation(st, time.Now)
	for _, bad := range []float64{1e20, math.NaN(), math.Inf(1), math.Inf(-1)} {
		if _, err := c2.Create(context.Background(), CreateInput{
			Cadence: CreateCadence{Mode: cadenceapi.ModeOnce, OnceAt: bad},
		}); err == nil {
			t.Fatalf("OnceAt=%v must be rejected", bad)
		}
	}
}

type auditOnceStore struct{ CreationStore }

func (auditOnceStore) AddOnce(string, time.Time, string, string, time.Time) (cadenceapi.Entry, error) {
	return cadenceapi.Entry{}, nil
}
