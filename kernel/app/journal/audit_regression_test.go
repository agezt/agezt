// SPDX-License-Identifier: MIT

package journal

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/event"
	corejournal "github.com/agezt/agezt/kernel/journal"
)

type interleavedExportJournal struct {
	j            *corejournal.Journal
	appendOnScan func()
}

func (w *interleavedExportJournal) Head() (int64, string)              { return w.j.Head() }
func (w *interleavedExportJournal) Tail(n int) ([]*event.Event, error) { return w.j.Tail(n) }
func (w *interleavedExportJournal) Range(fn func(*event.Event) error) error {
	if w.appendOnScan != nil {
		w.appendOnScan()
	}
	return w.j.Range(fn)
}
func (w *interleavedExportJournal) RangeBackAny(texts []string, sinceMS int64, fn func(*event.Event) bool) error {
	return w.j.RangeBackAny(texts, sinceMS, fn)
}
func (w *interleavedExportJournal) RangeBack(text string, sinceMS int64, fn func(*event.Event) bool) error {
	return w.j.RangeBack(text, sinceMS, fn)
}
func (w *interleavedExportJournal) RangeRun(corr string, fn func(*event.Event) bool) error {
	return w.j.RangeRun(corr, fn)
}

// TestExport_CapsAtSampledHeadOnConcurrentAppend verifies F10: events appended
// between Head() and Range() do not advance LastSeq past HeadSeq or break
// HeadHash attestation (including on an initially empty journal).
func TestExport_CapsAtSampledHeadOnConcurrentAppend(t *testing.T) {
	// Non-empty journal with concurrent append during scan.
	j, err := corejournal.Open(t.TempDir(), corejournal.Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer j.Close()
	for i := 0; i < 3; i++ {
		if _, err := j.Append(event.Spec{Subject: "s", Kind: event.KindInfo, Actor: "sys"}); err != nil {
			t.Fatal(err)
		}
	}
	appended := false
	w := &interleavedExportJournal{j: j, appendOnScan: func() {
		if !appended {
			appended = true
			_, _ = j.Append(event.Spec{Subject: "late", Kind: event.KindInfo, Actor: "sys"})
		}
	}}
	out, err := New(w, nil, time.Now).Export(context.Background(), opapi.JournalExportRequest{})
	if err != nil {
		t.Fatal(err)
	}
	if out.Count != 3 || out.LastSeq != out.HeadSeq || out.Events[2].Hash != out.HeadHash {
		t.Fatalf("export leaked past sampled head: count=%d last=%d head=%d hashMatch=%v",
			out.Count, out.LastSeq, out.HeadSeq, out.Events[len(out.Events)-1].Hash == out.HeadHash)
	}

	// Empty journal with concurrent append of seq 0.
	jEmpty, err := corejournal.Open(t.TempDir(), corejournal.Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer jEmpty.Close()
	wEmpty := &interleavedExportJournal{j: jEmpty, appendOnScan: func() {
		_, _ = jEmpty.Append(event.Spec{Subject: "first", Kind: event.KindInfo, Actor: "sys"})
	}}
	outEmpty, err := New(wEmpty, nil, time.Now).Export(context.Background(), opapi.JournalExportRequest{})
	if err != nil {
		t.Fatal(err)
	}
	if outEmpty.Count != 0 || outEmpty.FirstSeq != -1 || outEmpty.LastSeq != -1 || outEmpty.HeadSeq != 0 {
		t.Fatalf("empty export leaked concurrent event: %+v", outEmpty)
	}
}

// TestExport_UnscopedSinceRemainsContiguousOnBackwardClockStep verifies F11:
// once an unscoped since_ms export window starts, backward wall-clock steps do
// not drop interior or tail events and break the hash chain.
func TestExport_UnscopedSinceRemainsContiguousOnBackwardClockStep(t *testing.T) {
	timestamps := []int64{1000, 5000, 4990, 5010}
	idx := 0
	j, err := corejournal.Open(t.TempDir(), corejournal.Options{
		Now: func() time.Time {
			ts := time.UnixMilli(timestamps[idx])
			if idx+1 < len(timestamps) {
				idx++
			}
			return ts
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	defer j.Close()
	for range timestamps {
		if _, err := j.Append(event.Spec{Subject: "tick", Kind: event.KindInfo, Actor: "sys"}); err != nil {
			t.Fatal(err)
		}
	}

	var req opapi.JournalExportRequest
	if err := json.Unmarshal([]byte(`{"since_ms":1000}`), &req); err != nil {
		t.Fatal(err)
	}
	out, err := New(j, nil, func() time.Time { return time.UnixMilli(6000) }).Export(context.Background(), req)
	if err != nil {
		t.Fatal(err)
	}
	if out.Count != 3 || out.FirstSeq != 1 || out.LastSeq != 3 {
		t.Fatalf("unexpected export slice: count=%d first=%d last=%d", out.Count, out.FirstSeq, out.LastSeq)
	}
	for i := 1; i < len(out.Events); i++ {
		if out.Events[i].PrevHash != out.Events[i-1].Hash {
			t.Fatalf("hash chain broken between seq %d and %d", out.Events[i-1].Seq, out.Events[i].Seq)
		}
	}
}

// TestCacheStats_NilCostDoesNotPanic verifies F12: calling CacheStats on a
// Service created without WithCost does not panic on budget.consumed events.
func TestCacheStats_NilCostDoesNotPanic(t *testing.T) {
	j, err := corejournal.Open(t.TempDir(), corejournal.Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer j.Close()
	if _, err := j.Append(event.Spec{
		Subject: "budget", Kind: event.KindBudgetConsumed, Actor: "sys",
		Payload: map[string]any{"model": "gpt-5", "input_tokens": 100, "output_tokens": 50, "cached_input_tokens": 25, "cost_microcents": 10},
	}); err != nil {
		t.Fatal(err)
	}
	out, err := New(j, nil, time.Now).CacheStats(context.Background(), opapi.JournalCacheStatsRequest{})
	if err != nil {
		t.Fatal(err)
	}
	if out.Calls != 1 || out.CachedInputTokens != 25 || out.SavedMicrocents != 0 {
		t.Fatalf("unexpected CacheStats output: %+v", out)
	}
}
