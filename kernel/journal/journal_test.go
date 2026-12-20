// SPDX-License-Identifier: MIT

package journal

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/event"
)

func newTestJournal(t *testing.T, segBytes int64) *Journal {
	t.Helper()
	dir := t.TempDir()
	j, err := Open(dir, Options{
		SegmentBytes: segBytes,
		Now:          func() time.Time { return time.UnixMilli(1_700_000_000_000) },
		IDGen:        sequentialIDs(),
	})
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { j.Close() })
	return j
}

// sequentialIDs returns an IDGen that produces deterministic, ULID-shaped
// strings ("01H..." prefix kept; only the tail varies). Determinism makes
// hash-chain tests reproducible.
func sequentialIDs() func() string {
	var n int
	return func() string {
		n++
		return fmt.Sprintf("01HQRSTUVWXYZ0123456789%04d", n)
	}
}

// TestAppend_FsyncFailureLeavesNoDuplicateSeq pins the fsync-failure recovery: a
// failed fsync must not leave its line in the segment. Append advances seq/head
// only on success, so a left-behind line would make the next append reuse the same
// seq, producing two same-seq lines that trip ErrChainBreak and refuse to boot.
func TestAppend_FsyncFailureLeavesNoDuplicateSeq(t *testing.T) {
	dir := t.TempDir()
	open := func() *Journal {
		j, err := Open(dir, Options{
			SegmentBytes: 1 << 20, // large: keep everything in one segment
			Now:          func() time.Time { return time.UnixMilli(1_700_000_000_000) },
			IDGen:        sequentialIDs(),
		})
		if err != nil {
			t.Fatalf("Open: %v", err)
		}
		return j
	}
	spec := func() event.Spec {
		return event.Spec{Subject: "x", Kind: event.KindTaskReceived, Actor: "kernel"}
	}

	j := open()
	if _, err := j.Append(spec()); err != nil { // seq 0, committed
		t.Fatalf("append 1: %v", err)
	}

	// Force the next fsync to fail.
	orig := fsync
	fsync = func(*os.File) error { return errors.New("simulated fsync EIO") }
	if _, err := j.Append(spec()); err == nil {
		fsync = orig
		t.Fatal("expected the fsync failure to surface as an append error")
	}
	fsync = orig

	// A subsequent append (fsync healthy again) must succeed without colliding —
	// it reuses the seq the failed append did NOT commit (seqs are 0-indexed, so
	// this is seq 1).
	if _, err := j.Append(spec()); err != nil { // seq 1
		t.Fatalf("append after recovered fsync: %v", err)
	}
	j.Close()

	// Reopen: a leftover duplicate-seq line would trip ErrChainBreak here.
	j2, err := Open(dir, Options{})
	if err != nil {
		t.Fatalf("reopen wedged by an un-truncated failed-fsync line: %v", err)
	}
	defer j2.Close()
	if seq, _ := j2.Head(); seq != 1 {
		t.Errorf("head seq = %d, want 1 (two committed events at seq 0 and 1; the failed append was truncated, not duplicated)", seq)
	}
}

// TestRotate_FsyncsParentDir pins that creating a new segment via rotation fsyncs
// the parent directory, so the new segment's directory entry (and its
// durable-before-publish records) survives power loss, not just the file content.
func TestRotate_FsyncsParentDir(t *testing.T) {
	calls := 0
	orig := syncDir
	syncDir = func(string) error { calls++; return nil }
	defer func() { syncDir = orig }()

	// Small segments so each append rotates.
	j := newTestJournal(t, 256)
	calls = 0 // ignore the dir-sync from Open's initial segment

	for i := 0; i < 5; i++ {
		if _, err := j.Append(event.Spec{Subject: "x", Kind: event.KindTaskReceived, Actor: "k"}); err != nil {
			t.Fatalf("append %d: %v", i, err)
		}
	}
	if calls == 0 {
		t.Error("rotation did not fsync the parent directory: a newly rotated segment can be lost on power loss")
	}
}

