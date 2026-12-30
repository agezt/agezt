// SPDX-License-Identifier: MIT

package journal

// Provenance: Journal core: Options + Journal struct + Close + Head + Append + Range
//             + the lastCompleteOffset helper used by Open. The Open path (the
//             cold-start scan of existing segments + the 0644→0600 tightening) lives
//             in journal_open.go. Code extracted from journal.go during the Day-60
//             god-file split. Public API unchanged.

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"sync"
	"time"

	"github.com/agezt/agezt/kernel/event"
)

// DefaultSegmentBytes is the default rotation threshold (DECISIONS D1).
const DefaultSegmentBytes int64 = 64 * 1024 * 1024

// segmentExt is the JSONL segment file extension.
const segmentExt = ".jsonl"

// segmentDigits is the zero-padded width of segment-index filenames.
const segmentDigits = 8

// Options tweak Journal behavior. Zero values pick sensible defaults.
type Options struct {
	// SegmentBytes is the rotation threshold in bytes. <=0 → default.
	SegmentBytes int64
	// Now is the time source used for event timestamps. nil → time.Now.
	Now func() time.Time
	// IDGen mints event IDs. nil → ulid.New.
	IDGen func() string
	// FailOnCorruption makes Open return a corrupt mid-chain record as an
	// error instead of quarantining it. Offline tools (agt backup/import/
	// restore) set it: only the daemon may move a journal's bytes aside.
	FailOnCorruption bool
	// ReadOnly changes nothing on disk: the journal may belong to a daemon that runs, and
	// a last line that looks torn may be one that it is writing. Implies
	// FailOnCorruption; Append fails.
	ReadOnly bool
}

// Journal owns the on-disk event log under a single directory.
type Journal struct {
	dir      string
	segBytes int64
	now      func() time.Time
	idGen    func() string

	mu       sync.Mutex
	nextSeq  int64
	head     string // last event hash, GenesisHash for an empty chain
	readOnly bool
	curFile  *os.File
	curBytes int64
	// torn: a failed append may have left bytes after curBytes.
	torn     bool
	curIndex int // current segment number (1-based)

	// recovery is set when Open quarantined a corrupt suffix (see Recovery).
	recovery *Recovery

	// follows holds what Follow keeps, by the fold's name.
	follows sync.Map
}

// Permissions for the journal directory and its segments (EXPOSE-001,
// 2026-08-12). The journal holds full prompts, raw tool arguments, tool outputs
// and captured HTTP Authorization / Set-Cookie headers — the most sensitive
// at-rest data the daemon owns — and it shipped world-readable (0644 segments in
// a 0755 directory) while the vault, artifacts, auth tokens and datalake all
// used 0600/0700. Any other local user could read the entire history with no
// credential.
//
// The journal is append-only with no purge path, so a redaction miss is
// permanent; that makes the at-rest mode the cheapest defence available and the
// one worth getting right.
const (
	journalDirPerm     = 0o700
	journalSegmentPerm = 0o600
)

// Close flushes and closes the current segment.
func (j *Journal) Close() error {
	j.mu.Lock()
	defer j.mu.Unlock()
	if j.curFile == nil {
		return nil
	}
	err := j.curFile.Close()
	j.curFile = nil
	return err
}

// Head returns the latest assigned sequence (0 for an empty journal) and
// the latest event hash (GenesisHash for an empty journal).
func (j *Journal) Head() (seq int64, hash string) {
	j.mu.Lock()
	defer j.mu.Unlock()
	return j.nextSeq - 1, j.head
}

// Append assigns identity (ULID + monotonic seq + ts + prev_hash), computes
// the chain hash, writes the event to the current segment, fsyncs, rotates
// if needed, and returns the persisted event.
//
// The write is durable before the function returns — bus publication can
// safely follow (durable-before-publish, TASKS P0-BUS-03).
func (j *Journal) Append(spec event.Spec) (*event.Event, error) {
	j.mu.Lock()
	defer j.mu.Unlock()
	if j.readOnly {
		return nil, errors.New("journal: opened to read only")
	}

	id := j.idGen()
	seq := j.nextSeq
	ts := j.now()
	prev := j.head

	e, err := event.New(spec, id, seq, ts, prev)
	if err != nil {
		return nil, err
	}

	line, err := json.Marshal(e)
	if err != nil {
		return nil, fmt.Errorf("journal: marshal event: %w", err)
	}
	line = append(line, '\n')

	if err := j.writeAndSync(line); err != nil {
		return nil, err
	}
	j.head = e.Hash
	j.nextSeq++
	return e, nil
}

// Range iterates every event in seq order, calling fn for each. Iteration
// stops at the first non-nil error returned by fn (returned to the caller)
// or at the first parse error in a segment. Use Verify for chain integrity.
func (j *Journal) Range(fn func(*event.Event) error) error {
	return j.rangeLines(nil, fn)
}

// rangeLines is Range over the lines want accepts (nil accepts all).
func (j *Journal) rangeLines(want func(line []byte) bool, fn func(*event.Event) error) error {
	segs, err := listSegments(j.dir)
	if err != nil {
		return err
	}
	for _, s := range segs {
		if err := segmentLines(s.path, want, fn); err != nil {
			return err
		}
	}
	return nil
}

func segmentLines(path string, want func(line []byte) bool, fn func(*event.Event) error) error {
	f, err := os.Open(path)
	if err != nil {
		return fmt.Errorf("journal: open %s: %w", path, err)
	}
	defer f.Close() // also when fn panics
	return rangeCompleteLines(path, f, func(line []byte) error {
		if want != nil && !want(line) {
			return nil
		}
		ev, err := event.Decode(line)
		if err != nil {
			return fmt.Errorf("journal: decode in %s: %w", path, err)
		}
		return fn(ev)
	})
}

// Tail returns the last n events in seq order. It reads backwards and stops as
// soon as it has enough, so it costs the same however long the history is.
// For n <= 0 it returns nil. Fewer than n total events returns them all.
//
// Concurrency matches Range: no lock is held, so a Tail runs alongside Append
// (it reads complete, fsync'd lines). The current segment may gain events during
// the read; Tail reflects whatever was durably written when it reached EOF.
