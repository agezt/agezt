// SPDX-License-Identifier: MIT

package journal

import (
	"bytes"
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

// oneByOne is the check as it was before it had workers.
func oneByOne(segment []byte) (seq, good int64, err error) {
	head := event.GenesisHash
	err = rangeCompleteLines("", bytes.NewReader(segment), func(line []byte) error {
		ev, err := event.Decode(line)
		if err != nil {
			return fmt.Errorf("decode: %w", err)
		}
		if ev.Seq != seq || ev.PrevHash != head {
			return ErrChainBreak
		}
		if err := ev.VerifyHash(); err != nil {
			return fmt.Errorf("%w: %w", ErrChainBreak, err)
		}
		head = ev.Hash
		seq++
		good += int64(len(line)) + 1
		return nil
	})
	return seq, good, err
}

// Wherever the damage is, and however the lines fall into batches, the chain is cut
// at the same record and for the same reason as when it is read one by one.
func TestTheChainIsCutAtTheFirstBadRecord(t *testing.T) {
	dir := t.TempDir()
	j, err := Open(dir, Options{})
	if err != nil {
		t.Fatal(err)
	}
	for i := range 60 {
		if _, err := j.Append(event.Spec{Subject: "s", Kind: event.KindInfo, Actor: "a", Payload: map[string]any{"n": i, "text": strings.Repeat("x", i*7)}}); err != nil {
			t.Fatal(err)
		}
	}
	_ = j.Close()
	whole, err := os.ReadFile(filepath.Join(dir, "00000001.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	lines := bytes.SplitAfter(whole, []byte{'\n'})
	lines = lines[:len(lines)-1]
	defer func(n int) { checkBatch = n }(checkBatch)
	before := runtime.NumGoroutine()

	damage := map[string]func(at int) []byte{
		"none":      func(int) []byte { return whole },
		"changed":   func(at int) []byte { return edited(lines, at, `"n":`, `"n":1`) },
		"no json":   func(at int) []byte { return edited(lines, at, `{"id"`, `{id`) },
		"left out":  func(at int) []byte { return join(lines[:at], lines[at+1:]) },
		"twice":     func(at int) []byte { return join(lines[:at+1], lines[at:]) },
		"cut short": func(at int) []byte { return whole[:len(join(lines[:at]))+10] },
		"two": func(at int) []byte {
			return edited(bytes.SplitAfter(edited(lines, 58, `"n":`, `"n":1`), []byte{'\n'}), at, `{"id"`, `{id`)
		},
	}
	for name, damaged := range damage {
		for _, at := range []int{0, 1, 29, 57} {
			for _, batch := range []int{1, 900, 1 << 20} {
				checkBatch = batch
				name := fmt.Sprintf("%s at %d, batches of %d", name, at, batch)
				bad := damaged(at)
				path := filepath.Join(t.TempDir(), "00000001.jsonl")
				if err := os.WriteFile(path, bad, 0o600); err != nil {
					t.Fatal(err)
				}
				wantSeq, wantGood, want := oneByOne(bad)
				j := &Journal{head: event.GenesisHash}
				good, got := j.scanSegment(segment{path: path})
				var why *CorruptionError
				if want != nil && (!errors.As(got, &why) || errors.Is(got, ErrChainBreak) != errors.Is(want, ErrChainBreak) ||
					errors.Is(got, event.ErrHashMismatch) != errors.Is(want, event.ErrHashMismatch) || why.Seq != wantSeq) || want == nil && got != nil {
					t.Fatalf("%s: %v, want %v", name, got, want)
				}
				if good != wantGood || j.nextSeq != wantSeq {
					t.Fatalf("%s: cut at byte %d, seq %d, want %d and %d", name, good, j.nextSeq, wantGood, wantSeq)
				}
			}
		}
	}
	for i := 0; runtime.NumGoroutine() > before && i < 100; i++ {
		time.Sleep(10 * time.Millisecond)
	}
	if n := runtime.NumGoroutine(); n > before {
		t.Errorf("%d goroutines, %d before", n, before)
	}
}

func join(parts ...[][]byte) (all []byte) {
	for _, p := range parts {
		all = append(all, bytes.Join(p, nil)...)
	}
	return all
}

func edited(lines [][]byte, at int, from, to string) []byte {
	return join(lines[:at], [][]byte{bytes.Replace(lines[at], []byte(from), []byte(to), 1)}, lines[at+1:])
}