func TestTail_ReturnsLastNInOrderAcrossSegments(t *testing.T) {
	// Tiny segment threshold so the events spread across many segments — Tail
	// must stitch the newest segments back together in seq order.
	j := newTestJournal(t, 200)
	const total = 50
	for i := 0; i < total; i++ {
		if _, err := j.Append(event.Spec{
			Subject: fmt.Sprintf("ev.%d", i), Kind: event.KindTaskReceived, Actor: "kernel",
		}); err != nil {
			t.Fatalf("Append %d: %v", i, err)
		}
	}
	// Confirm rotation actually happened (otherwise the test proves nothing).
	if segs, _ := listSegments(j.dir); len(segs) < 3 {
		t.Fatalf("expected multiple segments, got %d", len(segs))
	}

	got, err := j.Tail(5)
	if err != nil {
		t.Fatalf("Tail: %v", err)
	}
	if len(got) != 5 {
		t.Fatalf("Tail(5) returned %d events, want 5", len(got))
	}
	// Last 5 are seqs 45..49, in order.
	for i, e := range got {
		wantSeq := int64(total - 5 + i)
		if e.Seq != wantSeq {
			t.Errorf("Tail[%d].Seq = %d, want %d (must be seq-ordered)", i, e.Seq, wantSeq)
		}
	}
}

// TestReaders_TolerateTornFinalLine — a partial, unterminated final line (an
// in-flight append observed by a concurrent reader, or a crash mid-write) must NOT
// make Range/Tail fail; every committed line ends in '\n', so the torn tail is
// discarded (C2 fix).
func TestReaders_TolerateTornFinalLine(t *testing.T) {
	j := newTestJournal(t, 0)
	for i := 0; i < 3; i++ {
		if _, err := j.Append(event.Spec{Subject: "x", Kind: event.KindTaskReceived, Actor: "k"}); err != nil {
			t.Fatalf("Append: %v", err)
		}
	}
	// Append a truncated JSON line (no trailing newline) directly to the segment,
	// as a concurrent in-flight Append would momentarily leave visible.
	segs, _ := listSegments(j.dir)
	f, err := os.OpenFile(segs[len(segs)-1].path, os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		t.Fatalf("open segment: %v", err)
	}
	_, _ = f.WriteString(`{"seq":99,"partial":`)
	f.Close()

	var n int
	if err := j.Range(func(*event.Event) error { n++; return nil }); err != nil {
		t.Fatalf("Range errored on a torn final line (should tolerate): %v", err)
	}
	if n != 3 {
		t.Errorf("Range saw %d events, want 3 (the torn line must be discarded)", n)
	}
	tail, err := j.Tail(10)
	if err != nil {
		t.Fatalf("Tail errored on a torn final line: %v", err)
	}
	if len(tail) != 3 {
		t.Errorf("Tail returned %d, want 3", len(tail))
	}
}

func TestReaders_HandleLargeJournalLines(t *testing.T) {
	dir := t.TempDir()
	open := func() *Journal {
		j, err := Open(dir, Options{
			SegmentBytes: 8 << 20,
			Now:          func() time.Time { return time.UnixMilli(1_700_000_000_000) },
			IDGen:        sequentialIDs(),
		})
		if err != nil {
			t.Fatalf("Open: %v", err)
		}
		return j
	}

	j := open()
	large := strings.Repeat("x", 2<<20)
	if _, err := j.Append(event.Spec{
		Subject: "large",
		Kind:    event.KindTaskCompleted,
		Actor:   "kernel",
		Payload: map[string]string{"blob": large},
	}); err != nil {
		t.Fatalf("Append large event: %v", err)
	}
	j.Close()

	reopened := open()
	defer reopened.Close()
	if err := reopened.Verify(); err != nil {
		t.Fatalf("Verify large event: %v", err)
	}
	var got int
	if err := reopened.Range(func(*event.Event) error { got++; return nil }); err != nil {
		t.Fatalf("Range large event: %v", err)
	}
	if got != 1 {
		t.Fatalf("Range saw %d event(s), want 1", got)
	}
	tail, err := reopened.Tail(1)
	if err != nil {
		t.Fatalf("Tail large event: %v", err)
	}
	if len(tail) != 1 || string(tail[0].Payload) == "" {
		t.Fatalf("Tail returned malformed large event: len=%d", len(tail))
	}
}

// TestOpen_RecoversPastTornFinalLine — recovery must boot cleanly past a torn
// final line (a crash mid-write), discarding it rather than refusing to start.
func TestOpen_RecoversPastTornFinalLine(t *testing.T) {
	dir := t.TempDir()
	j, err := Open(dir, Options{Now: func() time.Time { return time.UnixMilli(1_700_000_000_000) }, IDGen: sequentialIDs()})
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	for i := 0; i < 3; i++ {
		if _, err := j.Append(event.Spec{Subject: "x", Kind: event.KindTaskReceived, Actor: "k"}); err != nil {
			t.Fatalf("Append: %v", err)
		}
	}
	j.Close()

	segs, _ := listSegments(dir)
	f, _ := os.OpenFile(segs[len(segs)-1].path, os.O_WRONLY|os.O_APPEND, 0o644)
	_, _ = f.WriteString(`{"seq":99,"partial":`)
	f.Close()

	j2, err := Open(dir, Options{})
	if err != nil {
		t.Fatalf("recovery failed on a torn final line (should tolerate): %v", err)
	}
	t.Cleanup(func() { j2.Close() })
	if seq, _ := j2.Head(); seq != 2 {
		t.Errorf("recovered head seq = %d, want 2 (3 committed events, torn line ignored)", seq)
	}
}

