// SPDX-License-Identifier: MIT

package main

import (
	"cmp"
	"context"
	"path/filepath"
	"strings"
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
	account, chat, sender string
	over                  func() // once
	done                  chan struct{}
}

func newTurns(stopping func() bool) *turns {
	return &turns{resumed: make(chan struct{}), stopping: stopping, going: map[string]goingOn{}}
}

// begin notes that the run corr goes on for a chat. Call the result when it ended.
func (t *turns) begin(corr string, to toolapi.Conversation) (end func()) {
	done := make(chan struct{})
	g := goingOn{account: cmp.Or(to.Account, to.Channel), chat: to.ChatID, sender: to.Sender, done: done, over: sync.OnceFunc(func() { close(done) })}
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

// gate lets the next message of a conversation start when nothing that goes on is in its way:
// neither a shutdown, nor, for one that waited at the last stop, an interrupted run.
func (t *turns) gate(ctx context.Context, account, key string, left bool) error {
	if left {
		if err := t.wait(ctx, account, key); err != nil {
			return err
		}
	}
	for t.stopping() {
		if err := pause(ctx); err != nil {
			return err
		}
	}
	return ctx.Err()
}

func pause(ctx context.Context) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(100 * time.Millisecond):
		return nil
	}
}

// wait returns when no interrupted run goes on in the conversation any more.
func (t *turns) wait(ctx context.Context, account, key string) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.resumed:
	}
	var before []chan struct{}
	t.mu.Lock()
	for _, g := range t.going {
		if g.account == account && g.names(key) {
			before = append(before, g.done)
		}
	}
	t.mu.Unlock()
	for _, done := range before {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-done:
		}
	}
	return nil
}

// names says whether key, which a channel makes of the chat, the person or both, is of the
// conversation that the run belongs to.
func (g goingOn) names(key string) bool {
	return key == g.chat || g.sender != "" && (key == g.sender || strings.HasSuffix(key, " "+g.sender)) || strings.HasPrefix(key, g.chat+" ")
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
		return next(ctx, msg, corr)
	}
}

// untilStopped keeps a message that AGEZT stops from starting, just when it was about to,
// from being answered with that reason: it is worked on at the next start, or at once if
// the stop is given up.
func (t *turns) untilStopped(next channel.InboundHandler) channel.InboundHandler {
	return func(ctx context.Context, msg channel.UnifiedMessage, corr string) (channel.Reply, error) {
		for {
			reply, err := next(ctx, msg, corr)
			if err == nil || !channel.StillKept(ctx) || !t.stopping() {
				return reply, err
			}
			goOn := channel.Pause(ctx) // an update ends AGEZT without a word to anybody
			for t.stopping() {
				if stopped := pause(ctx); stopped != nil {
					goOn()
					return channel.Reply{}, stopped
				}
			}
			goOn()
		}
	}
}
