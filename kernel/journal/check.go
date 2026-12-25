// SPDX-License-Identifier: MIT

package journal

import (
	"fmt"
	"io"
	"os"
	"runtime"
	"sync"

	"github.com/agezt/agezt/kernel/event"
)

// checkBatch is about how many bytes of lines one worker takes at a time.
var checkBatch = 256 << 10

// checkedLine is what the chain needs to know of one line. Its own hash has been
// computed; whether it continues the chain is for the caller, who gets the lines
// in order.
type checkedLine struct {
	id         string
	seq        int64
	prev, hash string
	size       int64 // with the newline
	decodeErr  error
	hashErr    error
}

func checkLine(line []byte) checkedLine {
	c := checkedLine{size: int64(len(line)) + 1}
	e, err := event.Decode(line)
	if err != nil {
		c.decodeErr = err
		return c
	}
	c.id, c.seq, c.prev, c.hash = e.ID, e.Seq, e.PrevHash, e.Hash
	c.hashErr = e.VerifyHash()
	return c
}

// follows says why a line does not come next in the chain, or nil.
func (c checkedLine) follows(seq int64, head string) error {
	switch {
	case c.decodeErr != nil:
		return fmt.Errorf("decode: %w", c.decodeErr)
	case c.seq != seq:
		return fmt.Errorf("%w: expected seq %d, got %d (id=%s)", ErrChainBreak, seq, c.seq, c.id)
	case c.prev != head:
		return fmt.Errorf("%w: seq %d prev %s != head %s", ErrChainBreak, c.seq, c.prev, head)
	case c.hashErr != nil:
		return fmt.Errorf("%w: seq %d: %w", ErrChainBreak, c.seq, c.hashErr)
	}
	return nil
}

// checkLines gives fn every complete line of a segment, checked, in the segment's
// order, until fn returns an error. The hashes, which are where the time goes and
// which do not depend on each other, are computed on several cores.
func checkLines(path string, fn func(checkedLine) error) error {
	f, err := os.Open(path)
	if err != nil {
		return fmt.Errorf("journal: open %s: %w", path, err)
	}
	defer f.Close()

	type batch struct {
		lines [][]byte
		done  chan []checkedLine
	}
	workers := min(runtime.GOMAXPROCS(0), 8)
	work, order := make(chan batch), make(chan batch, 2*workers)
	stop := make(chan struct{})
	var wg sync.WaitGroup
	defer wg.Wait() // before the file is closed
	defer close(stop)

	for range workers {
		wg.Go(func() {
			for b := range work {
				out := make([]checkedLine, len(b.lines))
				for i, line := range b.lines {
					out[i] = checkLine(line)
				}
				b.done <- out // has room
			}
		})
	}

	var readErr error // set before order is closed
	wg.Go(func() {
		defer close(order)
		defer close(work)
		var lines [][]byte
		size := 0
		flush := func() error {
			b := batch{lines, make(chan []checkedLine, 1)}
			lines, size = nil, 0
			for _, to := range []chan batch{order, work} {
				select {
				case to <- b:
				case <-stop:
					return io.ErrClosedPipe
				}
			}
			return nil
		}
		readErr = rangeCompleteLines(path, f, func(line []byte) error {
			lines = append(lines, append([]byte(nil), line...))
			if size += len(line); size < checkBatch {
				return nil
			}
			return flush()
		})
		if len(lines) > 0 && flush() != nil {
			return
		}
	})

	for b := range order {
		for _, c := range <-b.done {
			if err := fn(c); err != nil {
				return err
			}
		}
	}
	return readErr
}
