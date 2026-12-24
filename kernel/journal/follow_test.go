// SPDX-License-Identifier: MIT

package journal

import (
	"slices"
	"sync"
	"testing"

	"github.com/agezt/agezt/kernel/event"
)

type seqs struct{ all []int64 }

func seqFold(name string) Fold[*seqs] {
	return Fold[*seqs]{
		Name: name, Kinds: []event.Kind{"a", "b"}, New: func() *seqs { return &seqs{} },
		Add: func(s *seqs, e *event.Event) { s.all = append(s.all, e.Seq) },
	}
}

func followSeqs(t *testing.T, r Ranger, name, version string) []int64 {
	t.Helper()
	var got []int64
	if err := Follow(r, seqFold(name), version, func(s *seqs) { got = slices.Clone(s.all) }); err != nil {
		t.Fatal(err)
	}
	return got
}

// Every event counts once and in order, also when others append at the same time, the
// journal starts a new segment, or the kinds that matter are rare.
func TestFollowSeesEachEventOnce(t *testing.T) {
	defer func(b int64) { backBlock = b }(backBlock)
	backBlock = 700
	j, err := Open(t.TempDir(), Options{SegmentBytes: 5000})
	if err != nil {
		t.Fatal(err)
	}
	defer j.Close()
	add := func(k event.Kind) {
		if _, err := j.Append(event.Spec{Subject: "s", Actor: "a", Kind: k, Payload: map[string]any{"note": "a"}}); err != nil {
			t.Error(err)
		}
	}
	if got := followSeqs(t, j, "x", ""); len(got) != 0 {
		t.Fatalf("an empty journal gave %v", got)
	}
	var wg sync.WaitGroup
	for w := range 3 {
		wg.Go(func() {
			for i := range 40 {
				add([]event.Kind{"a", "b", "other", "other", "other"}[(w+i)%5])
			}
		})
	}
	for range 2 {
		wg.Go(func() {
			for range 40 {
				if got := followSeqs(t, j, "x", ""); !slices.IsSorted(got) || len(slices.Compact(slices.Clone(got))) != len(got) {
					t.Errorf("out of order, or twice: %v", got)
				}
			}
		})
	}
	wg.Wait()
	want := followSeqs(t, struct{ Ranger }{j}, "x", "")
	if got := followSeqs(t, j, "x", ""); !slices.Equal(got, want) || len(want) == 0 {
		t.Errorf("kept %v, want %v", got, want)
	}
	if got := followSeqs(t, j, "x", "2"); !slices.Equal(got, want) {
		t.Errorf("another version gave %v, want a new start: %v", got, want)
	}
}

// A state that was being changed when something went wrong is not used again.
func TestFollowStartsOverAfterAPanic(t *testing.T) {
	j, err := Open(t.TempDir(), Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer j.Close()
	for range 3 {
		if _, err := j.Append(event.Spec{Subject: "s", Actor: "a", Kind: "a"}); err != nil {
			t.Fatal(err)
		}
	}
	func() {
		defer func() { _ = recover() }()
		f := seqFold("x")
		keep := f.Add
		f.Add = func(s *seqs, e *event.Event) {
			keep(s, e)
			if e.Seq == 1 {
				panic("half way")
			}
		}
		_ = Follow(j, f, "", func(*seqs) {})
		t.Error("no panic")
	}()
	if got := followSeqs(t, j, "x", ""); len(got) != 3 {
		t.Errorf("after the panic = %v, want three events", got)
	}
}
