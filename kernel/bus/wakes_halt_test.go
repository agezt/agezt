// SPDX-License-Identifier: MIT

package bus

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/workflowapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/ulid"
)

func TestStoppedByHalt(t *testing.T) {
	var w Wakes
	id := ulid.New()
	made, _ := ulid.Time(id)
	before := "run-" + id
	w.Learn(&event.Event{Kind: event.KindHalt, TSUnixMS: made.UnixMilli()})
	for time.Now().UnixMilli() <= made.UnixMilli() {
		time.Sleep(time.Millisecond)
	}
	after := "run-" + ulid.New()
	for _, c := range []struct {
		kind    event.Kind
		run     string
		payload string
		halted  bool
		want    bool
	}{
		{event.KindTaskFailed, before, `{"reason":"canceled"}`, false, true}, // it ended only after all went on
		{event.KindTaskFailed, after, `{"reason":"canceled"}`, false, false}, // somebody stopped this one
		{event.KindTaskFailed, "x", `{"reason":"canceled"}`, true, true},
		{event.KindTaskFailed, before, `{"reason":"error"}`, true, false},
		{event.KindWorkflowFailed, before, `{"error":"it was stopped before it ended: context canceled"}`, true, true},
		{event.KindWorkflowFailed, before, `{"error":"subworkflow b: ` + workflowapi.ErrHalted.Error() + `"}`, true, true},
		{event.KindSubAgentCompleted, before, `{"ok":false,"error":"context canceled"}`, true, true},
		{event.KindInfo, before, `{"reason":"canceled"}`, true, false},
	} {
		ev := &event.Event{Kind: c.kind, CorrelationID: c.run, Payload: json.RawMessage(c.payload)}
		if got := w.StoppedByHalt(ev, c.halted); got != c.want {
			t.Errorf("%s of %s with %s: %v", c.kind, c.run, c.payload, got)
		}
	}
}