// TestAppendAfterTornLine_StaysReadable: after a crash leaves a torn (newline-less)
// fragment at the segment tail, the FIRST append on reopen must not glue a new
// record onto the fragment — the journal must stay fully readable and chain-
// verifiable (M417). Before the fix, Open used the raw file size as the append
// offset and O_APPEND wrote after the fragment, producing an undecodable line that
// wedged Range/Verify/Open permanently.
func TestAppendAfterTornLine_StaysReadable(t *testing.T) {
	dir := t.TempDir()
	open := func() *Journal {
		j, err := Open(dir, Options{Now: func() time.Time { return time.UnixMilli(1_700_000_000_000) }, IDGen: sequentialIDs()})
		if err != nil {
			t.Fatalf("Open: %v", err)
		}
		return j
	}
	j := open()
	for i := 0; i < 2; i++ {
		if _, err := j.Append(event.Spec{Subject: "x", Kind: event.KindTaskReceived, Actor: "k"}); err != nil {
			t.Fatalf("Append: %v", err)
		}
	}
	j.Close()

	// Simulate a crash mid-write: a newline-less fragment at the segment tail.
	segs, _ := listSegments(dir)
	f, _ := os.OpenFile(segs[len(segs)-1].path, os.O_WRONLY|os.O_APPEND, 0o644)
	_, _ = f.WriteString(`{"seq":99,"partial":`)
	f.Close()

	// Reopen and append a real event over the torn tail.
	j2 := open()
	if _, err := j2.Append(event.Spec{Subject: "y", Kind: event.KindTaskCompleted, Actor: "k"}); err != nil {
		t.Fatalf("append after torn tail: %v", err)
	}
	j2.Close()

	// The journal must now be fully readable and chain-verifiable: 3 committed
	// events, the torn fragment gone — not a wedged, undecodable segment.
	j3 := open()
	defer j3.Close()
	if err := j3.Verify(); err != nil {
		t.Fatalf("Verify after append-over-torn-tail: %v", err)
	}
	n := 0
	if err := j3.Range(func(*event.Event) error { n++; return nil }); err != nil {
		t.Fatalf("Range after append-over-torn-tail: %v", err)
	}
	if n != 3 {
		t.Errorf("event count = %d, want 3 (2 committed + 1 appended; torn fragment dropped)", n)
	}
	if seq, _ := j3.Head(); seq != 2 {
		t.Errorf("head seq = %d, want 2", seq)
	}
}

// TestRotate_FailureDoesNotWedge — when rotation can't open the next segment, the
// (already-durable) append must still succeed and the journal stay usable, rather
// than stranding a closed handle and wedging all further appends (H2 fix).
func TestRotate_FailureDoesNotWedge(t *testing.T) {
	j := newTestJournal(t, 200) // tiny segments → rotation attempts
	// Pre-create the next segment path so rotate()'s O_EXCL open fails every time.
	if err := os.WriteFile(j.segmentPath(2), []byte("not a journal line"), 0o644); err != nil {
		t.Fatalf("pre-create blocker: %v", err)
	}
	for i := 0; i < 20; i++ {
		if _, err := j.Append(event.Spec{Subject: fmt.Sprintf("ev%d", i), Kind: event.KindTaskReceived, Actor: "k"}); err != nil {
			t.Fatalf("Append %d failed — a rotation-open failure must not fail a committed append: %v", i, err)
		}
	}
	if seq, _ := j.Head(); seq != 19 {
		t.Errorf("head seq = %d, want 19 (all appends committed despite rotation failure)", seq)
	}
	var n int
	if err := j.Range(func(*event.Event) error { n++; return nil }); err != nil {
		t.Fatalf("Range: %v", err)
	}
	if n != 20 {
		t.Errorf("Range saw %d events, want 20", n)
	}
}

