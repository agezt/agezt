// SPDX-License-Identifier: MIT

package edict

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/agezt/agezt/kernel/contract/opapi"
	core "github.com/agezt/agezt/kernel/edict"
	"github.com/agezt/agezt/kernel/event"
)

type auditOverlayJournal struct {
	head    int64
	onRange func()
}

func (j *auditOverlayJournal) Head() (int64, string) { return j.head, "" }
func (j *auditOverlayJournal) Range(fn func(*event.Event) error) error {
	raw, _ := json.Marshal(map[string]any{"action": "mode.set", "to": "ask"})
	if err := fn(&event.Event{Seq: 1, Kind: event.KindPolicyChanged, Payload: raw}); err != nil {
		return err
	}
	if j.onRange != nil {
		j.onRange()
	}
	return nil
}

func TestCompact_HeadCapturedBeforeScanningChanges(t *testing.T) {
	j := &auditOverlayJournal{head: 1}
	j.onRange = func() {
		// Simulate a policy.changed event appended after RangeKinds scans seq 1.
		j.head = 2
	}
	var saved *core.OverlaySnapshot
	o := NewOverlay(j, func(s *core.OverlaySnapshot) error {
		saved = s
		return nil
	}, func(event.Spec) {})

	out, err := o.Compact(context.Background(), opapi.EdictOverlayRequest{})
	if err != nil {
		t.Fatalf("Compact: %v", err)
	}
	if out.ThroughSeq != 1 || saved.ThroughSeq != 1 {
		t.Fatalf("ThroughSeq = (%d, %d), want (1, 1) so seq 2 is not skipped", out.ThroughSeq, saved.ThroughSeq)
	}
}

func TestNilEngine_ReturnsErrorInsteadOfPanic(t *testing.T) {
	ctx := context.Background()
	svc := New(nil)
	if _, err := svc.Show(ctx, opapi.EdictTenantRequest{}); err == nil {
		t.Fatal("Show must return error on nil engine")
	}
	if _, err := svc.DenyList(ctx, opapi.EdictTenantRequest{}); err == nil {
		t.Fatal("DenyList must return error on nil engine")
	}
	if _, err := svc.Test(ctx, opapi.EdictTestRequest{Capability: "fs.read"}); err == nil {
		t.Fatal("Test must return error on nil engine")
	}
	w := NewWrites(nil, func(event.Spec) {})
	if _, err := w.DenyAdd(ctx, opapi.EdictDenyAddRequest{Rule: "a:b"}); err == nil {
		t.Fatal("DenyAdd must return error on nil engine")
	}
	if _, err := w.DenyRemove(ctx, opapi.EdictDenyRemoveRequest{Name: "a"}); err == nil {
		t.Fatal("DenyRemove must return error on nil engine")
	}
	if _, err := w.SetLevel(ctx, opapi.EdictSetLevelRequest{Capability: "fs.read", Level: "L4"}); err == nil {
		t.Fatal("SetLevel must return error on nil engine")
	}
	if _, err := w.SetMode(ctx, opapi.EdictSetModeRequest{Mode: "ask"}); err == nil {
		t.Fatal("SetMode must return error on nil engine")
	}
}
