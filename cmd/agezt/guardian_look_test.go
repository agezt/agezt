// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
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
	"github.com/agezt/agezt/kernel/ulid"
	"github.com/agezt/agezt/plugins/builtinguardians"
	"github.com/agezt/agezt/plugins/providers/mock"
)

// guardianBench is a daemon with the shipped guardians and a model that counts its calls.
type guardianBench struct {
	k     *runtime.Kernel
	sched *cadence.Store
	forge *toolforge.Store
	prov  *mock.Provider // without a Responder every call fails
	calls int
	ws    string
}

func newGuardianBench(t *testing.T) *guardianBench {
	t.Helper()
	dir := t.TempDir()
	b := &guardianBench{prov: mock.New(), ws: filepath.Join(dir, "workspace")}
	b.prov.OnRequest = func(llm.CompletionRequest) { b.calls++ }
	var err error
	if b.sched, err = cadence.OpenStore(filepath.Join(dir, "cadence")); err != nil {
		t.Fatal(err)
	}
	if b.forge, err = toolforge.Open(filepath.Join(dir, "toolforge")); err != nil {
		t.Fatal(err)
	}
	orders, err := standing.Open(filepath.Join(dir, "standing"))
	if err != nil {
		t.Fatal(err)
	}
	b.k, err = runtime.Open(withRoster(t, runtime.Config{
		BaseDir: dir, Provider: b.prov, Model: "m", Schedules: b.sched, Standing: orders, ToolForge: b.forge,
		StandingBuilder: func(store standingapi.Store, publish func(event.Spec)) standingapi.Lifecycle {
			return standing.NewService(standing.Dependencies{Store: store, Publish: publish})
		},
	}))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { b.k.Close() })
	if _, err := seedBuiltInGuardians(b.k); err != nil {
		t.Fatal(err)
	}
	return b
}

// guardian is a shipped guardian and its schedule.
func (b *guardianBench) guardian(t *testing.T, slug string) (cadence.Entry, agentapi.Profile) {
	t.Helper()
	prof, ok := b.k.RosterGet(slug)
	for _, e := range b.sched.List() {
		if ok && e.Agent == slug {
			return e, prof
		}
	}
	t.Fatalf("%s was not seeded", slug)
	return cadence.Entry{}, prof
}

// wake fires the schedule the way the engine does and checks whether the model was asked.
func (b *guardianBench) wake(t *testing.T, ent cadence.Entry, want bool, when string) {
	t.Helper()
	b.calls = 0
	b.prov.Responder = func(llm.CompletionRequest) llm.CompletionResponse { return mock.FinalText("done") }
	if err := scheduleFire(b.k, b.sched, b.ws, nil, scheduleReply{})(context.Background(), ent.ID, ent.Intent, ent.Model); err != nil {
		t.Fatalf("%s: %v", when, err)
	}
	if (b.calls > 0) != want {
		t.Errorf("%s, %s: %d calls of the model, want some = %v", ent.Agent, when, b.calls, want)
	}
}

func (b *guardianBench) publish(t *testing.T, kind event.Kind, corr string, payload map[string]any) {
	t.Helper()
	if _, err := b.k.Bus().Publish(event.Spec{Subject: "test", Actor: "test", Kind: kind, CorrelationID: corr, Payload: payload}); err != nil {
		t.Fatal(err)
	}
}

