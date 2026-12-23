// SPDX-License-Identifier: MIT

package channel

import (
	"context"
	"slices"
	"sync"
	"testing"
	"time"
)

func TestDispatcher_KeepsOrderPerChatAndBlocksNobodyElse(t *testing.T) {
	ctx, stop := context.WithCancel(context.Background())
	var d Dispatcher
	wait := d.Start(ctx)
	var mu sync.Mutex
	var got []int
	hold, started, bob := make(chan struct{}), make(chan struct{}), make(chan struct{})
	d.Do(ctx, nil, "x", "ann", func(context.Context) { close(started); <-hold })
	<-started
	for i := range 5 {
		d.Do(ctx, nil, "x", "ann", func(context.Context) { mu.Lock(); got = append(got, i); mu.Unlock() })
	}
	d.Do(ctx, nil, "x", "bob", func(context.Context) { close(bob) })
	select {
	case <-bob:
	case <-time.After(10 * time.Second):
		t.Fatal("bob waits for ann")
	}
	last := make(chan struct{})
	d.Do(ctx, nil, "x", "ann", func(context.Context) { close(last) })
	close(hold)
	<-last
	if !slices.Equal(got, []int{0, 1, 2, 3, 4}) {
		t.Errorf("order = %v", got)
	}
	stop()
	wait()
	if len(d.queues) != 0 {
		t.Errorf("%d chats still tracked", len(d.queues))
	}
}

// The caller going away (a platform hanging up on its webhook) ends nothing;
// the daemon stopping ends everything, and wait returns only then.
func TestDispatcher_WorkOutlivesTheCallerNotTheDaemon(t *testing.T) {
	base, stop := context.WithCancel(context.Background())
	var d Dispatcher
	wait := d.Start(base)
	request, hangUp := context.WithCancel(context.Background())
	started, ended := make(chan struct{}), false
	d.Do(request, nil, "x", "ann", func(ctx context.Context) {
		close(started)
		<-ctx.Done()
		if base.Err() == nil {
			t.Error("cancelled with the request")
		}
		ended = true
	})
	<-started
	hangUp()
	time.Sleep(20 * time.Millisecond)
	stop()
	wait()
	if !ended {
		t.Error("wait returned before the work had stopped")
	}
	if d.Do(request, nil, "x", "ann", func(context.Context) { t.Error("ran after the stop") }) {
		t.Error("took work after the stop")
	}
}

func TestDispatcher_AFloodIsRefusedAndAPanicContained(t *testing.T) {
	ctx, stop := context.WithCancel(context.Background())
	var d Dispatcher
	wait := d.Start(ctx)
	defer wait()
	defer stop()
	hold := make(chan struct{})
	d.Do(ctx, nil, "x", "ann", func(context.Context) { <-hold; panic("bad message") })
	for range chatQueueLen {
		if !d.Do(ctx, nil, "x", "ann", func(context.Context) {}) {
			t.Fatal("refused below the limit")
		}
	}
	if d.Do(ctx, nil, "x", "ann", func(context.Context) {}) {
		t.Error("took more than the limit")
	}
	close(hold)
	done := make(chan struct{})
	for !d.Do(ctx, nil, "x", "ann", func(context.Context) { close(done) }) {
		time.Sleep(time.Millisecond)
	}
	<-done
}

func TestDispatcher_ManyChatsAtOnceAreCapped(t *testing.T) {
	ctx, stop := context.WithCancel(context.Background())
	var d Dispatcher
	wait := d.Start(ctx)
	defer wait()
	defer stop()
	for i := range maxBusyChats {
		if !d.Do(ctx, nil, "x", string(rune('A'+i)), func(ctx context.Context) { <-ctx.Done() }) {
			t.Fatal("refused below the limit")
		}
	}
	if d.Do(ctx, nil, "x", "one more", func(context.Context) {}) {
		t.Error("took more chats than the limit")
	}
}
