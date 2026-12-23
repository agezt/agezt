// SPDX-License-Identifier: MIT

package runtime_test

import (
	"context"
	"encoding/json"
	"sync/atomic"
	"testing"
	"time"

	appapprovals "github.com/agezt/agezt/kernel/app/approvals"
	appedict "github.com/agezt/agezt/kernel/app/edict"
	apptools "github.com/agezt/agezt/kernel/app/tools"
	"github.com/agezt/agezt/kernel/approval"
	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/edict"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/modules/runs/runctx"
	"github.com/agezt/agezt/kernel/runtime"
	"github.com/agezt/agezt/plugins/providers/mock"
)

// namedProbe is a side-effect-free tool that stands in for a real one by name,
// so the call is gated on that tool's real capability.
type namedProbe struct {
	name string
	runs *int32
}

func (p namedProbe) Definition() toolapi.ToolDef {
	return toolapi.ToolDef{Name: p.name, Description: "probe", InputSchema: json.RawMessage(`{"type":"object"}`)}
}

func (p namedProbe) Invoke(context.Context, json.RawMessage) (toolapi.Result, error) {
	atomic.AddInt32(p.runs, 1)
	return toolapi.Result{Output: "ok"}, nil
}

type guardedHarness struct {
	k                *runtime.Kernel
	reg              *approval.Registry
	live             *appapprovals.Live
	shells, memories int32
}

// newGuardedHarness scripts `runs` runs, each making two shell calls and one
// memory call.
func newGuardedHarness(t *testing.T, runs int) *guardedHarness {
	t.Helper()
	h := &guardedHarness{reg: approval.New(approval.Config{Timeout: 20 * time.Second})}
	var script []llm.CompletionResponse
	for range runs {
		script = append(script,
			testToolUse("s1", "shell", map[string]any{"command": "echo 1"}),
			testToolUse("m1", "memory", map[string]any{}),
			testToolUse("s2", "shell", map[string]any{"command": "echo 2"}),
			mock.FinalText("done"))
	}
	k, err := openKernelWithWorkflows(t, runtime.Config{NewToolInvoker: apptools.NewInvoker,
		BaseDir:  t.TempDir(),
		Provider: mock.New(script...),
		Tools: map[string]toolapi.Tool{
			"shell":  namedProbe{"shell", &h.shells},
			"memory": namedProbe{"memory", &h.memories},
		},
		Edict:     edict.New(edict.Options{AskPolicy: edict.AskPrompt, Guarded: true}),
		Approvals: h.reg,
	})
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { k.Close() })
	h.k = k
	h.live = appapprovals.NewLive(h.reg).WithAllow(
		appedict.NewWrites(k.Edict(), func(s event.Spec) { _, _ = k.Bus().Publish(s) }).Allow)
	return h
}

func (h *guardedHarness) start(ctx context.Context) <-chan error {
	done := make(chan error, 1)
	go func() { _, _, err := runForTest(h.k, ctx, "go"); done <- err }()
	return done
}

func (h *guardedHarness) answer(t *testing.T, remember string) {
	t.Helper()
	req := waitForPending(t, h.reg)
	if req.Capability != string(edict.CapShell) || !req.Rememberable {
		t.Fatalf("asked about %+v, want a rememberable shell request", req)
	}
	if _, err := h.live.DecideAs(context.Background(), req.ID, "grant", "", remember, "operator"); err != nil {
		t.Fatal(err)
	}
}

func finish(t *testing.T, done <-chan error) {
	t.Helper()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("run: %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the run is still waiting: it asked again")
	}
}

func TestGuardedProfileAsksOnceEachWithoutRemembering(t *testing.T) {
	h := newGuardedHarness(t, 1)
	done := h.start(context.Background())
	h.answer(t, "")
	h.answer(t, "")
	finish(t, done)
	if h.shells != 2 || h.memories != 1 {
		t.Errorf("shell ran %d times, memory %d; want 2 and 1", h.shells, h.memories)
	}
}

func TestGuardedProfileAllowForThisRunEndsWithTheRun(t *testing.T) {
	h := newGuardedHarness(t, 2)
	done := h.start(context.Background())
	h.answer(t, "run")
	finish(t, done)
	// The next run is a new question.
	done = h.start(context.Background())
	h.answer(t, "run")
	finish(t, done)
	if h.shells != 4 {
		t.Errorf("shell ran %d times, want 4", h.shells)
	}
}

