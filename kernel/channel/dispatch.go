// SPDX-License-Identifier: MIT

package channel

import (
	"context"
	"net/http"
	"sync"
	"time"
)

// chatQueueLen is how many messages one person may have waiting in one chat.
const chatQueueLen = 32

// maxBusyChats is how many chats one channel works for at the same time. A room
// is allowed as a whole, so many people, or one with many names, can write.
const maxBusyChats = 64

// maxUrgent bounds the answers handled at the same time; more of them queue.
const maxUrgent = 8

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
	closed bool
	urgent int                 // approval answers being handled outside the queues
	queues map[string][]func() // a key is present while its worker runs
	room   *Waiting            // where what is not done yet outlives a restart
	wg     sync.WaitGroup
}

// Start makes work run until ctx ends, whoever hands it in. The channel's own
// Start defers wait, which returns once all work has stopped; ctx must have
// ended by then, or nothing be coming in any more.
func (d *Dispatcher) Start(ctx context.Context) (wait func()) { return d.start(ctx, nil, nil) }

// start is Start, with what was left over from the last time. That goes before anything
// that arrives now, and there is room for it however much it is.
func (d *Dispatcher) start(ctx context.Context, room *Waiting, left []Job) (wait func()) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.base, d.room = ctx, room
	for _, j := range left {
		d.enqueue(ctx, j, true)
	}
	return func() {
		d.mu.Lock()
		d.closed = true // work let in before this has been counted
		d.mu.Unlock()
		d.wg.Wait()
	}
}

// Job is one message to work on.
type Job struct {
	Publisher Publisher // journals a panic or a refusal; may be nil
	Channel   string    // the channel's name, for the journal
	Key       string    // the conversation: jobs with the same key run in order
	// Known says the sender is allowed. All others share one conversation, so
	// that strangers cannot take the room of people who may write.
	Known bool
	// Text is what was written, where the channel takes approvals by reply. An
	// answer to a request does not queue: the run it would wait for may be the one
	// that is waiting for it.
	Text string
	// Message is what Run works on, for a channel that is started with StartWork. It is
	// kept as JSON until its turn has come, so its fields must be exported.
	Message any
	Run     func(context.Context)

	kept *Kept
}

// keep writes the message of j down, if it can be worked on again after a restart. While
// the channel stops, only one that nobody delivers again is worth it.
func (d *Dispatcher) keep(j *Job, lastCopy bool) {
	d.mu.Lock()
	room, on := d.room, d.base != nil && !d.closed && d.base.Err() == nil
	d.mu.Unlock()
	if (on || lastCopy) && j.Known && j.Message != nil && Queued(j.Text) {
		j.kept = room.Keep(j.Message)
	}
}

const strangers = "\x00strangers"

// Do takes a job from a request that must be answered at once. ctx is used only
// before Start. False means there was no room and the platform should be told to
// deliver the message again; a stranger's is dropped instead.
func (d *Dispatcher) Do(ctx context.Context, j Job) bool {
	d.keep(&j, false)
	refused := d.try(ctx, j)
	if refused == "" || !j.Known {
		return true
	}
	j.kept.Drop() // the platform has it
	if j.Publisher != nil {
		journalChannelError(j.Publisher, j.Channel, refused)
	}
	return false
}

// Wait takes a job from a loop that has already moved past the message, and so
// must not lose it: when there is no room it waits for some. A stranger's
// message is dropped instead.
func (d *Dispatcher) Wait(ctx context.Context, j Job) {
	d.keep(&j, true)
	for d.try(ctx, j) != "" && j.Known {
		select {
		case <-ctx.Done():
			return
		case <-time.After(100 * time.Millisecond):
		}
	}
}

// try starts or queues j. It returns why it could not, or "".
func (d *Dispatcher) try(ctx context.Context, j Job) (refused string) {
	d.mu.Lock()
	base := d.base
	if base == nil {
		d.mu.Unlock()
		Guard(j.Publisher, j.Channel, func() { j.Run(ctx) })
		return ""
	}
	defer d.mu.Unlock()
	if d.closed || base.Err() != nil {
		return "the channel is stopping"
	}
	return d.enqueue(base, j, false)
}

// enqueue is called with d.mu held. always takes j even if there is no room.
func (d *Dispatcher) enqueue(base context.Context, j Job, always bool) (refused string) {
	key := j.Key
	if !j.Known {
		key = strangers
	}
	if j.Known && urgent(j.Text) && d.urgent < maxUrgent {
		d.urgent++
		d.wg.Go(func() {
			defer func() { d.mu.Lock(); d.urgent--; d.mu.Unlock() }()
			Guard(j.Publisher, j.Channel, func() { j.Run(base) })
		})
		return ""
	}
	run := func() { d.untilReleased(base, j) }
	if waiting, busy := d.queues[key]; busy {
		if len(waiting) >= chatQueueLen && !always {
			return "too many messages are waiting in one chat; one was not taken"
		}
		d.queues[key] = append(waiting, run)
		return ""
	}
	if j.Known && len(d.queues) >= maxBusyChats && !always {
		return "too many chats are being answered at once; a message was not taken"
	}
	if d.queues == nil {
		d.queues = map[string][]func(){}
	}
	d.queues[key] = nil
	d.wg.Go(func() { d.serve(key, run) })
	return ""
}

// serve runs one key's work until none is left.
// urgent reports a message that must not wait behind the work it is about.
func urgent(text string) bool { return IsApprovalAnswer(text) || Command(text) == "stop" }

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

type releaseKey struct{}

// untilReleased runs j and returns when it is done, or when it lets go of its
// chat by calling ReleaseChat; it then finishes, and replies, on its own.
func (d *Dispatcher) untilReleased(base context.Context, j Job) {
	done, released := make(chan struct{}), make(chan struct{})
	release := sync.OnceFunc(func() { close(released) })
	d.wg.Go(func() {
		defer close(done)
		Guard(j.Publisher, j.Channel, func() { j.kept.Work(context.WithValue(base, releaseKey{}, release), j.Key, j.Run) })
	})
	select {
	case <-done:
	case <-released:
	}
}

// ReleaseChat lets the next message of this chat start although the work ctx
// belongs to goes on: it waits for a person.
func ReleaseChat(ctx context.Context) {
	if release, ok := ctx.Value(releaseKey{}).(func()); ok {
		release()
	}
}

// Acknowledge answers a webhook: 200 once its messages are taken, 503 when one
// was not, so that the platform delivers them again. Messages taken the first
// time are recognised and skipped.
func Acknowledge(w http.ResponseWriter, taken bool) {
	if !taken {
		http.Error(w, "busy, try again", http.StatusServiceUnavailable)
		return
	}
	w.WriteHeader(http.StatusOK)
}
