// SPDX-License-Identifier: MIT

package runtime_test

import (
	"context"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/approval"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/edict"
	"github.com/agezt/agezt/kernel/runtime"
	"github.com/agezt/agezt/plugins/providers/mock"
)

type personTool struct{ probeTool }

func (t personTool) Definition() toolapi.ToolDef {
	def := t.probeTool.Definition()
	def.AsksPerson = "Sit down at the computer."
	return def
}

// In an install that allows everything, a tool that needs a person still waits for one.
func TestAToolThatNeedsAPersonWaitsForOne(t *testing.T) {
	var invoked int32
	reg := approval.New(approval.Config{Timeout: 5 * time.Second})
	k, err := runtime.Open(runtime.Config{
		BaseDir:                 t.TempDir(),
		Provider:                mock.New(testToolUse("probe-1", "approvalprobe", map[string]any{}), mock.FinalText("done")),
		Tools:                   map[string]toolapi.Tool{"approvalprobe": personTool{probeTool{invoked: &invoked}}},
		Edict:                   edict.New(edict.Options{UnknownAllow: true}),
		Approvals:               reg,
		AutoApproveFree:         true,
		AutoApproveCapabilities: map[string]bool{"approvalprobe": true},
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { k.Close() })
	done := make(chan error, 1)
	go func() {
		_, _, err := runForTest(k, context.Background(), "sign in")
		done <- err
	}()
	req := waitForPending(t, reg)
	if req.Reason != "Sit down at the computer." || req.Rememberable || atomic.LoadInt32(&invoked) != 0 {
		t.Errorf("%+v, invoked %d", req, atomic.LoadInt32(&invoked))
	}
	if err := reg.Resolve(req.ID, approval.DecisionGrant, "", "operator"); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-done:
		if err != nil || atomic.LoadInt32(&invoked) != 1 {
			t.Errorf("%v, invoked %d", err, atomic.LoadInt32(&invoked))
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the run did not go on")
	}
}
