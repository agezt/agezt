// SPDX-License-Identifier: MIT

package main

import (
	"cmp"
	"context"
	"path/filepath"
	"sync"
	"time"

	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/contract/toolapi"
)

const (
	// staleMessage is the age from which a message that waited while AGEZT was stopped is
	// not acted on any more: "open the door now" means another now.
	staleMessage = 24 * time.Hour
	// forgottenMessage is when one is removed whose account was not started since.
	forgottenMessage = 30 * 24 * time.Hour
)

func waitingDir(baseDir string) string { return filepath.Join(baseDir, "channels", "waiting") }

// turns puts the messages that waited at the last stop in their place: after the run that
// was cut off in the same chat, which they may be about.
type turns struct {
	resumed  chan struct{} // closed when the interrupted runs go on
	stopping func() bool

	mu    sync.Mutex
	going map[string]goingOn // the interrupted runs, by run id
}

type goingOn struct {
	account, chat string
	over          func() // once
	done          chan struct{}
}

func newTurns(stopping func() bool) *turns {
	return &turns{resumed: make(chan struct{}), stopping: stopping, going: map[string]goingOn{}}
}

// begin notes that the run corr goes on for a chat. Call the result when it ended.
func (t *turns) begin(corr string, to toolapi.Conversation) (end func()) {
	done := make(chan struct{})
	g := goingOn{account: cmp.Or(to.Account, to.Channel), chat: to.ChatID, done: done, over: sync.OnceFunc(func() { close(done) })}
	t.mu.Lock()
	t.going[corr] = g
	t.mu.Unlock()
	return func() { t.letGo(corr) }
}

// letGo lets the next message of the chat start: the run ended, or waits for a person.
func (t *turns) letGo(corr string) {
	t.mu.Lock()
	g, ok := t.going[corr]
	delete(t.going, corr)
	t.mu.Unlock()
	if ok {
		g.over()
	}
}

// wait returns when no interrupted run goes on in the chat any more.
func (t *turns) wait(ctx context.Context, account, chat string) error {
	before := []chan struct{}{t.resumed}
	for first := true; len(before) > 0; first = false {
		for _, done := range before {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-done:
			}
		}
		before = nil
		if !first {
			return nil
		}
		t.mu.Lock()
		for _, g := range t.going {
			if g.account == account && g.chat == chat {
				before = append(before, g.done)
			}
		}
		t.mu.Unlock()
	}
	return nil
}

// leftOver handles what is different for a message that waited while AGEZT was stopped.
func (t *turns) leftOver(next channel.InboundHandler) channel.InboundHandler {
	return func(ctx context.Context, msg channel.UnifiedMessage, corr string) (channel.Reply, error) {
		at, left := channel.LeftSince(ctx)
		if !left {
			return next(ctx, msg, corr)
		}
		if !channel.Queued(msg.Text) {
			return channel.Reply{}, nil // "/stop" and "yes 1234" were about what went on then
		}
		if time.Since(at) > staleMessage {
			return channel.Reply{Text: "I was stopped before I could get to a message of yours from " + at.Local().Format("2 January 15:04") +
				", and that is more than a day ago, so I have not acted on it. Please send it again if it still matters:\n\n" + clipLabel(msg.Text)}, nil
		}
		if err := t.wait(ctx, channel.InstanceFromContext(ctx), msg.ChannelID); err != nil {
			return channel.Reply{}, err
		}
		return next(ctx, msg, corr)
	}
}

// untilStopped keeps a message from being started, or answered with the reason why it was
// not, while AGEZT shuts down: it is worked on at the next start.
func (t *turns) untilStopped(next channel.InboundHandler) channel.InboundHandler {
	return func(ctx context.Context, msg channel.UnifiedMessage, corr string) (channel.Reply, error) {
		if err := t.sitOut(ctx); err != nil {
			return channel.Reply{}, err
		}
		reply, err := next(ctx, msg, corr)
		if err != nil {
			if stopped := t.sitOut(ctx); stopped != nil {
				return channel.Reply{}, stopped
			}
		}
		return reply, err
	}
}

// sitOut waits while AGEZT shuts down with the message of ctx still kept. An update that
// is given up ends that.
func (t *turns) sitOut(ctx context.Context) error {
	for channel.StillKept(ctx) && (t.stopping() || ctx.Err() != nil) {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(100 * time.Millisecond):
		}
	}
	return nil
}