func TestGuardedProfileAlwaysAllowIsJournaled(t *testing.T) {
	h := newGuardedHarness(t, 2)
	done := h.start(context.Background())
	h.answer(t, "always")
	finish(t, done)

	// The next run is not asked about shell again.
	finish(t, h.start(context.Background()))
	if h.shells != 4 || h.memories != 2 {
		t.Errorf("shell ran %d times, memory %d; want 4 and 2", h.shells, h.memories)
	}

	// What a restart replays.
	var changes []edict.PolicyChange
	if err := h.k.Journal().Range(func(ev *event.Event) error {
		if ev.Kind == event.KindPolicyChanged {
			var ch edict.PolicyChange
			if err := json.Unmarshal(ev.Payload, &ch); err != nil {
				return err
			}
			changes = append(changes, ch)
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	rebooted := edict.New(edict.Options{AskPolicy: edict.AskPrompt, Guarded: true})
	rebooted.ApplyOverlay(edict.ProjectPolicyChanges(edict.GuardedChanges(changes)))
	if out := rebooted.Decide(edict.CapShell, `{}`); out.Decision != edict.DecisionAllow {
		t.Errorf("after a restart shell asks again: %+v", out)
	}
	if out := rebooted.Decide(edict.CapCodeExec, `{}`); !out.RequiresApproval {
		t.Errorf("allowing shell opened code.exec: %+v", out)
	}
}

func TestGuardedProfileDenyCeilingStillDenies(t *testing.T) {
	h := newGuardedHarness(t, 1)
	finish(t, h.start(runctx.WithTrustCeiling(context.Background(), edict.LevelDeny)))
	if h.shells != 0 || h.memories != 0 {
		t.Errorf("a deny ceiling let calls through: shell %d, memory %d", h.shells, h.memories)
	}
}

// A ceiling put on an order holds even for a capability allowed for good; it
// does not stop the order at every memory read.
func TestGuardedProfileCeilingStillAsksForGuardedCapabilities(t *testing.T) {
	h := newGuardedHarness(t, 1)
	h.k.Edict().SetLevel(edict.CapShell, edict.LevelAllow)
	done := h.start(runctx.WithTrustCeiling(context.Background(), edict.LevelAskFirst))
	for range 2 {
		req := waitForPending(t, h.reg)
		if req.Capability != string(edict.CapShell) || req.Rememberable {
			t.Fatalf("asked about %+v, want a one-off shell request", req)
		}
		if _, err := h.live.DecideAs(context.Background(), req.ID, "grant", "", "", "operator"); err != nil {
			t.Fatal(err)
		}
	}
	finish(t, done)
	if h.shells != 2 || h.memories != 1 {
		t.Errorf("shell ran %d times, memory %d; want 2 and 1", h.shells, h.memories)
	}
}

// A tool node, an HTTP node and a code node of a workflow, and a scheduled tool,
// all end in RunTool. That path must ask like the agent loop does, whatever
// spelling the arguments use.
func TestGuardedProfileGatesToolsRunOutsideTheAgentLoop(t *testing.T) {
	var runs int32
	reg := approval.New(approval.Config{Timeout: 20 * time.Second})
	tools := map[string]toolapi.Tool{}
	for _, name := range []string{"shell", "http", "code_exec", "mcp_x_y"} {
		tools[name] = namedProbe{name, &runs}
	}
	k, err := openKernelWithWorkflows(t, runtime.Config{NewToolInvoker: apptools.NewInvoker,
		BaseDir: t.TempDir(), Provider: mock.New(), Tools: tools, Approvals: reg,
		Edict: edict.New(edict.Options{AskPolicy: edict.AskPrompt, Guarded: true}),
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { k.Close() })
	for _, call := range []struct{ tool, args string }{
		{"shell", `{"command":"x"}`},
		{"http", `{"method":"POST"}`},
		{"http", `{"method":" pOsT "}`},
		{"http", `{"method":"GET","Method":"POST"}`},
		{"code_exec", `{}`},
		{"mcp_x_y", `{}`},
	} {
		before := atomic.LoadInt32(&runs)
		done := make(chan error, 1)
		go func() {
			_, err := k.RunTool(context.Background(), k.NewCorrelation(), "wf-1", call.tool, json.RawMessage(call.args))
			done <- err
		}()
		req := waitForPending(t, reg)
		if atomic.LoadInt32(&runs) != before {
			t.Errorf("%s %s ran before it was approved", call.tool, call.args)
		}
		if err := reg.Resolve(req.ID, approval.DecisionDeny, "", "operator"); err != nil {
			t.Fatal(err)
		}
		if err := <-done; err == nil || atomic.LoadInt32(&runs) != before {
			t.Errorf("%s %s ran although it was denied (err=%v)", call.tool, call.args, err)
		}
	}
}
