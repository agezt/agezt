// SPDX-License-Identifier: MIT

package journal

// Reads that do not pay for the whole history. The journal is never purged, so a
// scan that decodes every event gets slower every day the daemon runs. Work that
// happens on every run, every message or every minute has to use these.

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"slices"
	"strconv"
	"time"

	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/ulid"
)

// Ranger is the forward read every journal reader accepts.
type Ranger interface {
	Range(fn func(*event.Event) error) error
}

var kindField = []byte(`"kind":"`)

// lineKind reads an event's kind without decoding the event. The fields before
// it are plain strings, in which a quote is escaped, so the first match is the
// field itself.
func lineKind(line []byte) (event.Kind, bool) {
	_, rest, ok := bytes.Cut(line, kindField)
	if !ok {
		return "", false
	}
	kind, _, ok := bytes.Cut(rest, []byte{'"'})
	if bytes.IndexByte(kind, '\\') >= 0 {
		// A JSON escape can change the value or hide a quote inside the kind.
		var row struct {
			Kind event.Kind `json:"kind"`
		}
		if err := json.Unmarshal(line, &row); err != nil {
			return "", false
		}
		return row.Kind, true
	}
	return event.Kind(kind), ok
}

// RangeKinds is Range over the events of some kinds. The others are skipped
// without being decoded, which is where the time of a full scan goes.
func (j *Journal) RangeKinds(fn func(*event.Event) error, kinds ...event.Kind) error {
	return j.rangeLines(func(line []byte) bool {
		kind, ok := lineKind(line)
		return !ok || slices.Contains(kinds, kind)
	}, fn)
}

// RangeKinds reads some kinds from any reader, the fast way when it has one.
func RangeKinds(r Ranger, fn func(*event.Event) error, kinds ...event.Kind) error {
	if j, ok := r.(*Journal); ok {
		return j.RangeKinds(fn, kinds...)
	}
	return r.Range(func(e *event.Event) error {
		if !slices.Contains(kinds, e.Kind) {
			return nil
		}
		return fn(e)
	})
}

// Stamp is what can be told of an event without decoding it.
type Stamp struct {
	Seq      int64
	TSUnixMS int64
	Kind     event.Kind
}

// lineStamp reads an event's stamp from its line. The numbers stand before every
// text that somebody else could have written.
func lineStamp(line []byte) (s Stamp, ok bool) {
	number := func(field string) int64 {
		_, rest, found := bytes.Cut(line, []byte(field))
		end := bytes.IndexByte(rest, ',')
		if !found || end < 0 {
			ok = false
			return 0
		}
		n, err := strconv.ParseInt(string(rest[:end]), 10, 64)
		ok = ok && err == nil
		return n
	}
	s.Kind, ok = lineKind(line)
	s.Seq, s.TSUnixMS = number(`"seq":`), number(`"ts_unix_ms":`)
	return s, ok
}

// RangeStamps shows want the stamp of every event, in the journal's order, and
// decodes for fn only those it accepts. What just counts accepts none; its fn may
// be nil.
func RangeStamps(r Ranger, want func(Stamp) bool, fn func(*event.Event) error) error {
	each := func(e *event.Event) error {
		if !want(Stamp{e.Seq, e.TSUnixMS, e.Kind}) {
			return nil
		}
		return fn(e)
	}
	j, ok := r.(*Journal)
	if !ok {
		return r.Range(each)
	}
	asked := false // the line at hand has been shown to want
	return j.rangeLines(func(line []byte) bool {
		var s Stamp
		s, asked = lineStamp(line)
		return !asked || want(s)
	}, func(e *event.Event) error {
		if asked {
			return fn(e)
		}
		return each(e)
	})
}

