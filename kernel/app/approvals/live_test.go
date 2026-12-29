// SPDX-License-Identifier: MIT

package approvals

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/approval"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/platform/schema"
)

type fakeBroker struct {
	pending  []approval.Request
	err      error
	resolved []string
	forRun   []string
}

func (f *fakeBroker) Get(id string) (approval.Request, bool) {
	for _, r := range f.pending {
		if r.ID == id {
			return r, true
		}
	}
	return approval.Request{}, false
}
func (f *fakeBroker) AllowForRun(corr, capability string) {
	f.forRun = append(f.forRun, corr+"|"+capability)
}

func (f *fakeBroker) Pending() []approval.Request { return f.pending }
func (f *fakeBroker) Resolve(id string, d approval.Decision, reason, by string) error {
	f.resolved = append(f.resolved, id+"|"+string(d)+"|"+reason+"|"+by)
	return f.err
}

func TestPending(t *testing.T) {
	created, timeout := time.Unix(1_700_000_000, 900_000_000), time.Unix(1_700_000_300, 0)
	b := &fakeBroker{pending: []approval.Request{
		{ID: "a1", Capability: "shell", ToolName: "shell", Input: `{"cmd":"rm"}`, Reason: "L1", Actor: "agent", CorrelationID: "c1", CreatedAt: created, Timeout: timeout,
			EffectClass: "destructive", PredictedEffects: []string{"deletes"}, AffectedResources: []string{"/srv"}, RollbackNotes: "none", Confidence: 0.25,
			CanonicalIntent: "clean", HarmfulInterpretation: "wipe", AmbiguityScore: 0.5, RegretAxes: map[string]float64{"data": 0.9}, ConfirmationPrompt: "sure?"},
		{ID: "a2"},
	}}
	out, err := NewLive(b).Pending(context.Background(), PendingRequest{})
	if err != nil || out.Count != 2 || !reflect.DeepEqual(out.Pending[0], PendingRow{
		ID: "a1", Capability: "shell", ToolName: "shell", Input: `{"cmd":"rm"}`, Reason: "L1", Actor: "agent", CorrelationID: "c1", CreatedUnix: 1_700_000_000, TimeoutUnix: 1_700_000_300,
		EffectClass: "destructive", PredictedEffects: []string{"deletes"}, AffectedResources: []string{"/srv"}, RollbackNotes: "none", Confidence: 0.25,
		CanonicalIntent: "clean", HarmfulInterpretation: "wipe", AmbiguityScore: 0.5, RegretAxes: map[string]float64{"data": 0.9}, ConfirmationPrompt: "sure?"}) {
		t.Fatalf("%+v %v", out, err)
	}
	raw, _ := json.Marshal(out.Pending[1])
	if want := `{"id":"a2","capability":"","tool_name":"","input":"","reason":"","actor":"","correlation_id":"","created_unix":` + jsonInt(time.Time{}.Unix()) + `,"timeout_unix":` + jsonInt(time.Time{}.Unix()) + `,"effect_class":"","predicted_effects":null,"affected_resources":null,"rollback_notes":"","confidence":0,"canonical_intent":"","harmful_interpretation":"","ambiguity_score":0,"regret_axes":null,"confirmation_prompt":"","rememberable":false}`; string(raw) != want {
		t.Fatal("unset metadata stays null", string(raw))
	}
	empty, _ := NewLive(&fakeBroker{}).Pending(context.Background(), PendingRequest{})
	if raw, _ := json.Marshal(empty); string(raw) != `{"pending":[],"count":0}` {
		t.Fatal(string(raw))
	}
}

func jsonInt(n int64) string { raw, _ := json.Marshal(n); return string(raw) }

