// SPDX-License-Identifier: MIT

package journal

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/agezt/agezt/kernel/event"
)

// decoded is a reader without the fast ways, which has to give the same.
type decoded struct{ j *Journal }

func (d decoded) Range(fn func(*event.Event) error) error { return d.j.Range(fn) }

func stampedJournal(t *testing.T, dir string) *Journal {
	t.Helper()
	j, err := Open(dir, Options{SegmentBytes: 4096})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = j.Close() })
	kinds := []event.Kind{event.KindToolResult, event.KindInfo, event.KindPolicyDecision}
	for i := range 90 {
		text := fmt.Sprintf(`"seq":7,"ts_unix_ms":8,"kind":"tool.result" %d`, i)
		if _, err := j.Append(event.Spec{Subject: text, Actor: text, Kind: kinds[i%3], CorrelationID: text,
			Payload: map[string]any{"seq": 7, "ts_unix_ms": 8, "kind": "tool.result"}}); err != nil {
			t.Fatal(err)
		}
	}
	return j
}

func TestAStampIsWhatTheEventSays(t *testing.T) {
	j := stampedJournal(t, t.TempDir())
	read := func(r Ranger) (stamps []Stamp, seqs []int64) {
		if err := RangeStamps(r, func(s Stamp) bool {
			stamps = append(stamps, s)
			return s.Kind == event.KindInfo && s.Seq > 40
		}, func(e *event.Event) error { seqs = append(seqs, e.Seq); return nil }); err != nil {
			t.Fatal(err)
		}
		return stamps, seqs
	}
	stamps, seqs := read(j)
	wantStamps, wantSeqs := read(decoded{j})
	if len(stamps) != 90 || !slices.Equal(stamps, wantStamps) || len(seqs) == 0 || !slices.Equal(seqs, wantSeqs) {
		t.Errorf("stamps %v\nwant %v\nevents %v, want %v", stamps, wantStamps, seqs, wantSeqs)
	}
}

func TestADamagedLineIsNotCountedSilently(t *testing.T) {
	dir := t.TempDir()
	j := stampedJournal(t, dir)
	first := filepath.Join(dir, "00000001.jsonl")
	b, err := os.ReadFile(first)
	if err != nil {
		t.Fatal(err)
	}
	b = bytes.Replace(b, []byte(`"seq":3,`), []byte(`"seq":x,`), 1)
	if err := os.WriteFile(first, b, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := RangeStamps(j, func(Stamp) bool { return false }, nil); err == nil {
		t.Error("the damaged line was passed over")
	}

	// The newest events do not need that part of the journal.
	got, err := Newest(j, 5, event.KindToolResult, event.KindPolicyDecision)
	if err != nil {
		t.Fatalf("Newest read further back than it had to: %v", err)
	}
	var seqs []int64
	for _, e := range got {
		seqs = append(seqs, e.Seq)
	}
	if want := []int64{83, 84, 86, 87, 89}; !slices.Equal(seqs, want) {
		t.Errorf("newest = %v, want %v", seqs, want)
	}
}

func TestNewestIsTheEndOfTheWholeRead(t *testing.T) {
	j := stampedJournal(t, t.TempDir())
	for _, n := range []int{0, 1, 7, 60, 1000} {
		got, err := Newest(j, n, event.KindToolResult, event.KindPolicyDecision)
		want, wantErr := Newest(decoded{j}, n, event.KindToolResult, event.KindPolicyDecision)
		if err != nil || wantErr != nil || len(got) != min(n, 60) {
			t.Fatalf("%d: %d events, %v, %v", n, len(got), err, wantErr)
		}
		if !slices.EqualFunc(got, want, func(a, b *event.Event) bool { return a.Seq == b.Seq }) {
			t.Errorf("%d: the two reads differ", n)
		}
	}
}