// Newest gives the last n events of some kinds, in the journal's order. A real
// journal is read from its end only as far as that takes.
func Newest(r Ranger, n int, kinds ...event.Kind) ([]*event.Event, error) {
	if n <= 0 {
		return nil, nil
	}
	var out []*event.Event
	j, ok := r.(*Journal)
	if !ok {
		err := RangeKinds(r, func(e *event.Event) error { out = append(out, e); return nil }, kinds...)
		return out[max(len(out)-n, 0):], err
	}
	texts := make([]string, len(kinds))
	for i, k := range kinds {
		texts[i] = string(k)
	}
	err := j.RangeBackAny(texts, 0, func(e *event.Event) bool {
		if slices.Contains(kinds, e.Kind) {
			out = append(out, e)
		}
		return len(out) < n
	})
	slices.Reverse(out)
	return out, err
}

// RangeText reads the events that may hold one of texts as a whole JSON string, in
// the journal's order. It gives too many rather than too few: fn still checks the
// field it means. An empty text is left out.
func RangeText(r Ranger, fn func(*event.Event) error, texts ...string) error {
	j, ok := r.(*Journal)
	if !ok {
		return r.Range(fn)
	}
	var needles [][]byte
	for _, text := range texts {
		if text == "" {
			continue
		}
		needle, err := json.Marshal(text)
		if err != nil {
			return err
		}
		needles = append(needles, needle)
	}
	return j.rangeLines(func(line []byte) bool {
		if _, ok := lineKind(line); !ok {
			return true // damaged: decoding it says so
		}
		return slices.ContainsFunc(needles, func(n []byte) bool { return bytes.Contains(line, n) })
	}, fn)
}

// RangeSince reads the events of some kinds from sinceMS on; 0 reads them all. The
// order is not the journal's: a real journal is read from its end, so that a short
// window of a long history is cheap.
func RangeSince(r Ranger, sinceMS int64, fn func(*event.Event) error, kinds ...event.Kind) error {
	j, ok := r.(*Journal)
	if !ok || sinceMS <= 0 {
		return RangeKinds(r, func(e *event.Event) error {
			if e.TSUnixMS < sinceMS {
				return nil
			}
			return fn(e)
		}, kinds...)
	}
	texts := make([]string, len(kinds))
	for i, k := range kinds {
		texts[i] = string(k)
	}
	var failed error
	err := j.RangeBackAny(texts, sinceMS, func(e *event.Event) bool {
		if e.TSUnixMS >= sinceMS && slices.Contains(kinds, e.Kind) {
			failed = fn(e)
		}
		return failed == nil
	})
	return errors.Join(failed, err)
}

// RangeBack calls fn for the events that contain text, newest first, until fn
// returns false. text is matched against a JSON string anywhere in the event, so
// fn still has to check the field it means; "" matches every event. With sinceMS
// > 0 the scan ends soon after it has passed that time.
func (j *Journal) RangeBack(text string, sinceMS int64, fn func(*event.Event) bool) error {
	if text == "" {
		return j.rangeBack([][]byte{nil}, before(sinceMS), fn)
	}
	return j.RangeBackAny([]string{text}, sinceMS, fn)
}

// RangeBackAny is RangeBack for the events that contain any of texts.
func (j *Journal) RangeBackAny(texts []string, sinceMS int64, fn func(*event.Event) bool) error {
	needles := make([][]byte, len(texts))
	for i, text := range texts {
		if text == "" {
			return j.RangeBack("", sinceMS, fn)
		}
		var err error
		if needles[i], err = json.Marshal(text); err != nil {
			return err
		}
	}
	return j.rangeBack(needles, before(sinceMS), fn)
}

// before tells rangeBack to end at a time; 0 has no end.
func before(sinceMS int64) func(*event.Event) bool {
	if sinceMS <= 0 {
		return nil
	}
	return func(oldest *event.Event) bool { return oldest.TSUnixMS < sinceMS }
}

// rangeBack reads the lines that hold one of needles, newest first, until fn returns
// false. Every block it asks past, with the oldest event so far, whether to end.

func (j *Journal) rangeBack(needles [][]byte, past func(*event.Event) bool, fn func(*event.Event) bool) error {
	segs, err := listSegments(j.dir)
	if err != nil {
		return err
	}
	for _, s := range slices.Backward(segs) {
		more, err := segmentBack(s.path, needles, past, fn)
		if err != nil || !more {
			return err
		}
	}
	return nil
}

