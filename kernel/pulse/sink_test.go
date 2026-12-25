// SPDX-License-Identifier: MIT

package pulse

import (
	"errors"
	"strings"
	"testing"
)

func TestSinkFunc(t *testing.T) {
	var got Brief
	s := SinkFunc(func(b Brief) error { got = b; return nil })
	_ = s.Deliver(Brief{Title: "hi"})
	if got.Title != "hi" {
		t.Fatalf("SinkFunc did not forward the brief: %+v", got)
	}
}

func TestMultiSinkFansOutAndContinuesOnError(t *testing.T) {
	count := 0
	failing := SinkFunc(func(Brief) error { count++; return errors.New("boom") })
	ok := SinkFunc(func(Brief) error { count++; return nil })
	m := MultiSink{failing, nil, ok}

	err := m.Deliver(Brief{Title: "x"})
	if err == nil {
		t.Fatal("MultiSink should surface the first error")
	}
	if count != 2 {
		t.Fatalf("both non-nil sinks should run despite an error; ran %d", count)
	}
}

// A brief that no channel took is journaled as such.
func TestAnUndeliveredBriefIsNotCalledSent(t *testing.T) {
	for _, lost := range []bool{false, true} {
		e, j := newEngine(t, Config{Sink: SinkFunc(func(Brief) error {
			if lost {
				return errors.New("refused")
			}
			return nil
		})})
		e.deliver(Brief{Title: "x"}, "c", "")
		evs, err := j.Tail(10)
		if err != nil || len(evs) != 1 {
			t.Fatal(evs, err)
		}
		if got := strings.Contains(string(evs[0].Payload), `"undelivered":true`); got != lost {
			t.Errorf("lost %v: %s", lost, evs[0].Payload)
		}
	}
}