// The nightly code review asks a model only when there is code it has not seen.
func TestTheCodeReviewAsksNoModelWhenNoCodeChanged(t *testing.T) {
	b := newGuardianBench(t)
	ent, prof := b.guardian(t, builtinguardians.CodeGuardian)
	k, ws := b.k, b.ws
	review := func(want bool, when string) { t.Helper(); b.wake(t, ent, want, when) }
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
	b.prov.Responder = nil
	if err := scheduleFire(k, b.sched, ws, nil, scheduleReply{})(context.Background(), ent.ID, ent.Intent, ""); err == nil {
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

	if _, err := b.sched.RunNow(ent.ID); err != nil {
		t.Fatal(err)
	}
	review(true, "a person asked for it")
	review(false, "nobody asked and nothing changed")

	// Another schedule that names this one in its text is not a review.
	b.publish(t, event.KindScheduleFired, "other", map[string]any{"schedule_id": "sched-x", "intent": ent.ID, codeFingerprintKey: "wrong"})
	b.publish(t, event.KindTaskCompleted, "other", map[string]any{})
	review(false, "the firing of another schedule does not count")

	if _, err := b.forge.Add(toolforgeapi.ScriptTool{Name: "adder", Description: "adds", Language: "python", Code: "print(1)"}); err != nil {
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
		if guardianLook(k, ws, c.ent, c.prof, now).nothing != "" {
			t.Errorf("%s: the guardian looks for itself", when)
		}
	}
}

// The health and stuck guardians ask a model only when the journal or the runs at work
// give them something to judge.
func TestTheSweepsAskNoModelWhenNothingHappened(t *testing.T) {
	b := newGuardianBench(t)
	health, prof := b.guardian(t, builtinguardians.HealthGuardian)
	stuck, _ := b.guardian(t, builtinguardians.StuckGuardian)
	both := func(wantHealth, wantStuck bool, when string) {
		t.Helper()
		b.wake(t, health, wantHealth, when)
		b.wake(t, stuck, wantStuck, when)
	}
	both(false, false, "a new install")
	if err := b.k.Journal().RangeKinds(func(e *event.Event) error {
		var fired map[string]any
		if err := json.Unmarshal(e.Payload, &fired); err != nil {
			return err
		}
		if to, ok := fired[lookedToKey].(float64); !ok || int64(to) >= e.Seq {
			t.Errorf("a sweep has to say how far it looked: %s", e.Payload)
		}
		return nil
	}, event.KindScheduleFired); err != nil {
		t.Fatal(err)
	}
	b.publish(t, event.KindTaskCompleted, "run-a", map[string]any{"answer": "a provider.fallback is only a word here"})
	b.publish(t, event.KindHalt, "", map[string]any{"shutdown": true})
	b.publish(t, event.KindTaskFailed, "run-b", map[string]any{"reason": "canceled"})
	both(false, false, "runs that worked, a shutdown and a canceled run")

	b.publish(t, event.KindTaskFailed, "run-c", map[string]any{"reason": "max_iters"})
	both(true, true, "a run failed")
	both(false, false, "both have seen it")
	for _, kind := range healthSigns {
		b.publish(t, kind, "", map[string]any{"reason": "something"})
		both(true, slices.Contains(stuckSigns, kind), string(kind))
	}
	both(false, false, "all seen")

	// A run fails after a sweep has looked and before its firing is in the journal.
	at, _ := b.k.Journal().Head()
	b.publish(t, event.KindTaskFailed, "run-d", map[string]any{"reason": "error"})
	b.publish(t, event.KindScheduleFired, "sweep", map[string]any{"schedule_id": health.ID, lookedToKey: at})
	b.publish(t, event.KindTaskCompleted, "sweep", map[string]any{})
	b.wake(t, health, true, "a run failed while the sweep before looked")
	// A firing of an older version did not say how far it looked.
	b.publish(t, event.KindTaskFailed, "run-e", map[string]any{"reason": "error"})
	b.publish(t, event.KindScheduleFired, "older", map[string]any{"schedule_id": health.ID})
	b.publish(t, event.KindTaskCompleted, "older", map[string]any{})
	b.wake(t, health, false, "the older sweep has seen it")

	now := time.Now()
	mine := prof
	mine.Soul += " Also read my mail."
	own := health
	own.Source = "operator"
	if guardianLook(b.k, b.ws, health, &mine, now).nothing != "" || guardianLook(b.k, b.ws, own, &prof, now).nothing != "" {
		t.Error("what the owner changed looks for itself")
	}

	run := func(id string) (end func()) {
		t.Helper()
		started, release := make(chan struct{}), make(chan struct{})
		b.prov.Responder = nil
		done := make(chan struct{})
		b.prov.OnRequest = func(llm.CompletionRequest) { close(started); <-release }
		go func() { defer close(done); _, _ = b.k.RunnerService().RunWith(context.Background(), id, "work") }()
		<-started
		return func() { close(release); <-done; b.prov.OnRequest = func(llm.CompletionRequest) { b.calls++ } }
	}
	end := run(b.k.NewCorrelation())
	if guardianLook(b.k, b.ws, health, &prof, now).nothing == "" {
		t.Error("a run that has just begun is nothing to judge")
	}
	if guardianLook(b.k, b.ws, health, &prof, now.Add(longRun+time.Minute)).nothing != "" {
		t.Error("a run at work for long is looked at")
	}
	end()

	b.k.LifecycleService().HaltWith("test")
	at, _ = b.k.Journal().Head()
	b.publish(t, event.KindScheduleFired, "halted", map[string]any{"schedule_id": health.ID, lookedToKey: at})
	b.publish(t, event.KindTaskCompleted, "halted", map[string]any{})
	if guardianLook(b.k, b.ws, health, &prof, now).nothing != "" {
		t.Error("the daemon is still halted")
	}
	b.k.LifecycleService().Resume()
	if guardianLook(b.k, b.ws, health, &prof, now).nothing == "" {
		t.Error("the daemon is at work again, and the halt was seen")
	}
}

func TestWorkAsUsual(t *testing.T) {
	now := time.Now()
	fresh := "run-" + ulid.New()
	if !workAsUsual(nil, now) || !workAsUsual(slices.Repeat([]string{fresh}, manyRuns), now) {
		t.Error("a few runs that just began are usual")
	}
	if workAsUsual(slices.Repeat([]string{fresh}, manyRuns+1), now) {
		t.Error("too many runs at a time are not")
	}
	if workAsUsual([]string{fresh, "job-7"}, now) {
		t.Error("nobody knows how long a run with such an id is at work")
	}
	if workAsUsual([]string{fresh}, now.Add(longRun+time.Minute)) {
		t.Error("a run at work for long is not")
	}
}