func TestTail_EdgeCases(t *testing.T) {
	j := newTestJournal(t, 0)
	// Empty journal.
	if got, err := j.Tail(10); err != nil || len(got) != 0 {
		t.Fatalf("Tail on empty = (%v, %v), want ([], nil)", got, err)
	}
	for i := 0; i < 3; i++ {
		if _, err := j.Append(event.Spec{Subject: "x", Kind: event.KindTaskReceived, Actor: "kernel"}); err != nil {
			t.Fatalf("Append: %v", err)
		}
	}
	// n <= 0 → nil.
	if got, _ := j.Tail(0); got != nil {
		t.Errorf("Tail(0) = %v, want nil", got)
	}
	// n larger than total → all, in order.
	got, _ := j.Tail(100)
	if len(got) != 3 || got[0].Seq != 0 || got[2].Seq != 2 {
		t.Errorf("Tail(100) = %d events (seqs %v), want all 3 in order", len(got), seqsOf(got))
	}
}

func seqsOf(evs []*event.Event) []int64 {
	out := make([]int64, len(evs))
	for i, e := range evs {
		out[i] = e.Seq
	}
	return out
}

func TestAppend_ChainsAndPersists(t *testing.T) {
	j := newTestJournal(t, 0)

	a, err := j.Append(event.Spec{Subject: "task.x", Kind: event.KindTaskReceived, Actor: "kernel"})
	if err != nil {
		t.Fatalf("Append a: %v", err)
	}
	b, err := j.Append(event.Spec{Subject: "task.x", Kind: event.KindTaskCompleted, Actor: "kernel"})
	if err != nil {
		t.Fatalf("Append b: %v", err)
	}
	if a.Seq != 0 || b.Seq != 1 {
		t.Errorf("seq drift: a=%d b=%d", a.Seq, b.Seq)
	}
	if a.PrevHash != event.GenesisHash {
		t.Errorf("first event prev_hash %s, want genesis", a.PrevHash)
	}
	if b.PrevHash != a.Hash {
		t.Errorf("chain broken: b.prev=%s a.hash=%s", b.PrevHash, a.Hash)
	}
	seq, head := j.Head()
	if seq != 1 || head != b.Hash {
		t.Errorf("Head() = (%d,%s), want (1,%s)", seq, head, b.Hash)
	}
}

func TestVerify_ClearChain(t *testing.T) {
	j := newTestJournal(t, 0)
	for i := range 10 {
		_, err := j.Append(event.Spec{
			Subject: fmt.Sprintf("task.%d", i),
			Kind:    event.KindTaskReceived,
			Actor:   "kernel",
			Payload: map[string]int{"i": i},
		})
		if err != nil {
			t.Fatalf("append %d: %v", i, err)
		}
	}
	if err := j.Verify(); err != nil {
		t.Errorf("Verify clean chain: %v", err)
	}
}

// TestOpen_QuarantinesTamperedSuffix: a record in the middle of the chain that
// no longer verifies used to abort Open — and daemon boot. Owner decision 5.6:
// the tamper is still DETECTED, but Open quarantines everything from the bad
// record on (bytes kept, never deleted), resumes from the last verified event,
// and records the gap as the first event of the resumed chain.
func TestOpen_QuarantinesTamperedSuffix(t *testing.T) {
	j := newTestJournal(t, 0)
	for range 3 {
		if _, err := j.Append(event.Spec{Subject: "x", Kind: event.KindHalt, Actor: "kernel"}); err != nil {
			t.Fatal(err)
		}
	}
	if err := j.Close(); err != nil {
		t.Fatal(err)
	}

	// Tamper with the MIDDLE event (seq 1).
	path := filepath.Join(j.dir, fmt.Sprintf("%0*d%s", segmentDigits, 1, segmentExt))
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	lines := strings.SplitAfter(string(data), "\n")
	tamperedLine := strings.Replace(lines[1], `"actor":"kernel"`, `"actor":"attacker"`, 1)
	if tamperedLine == lines[1] {
		t.Fatal("test setup failure: no actor field to tamper")
	}
	lines[1] = tamperedLine
	if err := os.WriteFile(path, []byte(strings.Join(lines, "")), 0o600); err != nil {
		t.Fatal(err)
	}

	reopened, err := Open(j.dir, Options{})
	if err != nil {
		t.Fatalf("Open must quarantine and continue, got %v", err)
	}
	defer reopened.Close()
	rec := reopened.Recovery()
	if rec == nil || rec.BreakSeq != 1 || !strings.Contains(rec.Reason, ErrChainBreak.Error()) {
		t.Fatalf("Recovery = %+v, want break at seq 1 naming the chain break", rec)
	}
	if len(rec.Quarantined) != 1 {
		t.Fatalf("quarantined = %v, want the tail of segment 1", rec.Quarantined)
	}
	q, err := os.ReadFile(filepath.Join(j.dir, rec.Quarantined[0]))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(q), `"actor":"attacker"`) || rec.Bytes != int64(len(q)) {
		t.Fatalf("quarantine file lost the evidence or miscounted it (%d bytes vs %d)", rec.Bytes, len(q))
	}

	// The live chain: seq 0 (verified) then the recovery record at seq 1.
	var kinds []event.Kind
	if err := reopened.Range(func(e *event.Event) error { kinds = append(kinds, e.Kind); return nil }); err != nil {
		t.Fatal(err)
	}
	if len(kinds) != 2 || kinds[0] != event.KindHalt || kinds[1] != event.KindJournalRecovered {
		t.Fatalf("live chain kinds = %v, want [halt journal.recovered]", kinds)
	}
	if err := reopened.Verify(); err != nil {
		t.Fatalf("resumed chain does not verify: %v", err)
	}
}

