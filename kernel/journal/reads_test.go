// SPDX-License-Identifier: MIT

package journal

import (
	"errors"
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

func TestEscapedEventKinds(t *testing.T) {
	j, err := Open(t.TempDir(), Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer j.Close()
	for _, kind := range []event.Kind{"job.a&b", "job.\"quoted\"", "job.\\path"} {
		e, err := j.Append(event.Spec{Subject: "s", Actor: "a", Kind: kind})
		if err != nil {
			t.Fatal(err)
		}
		var seqs []int64
		err = j.RangeKinds(func(got *event.Event) error {
			seqs = append(seqs, got.Seq)
			return nil
		}, kind)
		if err != nil || !slices.Equal(seqs, []int64{e.Seq}) {
			t.Fatalf("kind %q: got %v, want [%d], err %v", kind, seqs, e.Seq, err)
		}
	}
}

func TestRangeBackAnyEmptyText(t *testing.T) {
	j := stampedJournal(t, t.TempDir())
	for _, texts := range [][]string{{""}, {"missing", ""}} {
		var seqs []int64
		err := j.RangeBackAny(texts, 0, func(e *event.Event) bool {
			seqs = append(seqs, e.Seq)
			return len(seqs) < 2
		})
		if err != nil || !slices.Equal(seqs, []int64{89, 88}) {
			t.Fatalf("texts %q: got %v, want [89 88], err %v", texts, seqs, err)
		}
	}
}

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

// RangeSince gives the events Range gives, in the window and of the kinds asked for.
func TestRangeSinceAgreesWithAFullScan(t *testing.T) {
	j, err := Open(t.TempDir(), Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer j.Close()
	var middle int64
	for i := range 40 {
		if i == 20 {
			time.Sleep(20 * time.Millisecond)
		}
		e, err := j.Append(event.Spec{Subject: "s", Actor: "a", Kind: []event.Kind{"a", "b", "c"}[i%3], Payload: map[string]any{"note": "b"}})
		if err != nil {
			t.Fatal(err)
		}
		if i == 20 {
			middle = e.TSUnixMS
		}
	}
	for _, since := range []int64{0, 1, middle, middle + 60_000} {
		var want, got []int64
		_ = j.Range(func(e *event.Event) error {
			if e.TSUnixMS >= since && (e.Kind == "a" || e.Kind == "b") {
				want = append(want, e.Seq)
			}
			return nil
		})
		for _, r := range []Ranger{j, struct{ Ranger }{j}} { // the journal, and a reader that is not one
			got = nil
			if err := RangeSince(r, since, func(e *event.Event) error { got = append(got, e.Seq); return nil }, "a", "b"); err != nil {
				t.Fatal(err)
			}
			slices.Sort(got)
			if !slices.Equal(got, want) {
				t.Errorf("since %d: %v, want %v", since, got, want)
			}
		}
	}
	stop := errors.New("stop")
	if err := RangeSince(j, 1, func(*event.Event) error { return stop }, "a"); !errors.Is(err, stop) {
		t.Errorf("the callback's error is lost: %v", err)
	}
}
