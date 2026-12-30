// SPDX-License-Identifier: MIT

package journal

// journal_open.go owns the cold-start path: the Open constructor that
// scans existing segments to recover the head sequence + hash and
// tightens the on-disk mode in place from 0755/0644 to 0700/0600
// (EXPOSE-001, 2026-08-12). The runtime surface (Close / Head / Append /
// Range) + the Journal type live in journal.go.

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"time"

	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/ulid"
)

// Open opens or creates a journal at dir. If dir contains existing segments,
// it scans them to recover the head sequence and hash. A chain break in any
// existing segment is reported as an error.
func Open(dir string, opt Options) (*Journal, error) {
	if opt.ReadOnly {
		return openReadOnly(dir)
	}
	if err := os.MkdirAll(dir, journalDirPerm); err != nil {
		return nil, fmt.Errorf("journal: mkdir %s: %w", dir, err)
	}
	// MkdirAll is a no-op on an existing directory, so a journal created before
	// this change would keep its 0755 forever. Tighten in place: without this,
	// the constants above only protect fresh installs and every existing one
	// stays exposed.
	//
	// Best-effort on purpose. My first version returned the error, which would
	// have refused to open the journal — and therefore failed daemon boot — on
	// any filesystem where chmod cannot succeed (some network mounts, some
	// container ownership setups). Refusing to start over a permissions nicety
	// inverts the cost: the operator loses the daemon entirely instead of losing
	// one hardening measure, and it contradicts the boot-resilience rule that a
	// recoverable mismatch warns and degrades rather than hard-failing.
	_ = os.Chmod(dir, journalDirPerm)
	j := &Journal{
		dir:      dir,
		segBytes: opt.SegmentBytes,
		now:      opt.Now,
		idGen:    opt.IDGen,
		head:     event.GenesisHash,
	}
	if j.segBytes <= 0 {
		j.segBytes = DefaultSegmentBytes
	}
	if j.now == nil {
		j.now = time.Now
	}
	if j.idGen == nil {
		j.idGen = ulid.New
	}

	segs, err := listSegments(dir)
	if err != nil {
		return nil, err
	}
	// Tighten segments written before this change. The directory mode above
	// already stops a fresh traversal, but a segment path that leaked (a backup,
	// a support bundle, a symlink) would still be world-readable, and the
	// journal has no purge path — history written yesterday is history forever.
	// Best-effort per file: a chmod failure must not make an otherwise healthy
	// journal unopenable.
	for _, s := range segs {
		_ = os.Chmod(s.path, journalSegmentPerm)
	}
	if len(segs) == 0 {
		// Fresh journal: start at segment 1.
		j.curIndex = 1
		if err := j.openCurrent(false); err != nil {
			return nil, err
		}
		return j, nil
	}

	// Recover: scan every segment in order to find seq and head.
	//
	// A corrupt record in the middle of the chain (disk damage, a manual edit,
	// tampering) used to abort Open, and with it daemon boot. Owner decision
	// 5.6 (architecture/21): quarantine + continue. The bytes from the first bad
	// record onward are moved aside — never deleted — the chain resumes from the
	// last verified event, and the first event of the resumed chain is a
	// journal.recovered record naming what was quarantined.
	for i, s := range segs {
		good, err := j.scanSegment(s)
		if err == nil {
			continue
		}
		if !isCorruption(err) || opt.FailOnCorruption {
			return nil, err // an I/O failure (nothing to quarantine), or the caller must not mutate
		}
		names, n, qerr := quarantineFrom(dir, segs[i:], good, j.now())
		if qerr != nil {
			return nil, fmt.Errorf("%w (quarantine failed: %v)", err, qerr)
		}
		j.recovery = &Recovery{BreakSeq: j.nextSeq, Reason: err.Error(), Quarantined: names, Bytes: n}
		segs = segs[:i+1]
		break
	}

	// Decide where to append: last segment if under threshold, else next.
	last := segs[len(segs)-1]
	j.curIndex = last.idx
	if err := j.keepBlankTail(last, opt.FailOnCorruption); err != nil {
		return nil, err
	}
	info, err := os.Stat(last.path)
	if err != nil {
		return nil, fmt.Errorf("journal: stat last segment: %w", err)
	}
	if info.Size() >= j.segBytes {
		j.curIndex++
		j.curBytes = 0
		if err := j.openCurrent(false); err != nil {
			return nil, err
		}
	} else {
		// A crash mid-write can leave a torn (newline-less) fragment at the end of
		// the last segment. Readers/recovery discard it (scanCompleteLines), but the
		// next append uses O_APPEND and would write AFTER the fragment, gluing a new
		// record onto the partial one — producing a line nothing can decode and
		// wedging the journal permanently. Truncate to the end of the last complete
		// line so the next append begins exactly where the last committed record
		// ended (the invariant: append offset == end of last committed line).
		good, _, err := lastCompleteOffset(last.path)
		if err != nil {
			return nil, err
		}
		if good != info.Size() {
			if err := os.Truncate(last.path, good); err != nil {
				return nil, fmt.Errorf("journal: truncate torn tail of %s: %w", last.path, err)
			}
		}
		j.curBytes = good
		if err := j.openCurrent(true); err != nil {
			return nil, err
		}
	}
	if j.recovery != nil {
		if err := j.recordRecovery(); err != nil {
			_ = j.Close()
			return nil, fmt.Errorf("journal: record recovery: %w", err)
		}
	}
	return j, nil
}

func openReadOnly(dir string) (*Journal, error) {
	j := &Journal{dir: dir, head: event.GenesisHash, readOnly: true}
	segs, err := listSegments(dir)
	if err != nil {
		return nil, err
	}
	for _, s := range segs {
		if _, err := j.scanSegment(s); err != nil {
			return nil, err
		}
	}
	return j, nil
}

// keepBlankTail sets the end of the last segment aside when it is overwritten with zeros. No
// record holds a zero byte, and a write that broke off leaves none: the disk lost what was
// there, perhaps the whole history. Cutting it off like a torn record would hide that.
func (j *Journal) keepBlankTail(last segment, refuse bool) error {
	good, blank, err := lastCompleteOffset(last.path)
	if err != nil || !blank {
		return err
	}
	broken := &CorruptionError{Path: last.path, Seq: j.nextSeq, Err: errors.New("the rest of the file is overwritten with zeros")}
	if refuse {
		return broken
	}
	names, n, err := quarantineFrom(j.dir, []segment{last}, good, j.now())
	if err != nil {
		return fmt.Errorf("%w (quarantine failed: %v)", broken, err)
	}
	if j.recovery == nil {
		j.recovery = &Recovery{BreakSeq: j.nextSeq, Reason: broken.Error()}
	}
	j.recovery.Quarantined = append(j.recovery.Quarantined, names...)
	j.recovery.Bytes += n
	return nil
}

// lastCompleteOffset returns the byte length of the newline-terminated prefix of
// the segment at path — i.e. the offset just past the last committed line. Any
// bytes after that are a torn final line (a crash mid-write) and are not a
// committed record. 0 means no complete line is present.
// blank says that zero bytes follow it.
func lastCompleteOffset(path string) (good int64, blank bool, err error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return 0, false, fmt.Errorf("journal: read %s: %w", path, err)
	}
	end := bytes.LastIndexByte(data, '\n') + 1
	return int64(end), bytes.IndexByte(data[end:], 0) >= 0, nil
}
