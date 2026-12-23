// SPDX-License-Identifier: MIT

package retry

import (
	"context"
	"fmt"
	"io"
	"sync/atomic"
	"time"

	"github.com/agezt/agezt/kernel/contract/llm"
)

// maxStreamTimeouts caps one stream at this many silence limits, so a provider
// that sends keep-alives and nothing else still ends.
const maxStreamTimeouts = 6

// silence cancels a request once nothing has arrived for limit. A zero limit
// watches nothing.
type silence struct {
	ctx    context.Context
	cancel context.CancelFunc
	limit  time.Duration
	idle   *time.Timer
	total  *time.Timer
	fired  atomic.Bool
}

func watchSilence(parent context.Context, limit time.Duration) *silence {
	ctx, cancel := context.WithCancel(parent)
	w := &silence{ctx: ctx, cancel: cancel, limit: limit}
	if limit > 0 {
		giveUp := func() {
			w.fired.Store(true)
			cancel()
		}
		w.idle = time.AfterFunc(limit, giveUp)
		w.total = time.AfterFunc(maxStreamTimeouts*limit, giveUp)
	}
	return w
}

// alive starts the wait over: something arrived.
func (w *silence) alive() {
	if w.idle != nil && !w.fired.Load() {
		w.idle.Reset(w.limit)
	}
}

func (w *silence) stop() {
	if w.idle != nil {
		w.idle.Stop()
		w.total.Stop()
	}
	w.cancel()
}

// explain names the real cause of an error this watch provoked: the request
// was cancelled by the watch, not by the user.
func (w *silence) explain(err error) error {
	if err == nil || !w.fired.Load() {
		return err
	}
	return fmt.Errorf("%w: nothing received for %s", llm.ErrNoAnswer, w.limit)
}

type watchedBody struct {
	io.ReadCloser
	w *silence
}

func (b *watchedBody) Read(p []byte) (int, error) {
	n, err := b.ReadCloser.Read(p)
	if n > 0 {
		b.w.alive()
	}
	if err != nil && err != io.EOF {
		err = b.w.explain(err)
	}
	return n, err
}

func (b *watchedBody) Close() error {
	b.w.stop()
	return b.ReadCloser.Close()
}