// TestOpen_QuarantinesLaterSegmentsAndReopensClean: a break in an early
// segment moves every later segment aside too, and the next Open is clean.
func TestOpen_QuarantinesLaterSegmentsAndReopensClean(t *testing.T) {
	j := newTestJournal(t, 300) // tiny segments: several rotations
	for range 12 {
		if _, err := j.Append(event.Spec{Subject: "x", Kind: event.KindHalt, Actor: "kernel"}); err != nil {
			t.Fatal(err)
		}
	}
	if err := j.Close(); err != nil {
		t.Fatal(err)
	}
	segs, err := listSegments(j.dir)
	if err != nil || len(segs) < 3 {
		t.Fatalf("setup: want >=3 segments, got %d (%v)", len(segs), err)
	}
	// Garbage instead of a record at the start of segment 2.
	data, _ := os.ReadFile(segs[1].path)
	if err := os.WriteFile(segs[1].path, append([]byte("{not json}\n"), data...), 0o600); err != nil {
		t.Fatal(err)
	}

	reopened, err := Open(j.dir, Options{SegmentBytes: 300})
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	rec := reopened.Recovery()
	if rec == nil || len(rec.Quarantined) != len(segs)-1 {
		t.Fatalf("Recovery = %+v, want segment 2's content and every later segment quarantined (%d files)", rec, len(segs)-1)
	}
	for _, name := range rec.Quarantined {
		if !strings.Contains(name, QuarantineMarker) {
			t.Fatalf("quarantine name %q lacks the marker", name)
		}
	}
	if _, err := reopened.Append(event.Spec{Subject: "x", Kind: event.KindHalt, Actor: "kernel"}); err != nil {
		t.Fatal(err)
	}
	if err := reopened.Close(); err != nil {
		t.Fatal(err)
	}

	again, err := Open(j.dir, Options{SegmentBytes: 300})
	if err != nil {
		t.Fatalf("reopen after recovery: %v", err)
	}
	defer again.Close()
	if again.Recovery() != nil {
		t.Fatalf("a recovered journal must reopen clean, got %+v", again.Recovery())
	}
	if err := again.Verify(); err != nil {
		t.Fatalf("Verify after recovery: %v", err)
	}
}

func TestRotation(t *testing.T) {
	// Tiny segments force rotation every few events.
	j := newTestJournal(t, 200)
	for i := range 20 {
		_, err := j.Append(event.Spec{
			Subject: "x",
			Kind:    event.KindHalt,
			Actor:   "kernel",
			Payload: map[string]int{"i": i},
		})
		if err != nil {
			t.Fatalf("append %d: %v", i, err)
		}
	}
	entries, err := os.ReadDir(j.dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) < 2 {
		t.Errorf("expected rotation, got %d segment(s)", len(entries))
	}
	if err := j.Verify(); err != nil {
		t.Errorf("Verify across rotation: %v", err)
	}
}

func TestRecovery_FromExistingSegments(t *testing.T) {
	dir := t.TempDir()

	// Phase 1: write 5 events, close.
	j1, err := Open(dir, Options{IDGen: sequentialIDs(), Now: func() time.Time { return time.UnixMilli(1_700_000_000_000) }})
	if err != nil {
		t.Fatalf("Open phase1: %v", err)
	}
	var lastHash string
	for i := range 5 {
		ev, err := j1.Append(event.Spec{
			Subject: fmt.Sprintf("e.%d", i),
			Kind:    event.KindTaskReceived,
			Actor:   "kernel",
		})
		if err != nil {
			t.Fatalf("append phase1 %d: %v", i, err)
		}
		lastHash = ev.Hash
	}
	if err := j1.Close(); err != nil {
		t.Fatal(err)
	}

	// Phase 2: reopen, head must match.
	j2, err := Open(dir, Options{})
	if err != nil {
		t.Fatalf("Open phase2: %v", err)
	}
	defer j2.Close()
	seq, head := j2.Head()
	if seq != 4 {
		t.Errorf("recovered seq=%d, want 4", seq)
	}
	if head != lastHash {
		t.Errorf("recovered head=%s, want %s", head, lastHash)
	}

	// Append one more, ensure it chains from the recovered head.
	ev, err := j2.Append(event.Spec{Subject: "after", Kind: event.KindHalt, Actor: "kernel"})
	if err != nil {
		t.Fatalf("append phase2: %v", err)
	}
	if ev.PrevHash != lastHash {
		t.Errorf("post-recovery prev_hash=%s, want %s", ev.PrevHash, lastHash)
	}
	if ev.Seq != 5 {
		t.Errorf("post-recovery seq=%d, want 5", ev.Seq)
	}
}

