// SPDX-License-Identifier: MIT

package journal

import (
	"encoding/json"
	"errors"
	"os"

	"github.com/agezt/agezt/kernel/event"
)

var errIndexStale = errors.New("journal: index stale")

type eventLoc struct {
	seg uint32
	off int64
	len int32
}

type journalIndex struct {
	locs     []eventLoc
	byID     map[string]int64
	byCorr   map[string][]int64
	parent   map[string]string
	segBytes map[uint32]int64
}

func newJournalIndex() *journalIndex {
	return &journalIndex{
		byID:     make(map[string]int64),
		byCorr:   make(map[string][]int64),
		parent:   make(map[string]string),
		segBytes: make(map[uint32]int64),
	}
}

func (x *journalIndex) add(ev *event.Event, seg uint32, off int64, lineLen int) {
	seq := int64(len(x.locs))
	x.locs = append(x.locs, eventLoc{seg: seg, off: off, len: int32(lineLen)})
	if end := off + int64(lineLen) + 1; end > x.segBytes[seg] {
		x.segBytes[seg] = end
	}
	x.byID[ev.ID] = seq
	if ev.CorrelationID != "" {
		x.byCorr[ev.CorrelationID] = append(x.byCorr[ev.CorrelationID], seq)
	}
	if ev.Kind == event.KindSubAgentSpawned {
		var p struct {
			Child  string `json:"child_correlation"`
			Parent string `json:"parent"`
		}
		if json.Unmarshal(ev.Payload, &p) == nil && p.Child != "" && p.Parent != "" {
			x.parent[p.Child] = p.Parent
		}
	}
}

type seqLoc struct {
	seq int64
	loc eventLoc
}

func (j *Journal) indexSnapshot(seqs []int64) ([]seqLoc, bool) {
	j.mu.Lock()
	defer j.mu.Unlock()
	if j.idx == nil || len(j.idx.locs) != int(j.nextSeq) {
		return nil, false
	}
	out := make([]seqLoc, 0, len(seqs))
	for _, s := range seqs {
		if s < 0 || s >= int64(len(j.idx.locs)) {
			return nil, false
		}
		out = append(out, seqLoc{seq: s, loc: j.idx.locs[s]})
	}
	return out, true
}

func (j *Journal) fetchEvents(locs []seqLoc) ([]*event.Event, error) {
	files := map[uint32]*os.File{}
	defer func() {
		for _, f := range files {
			f.Close()
		}
	}()
	out := make([]*event.Event, 0, len(locs))
	for _, sl := range locs {
		f, ok := files[sl.loc.seg]
		if !ok {
			var err error
			f, err = os.Open(j.segmentPath(int(sl.loc.seg)))
			if err != nil {
				return nil, err
			}
			files[sl.loc.seg] = f
		}
		buf := make([]byte, sl.loc.len)
		if _, err := f.ReadAt(buf, sl.loc.off); err != nil {
			return nil, err
		}
		ev, err := event.Decode(buf)
		if err != nil {
			return nil, err
		}
		if ev.Seq != sl.seq {
			return nil, errIndexStale
		}
		out = append(out, ev)
	}
	return out, nil
}

func (j *Journal) indexUsable() bool {
	j.mu.Lock()
	if j.idx == nil || len(j.idx.locs) != int(j.nextSeq) {
		j.mu.Unlock()
		return false
	}
	expected := make(map[uint32]int64, len(j.idx.segBytes))
	for seg, n := range j.idx.segBytes {
		expected[seg] = n
	}
	j.mu.Unlock()
	segs, err := listSegments(j.dir)
	if err != nil {
		return false
	}
	seen := make(map[uint32]bool, len(segs))
	for _, s := range segs {
		info, err := os.Stat(s.path)
		if err != nil || info.Size() != expected[uint32(s.idx)] {
			return false
		}
		seen[uint32(s.idx)] = true
	}
	for seg, n := range expected {
		if n > 0 && !seen[seg] {
			return false
		}
	}
	return true
}

func (j *Journal) fetchSeqs(seqs []int64) ([]*event.Event, error) {
	locs, ok := j.indexSnapshot(seqs)
	if !ok {
		return nil, errIndexStale
	}
	return j.fetchEvents(locs)
}

func (j *Journal) lookupSeq(id string) (int64, bool) {
	j.mu.Lock()
	defer j.mu.Unlock()
	if j.idx == nil {
		return 0, false
	}
	seq, ok := j.idx.byID[id]
	return seq, ok
}

func (j *Journal) corrSeqs(corr string) ([]int64, bool) {
	j.mu.Lock()
	defer j.mu.Unlock()
	if j.idx == nil {
		return nil, false
	}
	seqs := j.idx.byCorr[corr]
	out := make([]int64, len(seqs))
	copy(out, seqs)
	return out, true
}
