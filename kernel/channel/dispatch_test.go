// SPDX-License-Identifier: MIT

package channel

import (
	"context"
	"slices"
	"sync"
	"testing"
	"time"
)

func known(key string, run func(context.Context)) Job {
	return Job{Channel: "x", Key: key, Known: true, Run: run}
}

func TestDispatcher_KeepsOrderPerChatAndBlocksNobodyElse(t *testing.T) {
	ctx, stop := context.WithCancel(context.Background())
	var d Dispatcher
	wait := d.Start(ctx)
	var mu sync.Mutex
	var got []int
	hold, started, bob := make(chan struct{}), make(chan struct{}), make(chan struct{})
	d.Do(ctx, known("ann", func(context.Context) { close(started); <-hold }))
	<-started
	for i := range 5 {
		d.Do(ctx, known("ann", func(context.Context) { mu.Lock(); got = append(got, i); mu.Unlock() }))
	}
	d.Do(ctx, known("bob", func(context.Context) { close(bob) }))
	select {
	case <-bob:
	case <-time.After(10 * time.Second):
		t.Fatal("bob waits for ann")
	}
	last := make(chan struct{})
	d.Do(ctx, known("ann", func(context.Context) { close(last) }))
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
	d.Do(request, known("ann", func(ctx context.Context) {
		close(started)
		<-ctx.Done()
		if base.Err() == nil {
			t.Error("cancelled with the request")
		}
		ended = true
	}))
	<-started
	hangUp()
	time.Sleep(20 * time.Millisecond)
	stop()
	wait()
	if !ended {
		t.Error("wait returned before the work had stopped")
	}
	if d.Do(request, known("ann", func(context.Context) { t.Error("ran after the stop") })) {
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
	d.Do(ctx, known("ann", func(context.Context) { <-hold; panic("bad message") }))
	for range chatQueueLen {
		if !d.Do(ctx, known("ann", func(context.Context) {})) {
			t.Fatal("refused below the limit")
		}
	}
	if d.Do(ctx, known("ann", func(context.Context) {})) {
		t.Error("took more than the limit")
	}
	close(hold)
	done := make(chan struct{})
	for !d.Do(ctx, known("ann", func(context.Context) { close(done) })) {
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
		if !d.Do(ctx, known(string(rune('A'+i)), func(ctx context.Context) { <-ctx.Done() })) {
			t.Fatal("refused below the limit")
		}
	}
	if d.Do(ctx, known("one more", func(context.Context) {})) {
		t.Error("took more chats than the limit")
	}
}

// Strangers share one place, so they cannot use up the room of people who may
// write, and their overflow is dropped without asking for it again.
func TestDispatcher_StrangersTakeNobodysPlace(t *testing.T) {
	ctx, stop := context.WithCancel(context.Background())
	var d Dispatcher
	wait := d.Start(ctx)
	defer wait()
	defer stop()
	block := func(ctx context.Context) { <-ctx.Done() }
	for i := range 3 * maxBusyChats {
		if !d.Do(ctx, Job{Channel: "x", Key: string(rune('A' + i)), Run: block}) {
			t.Fatal("asked the platform to deliver a stranger's message again")
		}
	}
	if len(d.queues) != 1 {
		t.Errorf("strangers hold %d places, want 1", len(d.queues))
	}
	if !d.Do(ctx, known("ann", block)) {
		t.Error("no room for ann")
	}
}

// A loop has moved past the message it hands in: it must wait, not lose it.
func TestDispatcher_WaitLosesNothing(t *testing.T) {
	ctx, stop := context.WithCancel(context.Background())
	var d Dispatcher
	wait := d.Start(ctx)
	defer wait()
	defer stop()
	const n = 2*chatQueueLen + 5
	done := make(chan int, n)
	hold := make(chan struct{})
	go func() {
		for i := range n {
			d.Wait(ctx, known("ann", func(context.Context) { <-hold; done <- i }))
		}
	}()
	time.Sleep(20 * time.Millisecond)
	close(hold)
	for i := range n {
		select {
		case got := <-done:
			if got != i {
				t.Fatalf("message %d came as number %d", got, i)
			}
		case <-time.After(10 * time.Second):
			t.Fatalf("message %d was lost", i)
		}
	}
}