func TestRange_IteratesInOrder(t *testing.T) {
	j := newTestJournal(t, 0)
	for i := range 6 {
		_, err := j.Append(event.Spec{Subject: "x", Kind: event.KindHalt, Actor: "kernel", Payload: map[string]int{"i": i}})
		if err != nil {
			t.Fatal(err)
		}
	}
	var got []int64
	err := j.Range(func(e *event.Event) error {
		got = append(got, e.Seq)
		return nil
	})
	if err != nil {
		t.Fatalf("Range: %v", err)
	}
	want := []int64{0, 1, 2, 3, 4, 5}
	if len(got) != len(want) {
		t.Fatalf("got %d events, want %d", len(got), len(want))
	}
	for i, s := range want {
		if got[i] != s {
			t.Errorf("seq[%d] = %d, want %d", i, got[i], s)
		}
	}
}

func TestRange_StopsOnError(t *testing.T) {
	j := newTestJournal(t, 0)
	for range 4 {
		_, _ = j.Append(event.Spec{Subject: "x", Kind: event.KindHalt, Actor: "kernel"})
	}
	stop := errors.New("stop")
	count := 0
	err := j.Range(func(e *event.Event) error {
		count++
		if count == 2 {
			return stop
		}
		return nil
	})
	if !errors.Is(err, stop) {
		t.Errorf("got err=%v, want stop", err)
	}
	if count != 2 {
		t.Errorf("count=%d, want 2", count)
	}
}

func TestRequiredFields_PropagateError(t *testing.T) {
	j := newTestJournal(t, 0)
	_, err := j.Append(event.Spec{Subject: "", Kind: event.KindHalt, Actor: "kernel"})
	if err == nil {
		t.Fatal("expected error for empty subject")
	}
	// Failed append must NOT advance seq or head.
	seq, head := j.Head()
	if seq != -1 || head != event.GenesisHash {
		t.Errorf("seq/head moved after failed append: seq=%d head=%s", seq, head)
	}
}

// collectEvents reads every event from a journal in seq order.
func collectEvents(t *testing.T, j *Journal) []*event.Event {
	t.Helper()
	var out []*event.Event
	if err := j.Range(func(e *event.Event) error {
		clone := *e
		out = append(out, &clone)
		return nil
	}); err != nil {
		t.Fatalf("Range: %v", err)
	}
	return out
}

func TestRestore_RoundTripBootsCleanly(t *testing.T) {
	src := newTestJournal(t, 0)
	for i := range 4 {
		if _, err := src.Append(event.Spec{
			Subject: fmt.Sprintf("task.%d", i), Kind: event.KindTaskReceived, Actor: "kernel",
		}); err != nil {
			t.Fatalf("append %d: %v", i, err)
		}
	}
	events := collectEvents(t, src)
	wantSeq, wantHash := src.Head()

	dst := t.TempDir()
	gotSeq, gotHash, err := Restore(filepath.Join(dst, "journal"), events)
	if err != nil {
		t.Fatalf("Restore: %v", err)
	}
	if gotSeq != wantSeq || gotHash != wantHash {
		t.Fatalf("restored head (%d,%s) != source (%d,%s)", gotSeq, gotHash, wantSeq, wantHash)
	}

	// Re-open the restored journal: it must boot, verify, and report the head.
	j, err := Open(filepath.Join(dst, "journal"), Options{})
	if err != nil {
		t.Fatalf("Open restored: %v", err)
	}
	defer j.Close()
	if err := j.Verify(); err != nil {
		t.Fatalf("restored journal fails Verify: %v", err)
	}
	if s, h := j.Head(); s != wantSeq || h != wantHash {
		t.Errorf("restored head (%d,%s) != source (%d,%s)", s, h, wantSeq, wantHash)
	}
	if got := collectEvents(t, j); len(got) != len(events) {
		t.Errorf("restored %d events, want %d", len(got), len(events))
	}
}

