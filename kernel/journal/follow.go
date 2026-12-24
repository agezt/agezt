// SPDX-License-Identifier: MIT

package journal

import (
	"fmt"
	"slices"
	"sync"

	"github.com/agezt/agezt/kernel/event"
)

// Fold is something added up from the journal's events, such as one row per run.
type Fold[T any] struct {
	// Name identifies the fold in its journal.
	Name string
	// Kinds are the events Add looks at.
	Kinds []event.Kind
	// New makes an empty state. It must be a pointer or a map: Add changes it.
	New func() T
	// Add takes the events in the journal's order.
	Add func(T, *event.Event)
}

// followed is the state of one fold, up to and including the event seq.
type followed struct {
	mu      sync.Mutex
	version string
	seq     int64
	state   any
}

// Follow gives read the state of f after all events so far. A real journal keeps the
// state for as long as it is open, so that only the first call reads the history and
// later ones just what is new; another version starts over. read runs alone: what it
// hands out must be a copy. Any other reader is added up from the start each time.
func Follow[T any](r Ranger, f Fold[T], version string, read func(T)) error {
	j, ok := r.(*Journal)
	if !ok {
		state := f.New()
		if err := RangeKinds(r, func(e *event.Event) error { f.Add(state, e); return nil }, f.Kinds...); err != nil {
			return err
		}
		read(state)
		return nil
	}
	kept, _ := j.follows.LoadOrStore(f.Name, &followed{})
	w := kept.(*followed)
	w.mu.Lock()
	defer w.mu.Unlock()

	state, ok := w.state.(T)
	fresh := !ok || w.version != version
	head, _ := j.Head() // before reading, so that nothing appended meanwhile is taken as read
	if fresh {
		state = f.New()
	}
	// Until the end is reached the state is of no use, also when Add panics.
	w.state = nil
	seq := head
	add := func(e *event.Event) error {
		f.Add(state, e)
		seq = max(seq, e.Seq)
		return nil
	}
	if fresh {
		if err := j.RangeKinds(add, f.Kinds...); err != nil {
			return fmt.Errorf("%s: %w", f.Name, err)
		}
	} else if head > w.seq {
		news, err := j.after(w.seq, f.Kinds)
		if err != nil {
			return fmt.Errorf("%s: %w", f.Name, err)
		}
		for _, e := range slices.Backward(news) {
			_ = add(e)
		}
	} else {
		seq = w.seq
	}
	w.state, w.version, w.seq = state, version, seq
	read(state)
	return nil
}

// after reads the events of some kinds that come after seq, newest first.
func (j *Journal) after(seq int64, kinds []event.Kind) ([]*event.Event, error) {
	needles := make([][]byte, len(kinds))
	for i, k := range kinds {
		needles[i] = []byte(`"` + string(k) + `"`)
	}
	var out []*event.Event
	err := j.rangeBack(needles, func(oldest *event.Event) bool { return oldest.Seq <= seq }, func(e *event.Event) bool {
		if e.Seq > seq && slices.Contains(kinds, e.Kind) {
			out = append(out, e)
		}
		return e.Seq > seq
	})
	return out, err
}

// RunEvents gives the events of one run in the journal's order.
func RunEvents(r Ranger, corr string) ([]*event.Event, error) {
	var out []*event.Event
	if j, ok := r.(*Journal); ok {
		err := j.RangeRun(corr, func(e *event.Event) bool { out = append(out, e); return true })
		slices.Reverse(out)
		return out, err
	}
	err := r.Range(func(e *event.Event) error {
		if e.CorrelationID == corr {
			out = append(out, e)
		}
		return nil
	})
	return out, err
}