func TestDecide(t *testing.T) {
	ctx := context.Background()
	for raw, want := range map[string]string{
		`{}`:                               "args.id required",
		`{"id":3,"decision":"grant"}`:      "args.id required",
		`{"id":"","decision":"bogus"}`:     "args.id required",
		`{"id":"a1"}`:                      `args.decision must be "grant" or "deny"`,
		`{"id":"a1","decision":"Grant"}`:   `args.decision must be "grant" or "deny"`,
		`{"id":"a1","decision":["grant"]}`: `args.decision must be "grant" or "deny"`,
	} {
		b := &fakeBroker{}
		if _, err := NewLive(b).Decide(ctx, decode[DecideRequest](t, raw)); err == nil || err.Error() != want || b.resolved != nil {
			t.Fatal(raw, err, b.resolved)
		}
	}
	b := &fakeBroker{}
	out, err := NewLive(b).Decide(ctx, decode[DecideRequest](t, `{"id":" a1 ","decision":"grant","reason":"ok"}`))
	if err != nil || out != (DecideOutput{OK: true, ID: " a1 ", Decision: "grant"}) || !reflect.DeepEqual(b.resolved, []string{" a1 |" + string(approval.DecisionGrant) + "|ok|operator"}) {
		t.Fatal("the id passes untrimmed and the operator resolves it", out, err, b.resolved)
	}
	out, _ = NewLive(b).Decide(ctx, decode[DecideRequest](t, `{"id":"a2","decision":"deny","reason":7}`))
	if out.Decision != "deny" || b.resolved[1] != "a2|"+string(approval.DecisionDeny)+"||operator" {
		t.Fatal("a non-string reason is empty", b.resolved)
	}
	boom := approval.ErrUnknownApproval
	if _, err := NewLive(&fakeBroker{err: boom}).Decide(ctx, decode[DecideRequest](t, `{"id":"gone","decision":"deny"}`)); !errors.Is(err, boom) {
		t.Fatal(err)
	}
}

func TestDecideRemember(t *testing.T) {
	ctx := context.Background()
	waiting := []approval.Request{
		{ID: "a1", Capability: "shell", RunID: "c1", Rememberable: true},
		{ID: "same-run", Capability: "shell", RunID: "c1", Rememberable: true},
		{ID: "other-run", Capability: "shell", RunID: "c2", Rememberable: true},
		{ID: "other-cap", Capability: "http.post", RunID: "c1", Rememberable: true},
		{ID: "guard", Capability: "shell", RunID: "c1"},
	}
	ids := func(b *fakeBroker) (out []string) {
		for _, r := range b.resolved {
			id, _, _ := strings.Cut(r, "|")
			out = append(out, id)
		}
		slices.Sort(out)
		return slices.Compact(out)
	}
	var allowed []string
	allow := func(_ context.Context, c string) error { allowed = append(allowed, c); return nil }

	b := &fakeBroker{pending: waiting}
	out, err := NewLive(b).WithAllow(allow).Decide(ctx, decode[DecideRequest](t, `{"id":"a1","decision":"grant","remember":"run"}`))
	if err != nil || out.Remember != "run" || !reflect.DeepEqual(b.forRun, []string{"c1|shell"}) || allowed != nil {
		t.Fatal(out, err, b.forRun, allowed)
	}
	if got := ids(b); !reflect.DeepEqual(got, []string{"a1", "same-run"}) {
		t.Fatal("run covers the same capability in the same run only", got)
	}

	b = &fakeBroker{pending: waiting}
	if _, err := NewLive(b).WithAllow(allow).DecideAs(ctx, "a1", "grant", "", "always", "telegram:7"); err != nil || !reflect.DeepEqual(allowed, []string{"shell"}) || b.forRun != nil {
		t.Fatal(err, allowed, b.forRun)
	}
	if got := ids(b); !reflect.DeepEqual(got, []string{"a1", "other-run", "same-run"}) {
		t.Fatal("always covers the capability in every run, never a guard's own question", got)
	}
	if !strings.HasSuffix(b.resolved[0], "|telegram:7") {
		t.Fatal("the resolver is recorded", b.resolved)
	}

	// Nothing below may resolve, keep or allow anything.
	for name, tc := range map[string]struct {
		raw   string
		allow Allow
	}{
		"misspelled":       {`{"id":"a1","decision":"grant","remember":"allways"}`, allow},
		"not a string":     {`{"id":"a1","decision":"grant","remember":true}`, allow},
		"with a deny":      {`{"id":"a1","decision":"deny","remember":"always"}`, allow},
		"a guard's own":    {`{"id":"guard","decision":"grant","remember":"always"}`, allow},
		"no policy writer": {`{"id":"a1","decision":"grant","remember":"always"}`, nil},
		"gone":             {`{"id":"zz","decision":"grant","remember":"always"}`, allow},
	} {
		allowed = nil
		b := &fakeBroker{pending: waiting}
		if _, err := NewLive(b).WithAllow(tc.allow).Decide(ctx, decode[DecideRequest](t, tc.raw)); err == nil || b.resolved != nil || b.forRun != nil || allowed != nil {
			t.Errorf("%s: err=%v resolved=%v run=%v allowed=%v", name, err, b.resolved, b.forRun, allowed)
		}
	}
	// An answer that lost the race with the timeout keeps nothing.
	b = &fakeBroker{pending: waiting, err: approval.ErrUnknownApproval}
	if _, err := NewLive(b).WithAllow(allow).DecideAs(ctx, "a1", "grant", "", "always", "x"); !errors.Is(err, approval.ErrUnknownApproval) || allowed != nil {
		t.Fatal(err, allowed)
	}
}