func TestRestore_RefusesNonEmpty(t *testing.T) {
	src := newTestJournal(t, 0)
	_, _ = src.Append(event.Spec{Subject: "x", Kind: event.KindTaskReceived, Actor: "kernel"})
	events := collectEvents(t, src)

	// Restore into an already-populated dir (the source's own dir).
	if _, _, err := Restore(src.dir, events); !errors.Is(err, ErrNotEmpty) {
		t.Fatalf("Restore into non-empty: err=%v, want ErrNotEmpty", err)
	}
}

func TestRestore_RefusesWindowedExport(t *testing.T) {
	src := newTestJournal(t, 0)
	for i := range 3 {
		_, _ = src.Append(event.Spec{Subject: fmt.Sprintf("t%d", i), Kind: event.KindTaskReceived, Actor: "kernel"})
	}
	events := collectEvents(t, src)

	// Drop the genesis event → slice starts at seq 1.
	if _, _, err := Restore(t.TempDir(), events[1:]); !errors.Is(err, ErrNotFullExport) {
		t.Fatalf("Restore windowed: err=%v, want ErrNotFullExport", err)
	}
	// Empty slice → also not a full export.
	if _, _, err := Restore(t.TempDir(), nil); !errors.Is(err, ErrNotFullExport) {
		t.Fatalf("Restore empty: err=%v, want ErrNotFullExport", err)
	}
}

func TestRestore_RefusesTamperedChain(t *testing.T) {
	src := newTestJournal(t, 0)
	for i := range 3 {
		_, _ = src.Append(event.Spec{Subject: fmt.Sprintf("t%d", i), Kind: event.KindTaskReceived, Actor: "kernel"})
	}
	events := collectEvents(t, src)
	events[1].Payload = []byte(`{"tampered":true}`) // break event 1's hash

	dst := filepath.Join(t.TempDir(), "journal")
	if _, _, err := Restore(dst, events); !errors.Is(err, ErrChainBreak) {
		t.Fatalf("Restore tampered: err=%v, want ErrChainBreak", err)
	}
	// Nothing should have been written (validation precedes any disk write).
	if entries, _ := os.ReadDir(dst); len(entries) != 0 {
		t.Errorf("tampered restore wrote %d file(s), want 0", len(entries))
	}
}

// TestOpen_TightensPermissions is the EXPOSE-001 regression test.
//
// The journal holds full prompts, raw tool arguments, tool outputs and captured
// HTTP Authorization / Set-Cookie headers — the most sensitive at-rest data the
// daemon owns — and it shipped 0644 segments in a 0755 directory while the
// vault, artifacts, auth tokens and datalake all used 0600/0700.
//
// The migration half matters as much as the constants: the journal is
// append-only with no purge path, so an install created before the fix would
// otherwise keep world-readable history forever. MkdirAll is a no-op on an
// existing directory, which is exactly how that would have happened.
func TestOpen_TightensPermissions(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Go's permission bits are largely ignored by Windows ACLs")
	}
	dir := filepath.Join(t.TempDir(), "j")

	// Simulate a pre-fix install: loose directory with a loose segment.
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("setup dir: %v", err)
	}
	j, err := Open(dir, Options{})
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	if _, err := j.Append(event.Spec{Subject: "t", Kind: "info", Actor: "test"}); err != nil {
		t.Fatalf("Append: %v", err)
	}
	if err := j.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}
	// Loosen both, as a pre-fix daemon would have left them.
	if err := os.Chmod(dir, 0o755); err != nil {
		t.Fatalf("loosen dir: %v", err)
	}
	segs, err := listSegments(dir)
	if err != nil || len(segs) == 0 {
		t.Fatalf("listSegments: %v (%d segments)", err, len(segs))
	}
	for _, s := range segs {
		if err := os.Chmod(s.path, 0o644); err != nil {
			t.Fatalf("loosen segment: %v", err)
		}
	}

	// Re-opening must tighten both in place.
	j2, err := Open(dir, Options{})
	if err != nil {
		t.Fatalf("reopen: %v", err)
	}
	defer j2.Close()

	di, err := os.Stat(dir)
	if err != nil {
		t.Fatalf("stat dir: %v", err)
	}
	if got := di.Mode().Perm(); got != journalDirPerm {
		t.Errorf("directory mode = %#o, want %#o (an existing install stayed world-readable)", got, journalDirPerm)
	}
	for _, s := range segs {
		fi, err := os.Stat(s.path)
		if err != nil {
			t.Fatalf("stat segment: %v", err)
		}
		if got := fi.Mode().Perm(); got != journalSegmentPerm {
			t.Errorf("segment %s mode = %#o, want %#o", s.path, got, journalSegmentPerm)
		}
	}

	// And a NEW segment written after the migration is created tight, not
	// merely chmod-ed on the next open.
	if _, err := j2.Append(event.Spec{Subject: "t2", Kind: "info", Actor: "test"}); err != nil {
		t.Fatalf("append after reopen: %v", err)
	}
	after, _ := listSegments(dir)
	for _, s := range after {
		fi, err := os.Stat(s.path)
		if err != nil {
			t.Fatalf("stat: %v", err)
		}
		if got := fi.Mode().Perm(); got != journalSegmentPerm {
			t.Errorf("segment %s created with mode %#o, want %#o", s.path, got, journalSegmentPerm)
		}
	}
}

