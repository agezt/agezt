// SPDX-License-Identifier: MIT

package journal

import (
	"errors"
	"os"
	"testing"

	"github.com/agezt/agezt/kernel/event"
)

// A full disk takes the first part of a record. Left there, it swallowed the next record once
// there was room again, and the next start quarantined everything from that point on.
func TestARecordCutOffByAFullDiskDoesNotBreakTheChain(t *testing.T) {
	for name, reopen := range map[string]bool{"new journal": false, "after a restart": true} {
		t.Run(name, func(t *testing.T) { cutOffByAFullDisk(t, reopen) })
	}
}

func cutOffByAFullDisk(t *testing.T, reopen bool) {
	j := newTestJournal(t, 0)
	spec := event.Spec{Subject: "x", Kind: event.KindHalt, Actor: "kernel"}
	add := func() {
		t.Helper()
		if _, err := j.Append(spec); err != nil {
			t.Fatal(err)
		}
	}
	add()
	if reopen { // the handle may only append then, and Windows does not let it shorten the file
		if err := j.Close(); err != nil {
			t.Fatal(err)
		}
		var err error
		if j, err = Open(j.dir, Options{}); err != nil {
			t.Fatal(err)
		}
	}
	orig := writeLine
	defer func() { writeLine = orig }()
	full := errors.New("no space left on device")
	writeLine = func(f *os.File, line []byte) (int, error) {
		n, err := f.Write(line[:len(line)/2])
		return n, errors.Join(full, err)
	}
	for range 3 {
		if _, err := j.Append(spec); !errors.Is(err, full) {
			t.Fatalf("Append on a full disk = %v", err)
		}
	}
	writeLine = orig
	add()
	add()
	if err := j.Close(); err != nil {
		t.Fatal(err)
	}
	again, err := Open(j.dir, Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer again.Close()
	if rec := again.Recovery(); rec != nil {
		t.Fatalf("history was quarantined: %+v", rec)
	}
	if seq, _ := again.Head(); seq != 2 {
		t.Fatalf("last record = %d, want 2", seq)
	}
}
