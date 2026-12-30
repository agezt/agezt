// SPDX-License-Identifier: MIT

package journal

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"

	"github.com/agezt/agezt/kernel/event"
)

// A disk that lost what was written leaves zeros. They were cut off like a torn record, so a
// whole history could go without a word.
func TestOpenKeepsAndTellsWhatWasOverwrittenWithZeros(t *testing.T) {
	for name, keep := range map[string]int{"everything": 0, "the end": 2} {
		t.Run(name, func(t *testing.T) {
			j := newTestJournal(t, 0)
			for range 5 {
				if _, err := j.Append(event.Spec{Subject: "x", Kind: event.KindHalt, Actor: "kernel"}); err != nil {
					t.Fatal(err)
				}
			}
			if err := j.Close(); err != nil {
				t.Fatal(err)
			}
			path := j.segmentPath(1)
			raw, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			good := len(bytes.Join(bytes.SplitAfter(raw, []byte("\n"))[:keep], nil))
			clear(raw[good:])
			if err := os.WriteFile(path, raw, 0o600); err != nil {
				t.Fatal(err)
			}

			if _, err := Open(j.dir, Options{FailOnCorruption: true}); !isCorruption(err) {
				t.Errorf("FailOnCorruption: %v", err)
			}
			again, err := Open(j.dir, Options{})
			if err != nil {
				t.Fatal(err)
			}
			defer again.Close()
			rec := again.Recovery()
			if rec == nil || len(rec.Quarantined) != 1 || rec.Bytes != int64(len(raw)-good) || rec.BreakSeq != int64(keep) {
				t.Fatalf("Recovery = %+v", rec)
			}
			if kept, err := os.ReadFile(filepath.Join(j.dir, rec.Quarantined[0])); err != nil || !bytes.Equal(kept, raw[good:]) {
				t.Errorf("kept %d bytes, %v", len(kept), err)
			}
			if err := again.Verify(); err != nil {
				t.Error(err)
			}
		})
	}
}