// backBlock is how much of a segment is read at a time.
var backBlock int64 = 1 << 20

func segmentBack(path string, needles [][]byte, past func(*event.Event) bool, fn func(*event.Event) bool) (more bool, err error) {
	f, err := os.Open(path)
	if err != nil {
		return false, fmt.Errorf("journal: open %s: %w", path, err)
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return false, fmt.Errorf("journal: stat %s: %w", path, err)
	}
	decode := func(line []byte) (*event.Event, error) {
		e, err := event.Decode(line)
		if err != nil {
			return nil, fmt.Errorf("journal: decode in %s: %w", path, err)
		}
		return e, nil
	}

	wanted := func(b []byte) bool {
		return slices.ContainsFunc(needles, func(needle []byte) bool { return bytes.Contains(b, needle) })
	}

	pos, block := info.Size(), backBlock
	var head []byte    // the start of a line whose end has been read already
	committed := false // whether that end was a newline; an unfinished last line is no record
	for pos > 0 {
		n := min(block, pos)
		pos -= n
		buf := make([]byte, n, n+int64(len(head)))
		if _, err := f.ReadAt(buf, pos); err != nil && err != io.EOF {
			return false, fmt.Errorf("journal: read %s: %w", path, err)
		}
		buf = append(buf, head...)
		if !committed {
			end := bytes.LastIndexByte(buf, '\n')
			if end < 0 {
				head = nil
				continue
			}
			buf, committed = buf[:end], true
		}
		lines := buf
		if pos > 0 {
			nl := bytes.IndexByte(buf, '\n')
			if nl < 0 { // one long line: read on in bigger steps
				head = buf
				block *= 2
				continue
			}
			head, lines = buf[:nl], buf[nl+1:]
		}
		oldest, _, _ := bytes.Cut(lines, []byte{'\n'})
		if wanted(lines) {
			for rest := lines; rest != nil; {
				line := rest
				if nl := bytes.LastIndexByte(rest, '\n'); nl >= 0 {
					line, rest = rest[nl+1:], rest[:nl]
				} else {
					rest = nil
				}
				if len(line) == 0 || !wanted(line) {
					continue
				}
				e, err := decode(line)
				if err != nil {
					return false, err
				}
				if !fn(e) {
					return false, nil
				}
			}
		}
		if past != nil && len(oldest) > 0 {
			e, err := decode(oldest)
			if err != nil {
				return false, err
			}
			if past(e) {
				return false, nil
			}
		}
	}
	return true, nil
}

// RangeRun calls fn for the events of one run, newest first, until fn returns
// false.
func (j *Journal) RangeRun(corr string, fn func(*event.Event) bool) error {
	return j.RangeAboutRun(corr, func(e *event.Event) bool {
		return e.CorrelationID != corr || fn(e)
	})
}

// RangeAboutRun is RangeRun with the events of other runs that name this one,
// such as the parent's record of having started it.
func (j *Journal) RangeAboutRun(corr string, fn func(*event.Event) bool) error {
	since, found := runSince(corr), false
	err := j.RangeBack(corr, since, func(e *event.Event) bool { found = true; return fn(e) })
	if err == nil && !found && since > 0 {
		// Nothing at all: the id may come from a clock that was ahead of ours.
		return j.RangeBack(corr, 0, fn)
	}
	return err
}

// runSince is a time before which a run has no events: its id says when it was
// made. The hour allows for a clock that was set back since; one set back further
// in the middle of a run hides the part before that. An id of another shape says
// nothing, and gives 0.
func runSince(corr string) int64 {
	if len(corr) < ulid.EncodedSize {
		return 0
	}
	made, ok := ulid.Time(corr[len(corr)-ulid.EncodedSize:])
	if !ok {
		return 0
	}
	return max(made.Add(-time.Hour).UnixMilli(), 0)
}
