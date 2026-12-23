// SPDX-License-Identifier: MIT

package journal

import (
	"fmt"
	"math/rand/v2"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/ulid"
)

// The short ways to read have to give what a full scan gives, whatever the
// layout: small and huge events, many segments, blocks that cut lines anywhere,
// and a last line that a crash left unfinished.
func TestShortReadsAgreeWithAFullScan(t *testing.T) {
	defer func(b int64) { backBlock = b }(backBlock)
	kinds := []event.Kind{event.KindTaskReceived, event.KindToolResult, event.KindChannelInbound}
	corrs := []string{"run-a", `run-"q"<&>`, "run-é", ""}
	for seed := range uint64(12) {
		rnd := rand.New(rand.NewPCG(seed, 1))
		j, err := Open(t.TempDir(), Options{SegmentBytes: 4000 + rnd.Int64N(20000)})
		if err != nil {
			t.Fatal(err)
		}
		for range 60 {
			size := rnd.IntN(200)
			if rnd.IntN(10) == 0 {
				size = 9000
			}
			if _, err := j.Append(event.Spec{
				Subject: `s"kind":"fake"`, Actor: "a", Kind: kinds[rnd.IntN(len(kinds))], CorrelationID: corrs[rnd.IntN(len(corrs))],
				Payload: map[string]any{"text": strings.Repeat("x", size), "kind": "task.received", "note": corrs[rnd.IntN(len(corrs))]},
			}); err != nil {
				t.Fatal(err)
			}
		}
		if seed%2 == 0 {
			if _, err := j.curFile.WriteString(`{"id":"torn","kind":"tool.res`); err != nil {
				t.Fatal(err)
			}
		}
		var all []*event.Event
		if err := j.Range(func(e *event.Event) error { all = append(all, e); return nil }); err != nil {
			t.Fatal(err)
		}
		pick := func(keep func(*event.Event) bool) string {
			var b strings.Builder
			for _, e := range all {
				if keep(e) {
					fmt.Fprint(&b, e.Seq, " ")
				}
			}
			return b.String()
		}
		seqs := func(evs []*event.Event) string {
			var b strings.Builder
			for _, e := range evs {
				fmt.Fprint(&b, e.Seq, " ")
			}
			return b.String()
		}
		for _, backBlock = range []int64{1, 7, 100, 4096, 1 << 20} {
			for _, corr := range corrs {
				var got []*event.Event
				if err := j.RangeRun(corr, func(e *event.Event) bool { got = append(got, e); return true }); err != nil {
					t.Fatal(err)
				}
				slices.Reverse(got)
				if want := pick(func(e *event.Event) bool { return e.CorrelationID == corr }); seqs(got) != want {
					t.Fatalf("seed %d block %d run %q: got %s, want %s", seed, backBlock, corr, seqs(got), want)
				}
			}
			tail, err := j.Tail(17)
			if err != nil || seqs(tail) != seqs(all[len(all)-17:]) {
				t.Fatalf("seed %d block %d: tail = %s, %v", seed, backBlock, seqs(tail), err)
			}
		}
		var got []*event.Event
		if err := j.RangeKinds(func(e *event.Event) error { got = append(got, e); return nil }, kinds[0], kinds[2]); err != nil {
			t.Fatal(err)
		}
		if want := pick(func(e *event.Event) bool { return e.Kind == kinds[0] || e.Kind == kinds[2] }); seqs(got) != want {
			t.Fatalf("seed %d kinds: got %s, want %s", seed, seqs(got), want)
		}
		if err := j.Close(); err != nil {
			t.Fatal(err)
		}
	}
}

// Reading one run must not read the history before it. Damage in the old part
// shows whether it was read.
func TestARunIsReadWithoutTheHistoryBeforeIt(t *testing.T) {
	defer func(b int64) { backBlock = b }(backBlock)
	backBlock = 2000
	now := time.Now().Add(-48 * time.Hour)
	j, err := Open(t.TempDir(), Options{Now: func() time.Time { return now }})
	if err != nil {
		t.Fatal(err)
	}
	defer j.Close()
	add := func(kind event.Kind, corr string) {
		if _, err := j.Append(event.Spec{Subject: "s", Actor: "a", Kind: kind, CorrelationID: corr, Payload: map[string]any{"tool": "shell", "pad": strings.Repeat("x", 300)}}); err != nil {
			t.Fatal(err)
		}
	}
	for range 100 {
		add(event.KindToolResult, "run-old")
	}
	now = time.Now()
	corr := "run-" + ulid.New()
	for range 30 {
		add(event.KindToolResult, corr)
	}
	path := j.segmentPath(1)
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	raw[0] = '!'
	if err := os.WriteFile(path, raw, 0o600); err != nil {
		t.Fatal(err)
	}
	if n, names := j.FoldTools(corr); n != 30 || len(names) != 30 {
		t.Errorf("counted %d tools, %d names, want 30", n, len(names))
	}
	seen := 0
	if err := j.RangeRun(corr, func(*event.Event) bool { seen++; return true }); err != nil || seen != 30 {
		t.Errorf("saw %d events, err %v: the scan went on into the old part", seen, err)
	}
	if err := j.Range(func(*event.Event) error { return nil }); err == nil {
		t.Fatal("the damage does not show, so this test proves nothing")
	}
}

// An id made by a clock far ahead must not hide its run.
func TestARunWithAnIDFromTheFutureIsFound(t *testing.T) {
	defer func(b int64) { backBlock = b }(backBlock)
	backBlock = 100
	corr := "run-" + ulid.New()
	j, err := Open(t.TempDir(), Options{Now: func() time.Time { return time.Now().Add(-24 * time.Hour) }})
	if err != nil {
		t.Fatal(err)
	}
	defer j.Close()
	for _, c := range []string{corr, corr, "x", "x", "x"} {
		if _, err := j.Append(event.Spec{Subject: "s", Actor: "a", Kind: event.KindToolResult, CorrelationID: c, Payload: map[string]any{"tool": "shell"}}); err != nil {
			t.Fatal(err)
		}
	}
	if n, _ := j.FoldTools(corr); n != 2 {
		t.Errorf("counted %d tools, want 2", n)
	}
}
