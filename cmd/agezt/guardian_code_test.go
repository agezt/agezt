// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/cadence"
	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/standingapi"
	"github.com/agezt/agezt/kernel/contract/toolforgeapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/modules/extensions/toolforge"
	"github.com/agezt/agezt/kernel/runtime"
	"github.com/agezt/agezt/kernel/standing"
	"github.com/agezt/agezt/plugins/builtinguardians"
	"github.com/agezt/agezt/plugins/providers/mock"
)

// The nightly code review asks a model only when there is code it has not seen. The
// test fires the schedule the way the engine does and counts what reaches the model.
func TestTheCodeReviewAsksNoModelWhenNoCodeChanged(t *testing.T) {
	dir := t.TempDir()
	sched, err := cadence.OpenStore(filepath.Join(dir, "cadence"))
	if err != nil {
		t.Fatal(err)
	}
	orders, err := standing.Open(filepath.Join(dir, "standing"))
	if err != nil {
		t.Fatal(err)
	}
	forge, err := toolforge.Open(filepath.Join(dir, "toolforge"))
	if err != nil {
		t.Fatal(err)
	}
	calls := 0
	prov := mock.New() // without a Responder every call fails
	prov.OnRequest = func(llm.CompletionRequest) { calls++ }
	works := func(llm.CompletionRequest) llm.CompletionResponse { return mock.FinalText("reviewed") }
	k, err := runtime.Open(withRoster(t, runtime.Config{
		BaseDir: dir, Provider: prov, Model: "m", Schedules: sched, Standing: orders, ToolForge: forge,
		StandingBuilder: func(store standingapi.Store, publish func(event.Spec)) standingapi.Lifecycle {
			return standing.NewService(standing.Dependencies{Store: store, Publish: publish})
		},
	}))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { k.Close() })
	if _, err := seedBuiltInGuardians(k); err != nil {
		t.Fatal(err)
	}
	var ent cadence.Entry
	for _, e := range sched.List() {
		if e.Agent == builtinguardians.CodeGuardian {
			ent = e
		}
	}
	prof, ok := k.RosterGet(builtinguardians.CodeGuardian)
	if !ok || ent.ID == "" {
		t.Fatal("the code guardian was not seeded")
	}

	ws := filepath.Join(dir, "workspace")
	fire := scheduleFire(k, sched, ws, nil, scheduleReply{})
	review := func(want bool, when string) {
		t.Helper()
		calls = 0
		prov.Responder = works
		if err := fire(context.Background(), ent.ID, ent.Intent, ent.Model); err != nil {
			t.Fatalf("%s: %v", when, err)
		}
		if (calls > 0) != want {
			t.Errorf("%s: %d calls of the model, want some = %v", when, calls, want)
		}
	}
	write := func(name, text string, at time.Time) string {
		t.Helper()
		p := filepath.Join(ws, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(p, at, at); err != nil {
			t.Fatal(err)
		}
		return p
	}
	now := time.Now()

	review(false, "a new install without a workspace")
	write("notes/day.md", "x", now)
	write("node_modules/x/index.js", "x", now)
	review(false, "only notes and installed packages")
	write("tool.py", "x", now)
	prov.Responder = nil
	if err := fire(context.Background(), ent.ID, ent.Intent, ""); err == nil {
		t.Fatal("the model does not answer, so the review fails")
	}
	review(true, "the review of new code failed before")
	review(false, "the review saw it")
	review(false, "and again")

	// An unpacked archive keeps the times of its files.
	old := write("lib/unpacked.go", "x", now.AddDate(-3, 0, 0))
	review(true, "code with an old date came in")
	review(false, "the review saw that too")
	write("tool.py", "y", now.Add(time.Second))
	review(true, "a file changed")
	if err := os.Remove(old); err != nil {
		t.Fatal(err)
	}
	review(true, "a file is gone")

	if _, err := sched.RunNow(ent.ID); err != nil {
		t.Fatal(err)
	}
	review(true, "a person asked for it")
	review(false, "nobody asked and nothing changed")

	// Another schedule that names this one in its text is not a review.
	if _, err := k.Bus().Publish(event.Spec{Subject: "schedule.fired", Actor: "test", Kind: event.KindScheduleFired, CorrelationID: "other",
		Payload: map[string]any{"schedule_id": "sched-x", "intent": ent.ID, codeFingerprintKey: "wrong"}}); err != nil {
		t.Fatal(err)
	}
	if _, err := k.Bus().Publish(event.Spec{Subject: "agent", Actor: "test", Kind: event.KindTaskCompleted, CorrelationID: "other", Payload: map[string]any{}}); err != nil {
		t.Fatal(err)
	}
	review(false, "the firing of another schedule does not count")

	if _, err := forge.Add(toolforgeapi.ScriptTool{Name: "adder", Description: "adds", Language: "python", Code: "print(1)"}); err != nil {
		t.Fatal(err)
	}
	review(true, "a tool was forged")
	review(false, "the review saw the tool")

	mine := prof
	mine.Soul += " Also read my mail."
	own, other := ent, ent
	own.Source, other.Intent = "operator", "Review the invoices."
	for when, c := range map[string]struct {
		ent  cadence.Entry
		prof *agentapi.Profile
	}{
		"the owner changed the soul": {ent, &mine}, "a schedule of the owner": {own, &prof},
		"another task": {other, &prof}, "no agent": {ent, nil},
	} {
		if _, leaveOut := codeReview(k, ws, c.ent, c.prof); leaveOut {
			t.Errorf("%s: the guardian looks for itself", when)
		}
	}
	if builtinguardians.ReviewsOnlyCode(agentapi.Profile{Slug: builtinguardians.CodeGuardian, Soul: prof.Soul}, ent.Intent) {
		t.Error("an agent of the owner with the guardian's name is not the guardian")
	}
}
