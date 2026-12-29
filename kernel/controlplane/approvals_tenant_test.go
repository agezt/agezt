// SPDX-License-Identifier: MIT

package controlplane

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/app/binding"
	"github.com/agezt/agezt/kernel/approval"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/edict"
	"github.com/agezt/agezt/kernel/runtime"
	"github.com/agezt/agezt/kernel/tenant"
	"github.com/agezt/agezt/plugins/providers/mock"
)

// A tenant's agent that has to ask waits in the tenant's own kernel, where the tenant may
// not answer. The owner sees the question among the others and answers it there.
func TestOwnerAnswersForATenant(t *testing.T) {
	dir := t.TempDir()
	k, err := runtime.Open(runtime.Config{BaseDir: dir, Provider: mock.New()})
	if err != nil {
		t.Fatal(err)
	}
	defer k.Close()
	reg, err := tenant.New(filepath.Join(dir, "tenants"), func(_ string, baseDir string) (io.Closer, error) {
		return runtime.Open(runtime.Config{BaseDir: baseDir, Provider: mock.New(), Edict: edict.New(edict.Options{Guarded: true, AskPolicy: edict.AskPrompt})})
	})
	if err != nil {
		t.Fatal(err)
	}
	defer reg.CloseAll()
	entry, err := reg.Acquire("acme", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	tk := entry.Kernel.(*runtime.Kernel)
	tenantToken, _ := reg.Token("acme")
	s := NewServerWithDeps(binding.ScopeFromKernel(k, dir), Deps{Tenants: reg})
	s.token = "primary"
	call := func(token, cmd string, args map[string]any) string {
		a, b := net.Pipe()
		a.SetDeadline(time.Now().Add(3 * time.Second))
		done := make(chan struct{})
		go func() { defer close(done); s.handleConn(context.Background(), b) }()
		raw, _ := json.Marshal(Request{ID: "e", Cmd: cmd, Token: token, Args: args})
		if _, err := a.Write(append(raw, 10)); err != nil {
			t.Fatal(err)
		}
		line, err := bufio.NewReader(a).ReadBytes(10)
		a.Close()
		<-done
		if err != nil {
			t.Fatal(err)
		}
		return string(line)
	}
	shell := func(kk *runtime.Kernel) edict.TrustLevel { l, _ := kk.Edict().Level(edict.CapShell); return l }
	before := shell(k)
	if shell(tk) == edict.LevelAllow {
		t.Fatal("the tenant should have to ask before shell")
	}
	answer := make(chan approval.Outcome, 1)
	go func() {
		answer <- tk.Approvals().Submit(t.Context(), approval.SubmitSpec{Capability: "shell", ToolName: "shell", Input: "make", Rememberable: true, RunID: "r1"})
	}()
	for len(tk.Approvals().Pending()) == 0 {
		time.Sleep(time.Millisecond)
	}
	id := tk.Approvals().Pending()[0].ID
	if line := call("primary", opapi.Approvals, nil); !strings.Contains(line, id) || !strings.Contains(line, `"tenant":"acme"`) {
		t.Fatalf("the owner does not see it: %s", line)
	}
	if line := call("primary", opapi.Attention, nil); !strings.Contains(line, id) {
		t.Errorf("not among what needs attention: %s", line)
	}
	if line := call("primary", opapi.Status, nil); !strings.Contains(line, `"pending_approvals":1`) {
		t.Errorf("not counted: %s", line)
	}
	for _, cmd := range []string{opapi.Approvals, opapi.Decide} {
		if line := call(tenantToken, cmd, map[string]any{"tenant": "acme", "id": id, "decision": "grant"}); !strings.Contains(line, "forbidden") {
			t.Errorf("%s with the tenant's token: %s", cmd, line)
		}
	}
	if line := call("primary", opapi.Decide, map[string]any{"id": id, "decision": "grant", "remember": "always"}); !strings.Contains(line, `"ok":true`) {
		t.Fatal(line)
	}
	if got := <-answer; got.Decision != approval.DecisionGrant {
		t.Errorf("the run was told %+v", got)
	}
	if shell(tk) != edict.LevelAllow || shell(k) != before {
		t.Errorf("always: tenant %s, owner %s (was %s)", shell(tk), shell(k), before)
	}
}