func TestLiveOperations(t *testing.T) {
	if _, err := LiveOperations(nil); err == nil {
		t.Fatal("nil provider")
	}
	b := &fakeBroker{pending: []approval.Request{{ID: "a1"}}}
	ops, err := LiveOperations(func(context.Context) *Live { return NewLive(b) })
	if err != nil || len(ops) != 2 {
		t.Fatal(ops, err)
	}
	pending, _ := NewLive(b).Pending(context.Background(), PendingRequest{})
	for i, w := range []struct {
		name     string
		readOnly bool
		out      any
	}{
		{opapi.Approvals, true, pending},
		{opapi.Decide, false, DecideOutput{OK: true, ID: "a1", Decision: "grant"}},
	} {
		spec := ops[i].Spec()
		if spec.Name != w.name || spec.ReadOnly != w.readOnly || spec.Authz != opapi.PrimaryOnly || spec.Tenancy != opapi.Primary || !spec.AllowUnknownInput || spec.Output != reflect.TypeOf(w.out) {
			t.Fatal(spec)
		}
		raw, _ := json.Marshal(w.out)
		if err := schema.ValidateJSON(spec.OutputSchema, raw); err != nil {
			t.Fatal(w.name, err, string(raw))
		}
	}
}

func TestTenantsQuestionsComeToTheOwner(t *testing.T) {
	ctx := context.Background()
	own := &fakeBroker{pending: []approval.Request{{ID: "mine", Actor: "a", CreatedAt: time.Unix(20, 0)}}}
	theirs := &fakeBroker{pending: []approval.Request{{ID: "theirs", Actor: "agent-run-1", Capability: "shell", Rememberable: true, RunID: "r1", CreatedAt: time.Unix(10, 0)}}}
	var kept []string
	live := NewLive(own).WithAllow(func(context.Context, string) error { t.Error("the owner's policy was changed"); return nil }).
		WithTenants(func() []Queue {
			return []Queue{{Tenant: "acme", Broker: theirs, Allow: func(_ context.Context, c string) error { kept = append(kept, c); return nil }}}
		})
	out, err := live.Pending(ctx, PendingRequest{})
	if err != nil || out.Count != 2 || out.Pending[0].ID != "theirs" || out.Pending[0].Tenant != "acme" || out.Pending[0].Actor != "tenant acme" || out.Pending[1].Tenant != "" || out.Pending[1].Actor != "a" {
		t.Fatalf("%+v %v", out, err)
	}
	if theirs.pending[0].Actor != "agent-run-1" {
		t.Error("listing renamed the asker in the queue itself")
	}
	if out, err := live.DecideAs(ctx, "theirs", "grant", "", RememberAlways, "operator"); err != nil || out.Tenant != "acme" {
		t.Fatal(out, err)
	}
	if len(own.resolved) != 0 || len(theirs.resolved) == 0 || !slices.Equal(kept, []string{"shell"}) {
		t.Errorf("own %v, theirs %v, kept %v", own.resolved, theirs.resolved, kept)
	}
	if _, err := live.DecideAs(ctx, "mine", "deny", "", "", "operator"); err != nil || len(own.resolved) != 1 {
		t.Errorf("own %v %v", own.resolved, err)
	}
	if _, err := live.DecideAs(ctx, "nobody", "deny", "", "", "operator"); err != nil || len(own.resolved) != 2 {
		t.Errorf("an unknown id is for the own queue to refuse: %v %v", own.resolved, err)
	}
}
