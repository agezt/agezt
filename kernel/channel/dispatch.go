// SPDX-License-Identifier: MIT

package channel

import (
	"context"
	"sync"
)

// chatQueueLen is how many messages one person may have waiting in one chat.
const chatQueueLen = 32

// maxBusyChats is how many chats one channel works for at the same time. A room
// is allowed as a whole, so many people, or one with many names, can write.
const maxBusyChats = 64

// Dispatcher runs the messages of a channel apart from whatever received them:
// a poll loop that must go on reading, or an HTTP request that must be answered
// at once. A platform waits only seconds for its webhook to answer; a run tied
// to that request was cancelled when the platform hung up, and the platform's
// second attempt was then dropped as already seen, so a slow answer never
// arrived.
//
// Messages with the same key run in order, others at the same time. The zero
// value is ready; until Start gives it a lifetime, work runs in the caller's.
type Dispatcher struct {
	mu     sync.Mutex
	base   context.Context
	queues map[string][]func() // a key is present while its worker runs
	wg     sync.WaitGroup
}

// Start makes work run until ctx ends, whoever hands it in. The channel's own
// Start defers wait, which returns once all work has stopped; ctx must have
// ended by then, or nothing be coming in any more.
func (d *Dispatcher) Start(ctx context.Context) (wait func()) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.base = ctx
	return func() {
		d.mu.Lock() // a Do that got past the check below has added itself
		d.mu.Unlock()
		d.wg.Wait()
	}
}

// Do runs fn after what key already has waiting. ctx is used only before Start.
// It reports false when the message was not taken.
func (d *Dispatcher) Do(ctx context.Context, p Publisher, channelName, key string, fn func(context.Context)) bool {
	d.mu.Lock()
	base := d.base
	if base == nil {
		d.mu.Unlock()
		Guard(p, channelName, func() { fn(ctx) })
		return true
	}
	if base.Err() != nil {
		d.mu.Unlock()
		return false
	}
	run := func() { Guard(p, channelName, func() { fn(base) }) }
	waiting, busy := d.queues[key]
	if busy {
		full := len(waiting) >= chatQueueLen
		if !full {
			d.queues[key] = append(waiting, run)
		}
		d.mu.Unlock()
		if full && p != nil {
			journalChannelError(p, channelName, "too many messages are waiting in one chat; one was not taken")
		}
		return !full
	}
	if len(d.queues) >= maxBusyChats {
		d.mu.Unlock()
		if p != nil {
			journalChannelError(p, channelName, "too many chats are being answered at once; a message was not taken")
		}
		return false
	}
	if d.queues == nil {
		d.queues = map[string][]func(){}
	}
	d.queues[key] = nil
	d.wg.Go(func() { d.serve(key, run) })
	d.mu.Unlock()
	return true
}

// serve runs one key's work until none is left.
func (d *Dispatcher) serve(key string, run func()) {
	for {
		run()
		d.mu.Lock()
		waiting := d.queues[key]
		if len(waiting) == 0 || d.base.Err() != nil {
			delete(d.queues, key)
			d.mu.Unlock()
			return
		}
		run, d.queues[key] = waiting[0], waiting[1:]
		d.mu.Unlock()
	}
}