// TestOpen_FailOnCorruptionLeavesTheJournalAlone: offline tools (agt backup,
// import, restore) must not move a journal's bytes aside — they still get the
// error, and nothing on disk changes.
func TestOpen_FailOnCorruptionLeavesTheJournalAlone(t *testing.T) {
	j := newTestJournal(t, 0)
	for range 2 {
		if _, err := j.Append(event.Spec{Subject: "x", Kind: event.KindHalt, Actor: "kernel"}); err != nil {
			t.Fatal(err)
		}
	}
	if err := j.Close(); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(j.dir, fmt.Sprintf("%0*d%s", segmentDigits, 1, segmentExt))
	data, _ := os.ReadFile(path)
	bad := strings.Replace(string(data), `"actor":"kernel"`, `"actor":"x"`, 1)
	if err := os.WriteFile(path, []byte(bad), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := Open(j.dir, Options{FailOnCorruption: true}); !errors.Is(err, ErrChainBreak) {
		t.Fatalf("err = %v, want ErrChainBreak", err)
	}
	after, _ := os.ReadFile(path)
	entries, _ := os.ReadDir(j.dir)
	if string(after) != bad || len(entries) != 1 {
		t.Fatalf("FailOnCorruption still modified the journal (%d entries)", len(entries))
	}
}

func TestTailIndexedAcrossSegmentsAndReopen(t *testing.T) {
	j := newTestJournal(t, 2_000)
	dir := j.dir
	payload := map[string]any{"text": strings.Repeat("x", 100)}
	for i := 0; i < 30; i++ {
		if _, err := j.Append(event.Spec{
			Subject: "test.tail", Kind: event.KindLLMToken, Actor: "test",
			CorrelationID: "tail-1", Payload: payload,
		}); err != nil {
			t.Fatal(err)
		}
	}
	check := func(j *Journal) {
		t.Helper()
		got, err := j.Tail(5)
		if err != nil || len(got) != 5 {
			t.Fatalf("Tail(5) = %d events, err=%v", len(got), err)
		}
		for i, e := range got {
			if e.Seq != int64(25+i) {
				t.Fatalf("Tail(5)[%d].Seq = %d, want %d", i, e.Seq, 25+i)
			}
		}
		all, err := j.Tail(1000)
		if err != nil || len(all) != 30 {
			t.Fatalf("Tail(1000) = %d events, err=%v", len(all), err)
		}
	}
	check(j)
	if err := j.Close(); err != nil {
		t.Fatal(err)
	}
	j = reopenIdxJournal(t, dir)
	check(j)
}

func TestTailIndexedAfterTornTailTruncation(t *testing.T) {
	j := newTestJournal(t, 0)
	dir := j.dir
	for i := 0; i < 3; i++ {
		if _, err := j.Append(event.Spec{
			Subject: "test.torn", Kind: event.KindLLMToken, Actor: "test",
			CorrelationID: "torn-1", Payload: map[string]any{"text": "x"},
		}); err != nil {
			t.Fatal(err)
		}
	}
	if err := j.Close(); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, fmt.Sprintf("%0*d%s", segmentDigits, 1, segmentExt))
	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.WriteString(`{"id":"torn-fragment-without-newline`); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
	j = reopenIdxJournal(t, dir)
	got, err := j.Tail(2)
	if err != nil || len(got) != 2 || got[0].Seq != 1 || got[1].Seq != 2 {
		t.Fatalf("Tail(2) after torn truncation = %v, err=%v", got, err)
	}
	if _, err := j.Append(event.Spec{
		Subject: "test.torn", Kind: event.KindLLMToken, Actor: "test",
		CorrelationID: "torn-1", Payload: map[string]any{"text": "y"},
	}); err != nil {
		t.Fatal(err)
	}
	if err := j.Verify(); err != nil {
		t.Fatalf("Verify after torn-tail append: %v", err)
	}
}
