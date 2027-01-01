// SPDX-License-Identifier: MIT

package resume

// The resume HANDSHAKE: the two facts a resumed run carries in its context.
//
// The owned marker and the seeded conversation are the ticket protocol's
// VOCABULARY: what a ticket means for the run that holds it. The rules are
// the module's (the ticket's kinds, its dispositions), so the words that
// carry them are the module's too.
//
// They used to live in the daemon (kernel/runtime/resume.go), which made the
// run engine — the reader — ask the host for a copy of the module's own
// vocabulary. The run engine lives in the runs module, right next to this
// package, so it reads the handshake from here now.
//
// The package doc used to say "the resumer (in the daemon, where the context
// builders live) rebuilds a run context from the flattened fields". The
// builders live HERE now; the resumer (cmd/agezt) calls this package.

import (
	"context"
	"sync"
	"sync/atomic"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
)

// handshakeCtxKey keeps the handshake's two facts apart from every other
// context value: they are the module's own keys, not the run context's.
type handshakeCtxKey int

const (
	ctxKeyOwned    handshakeCtxKey = iota // a resume ticket for this corr is already owned by an outer frame
	ctxKeySeed                            // prior conversation + iter to seed a resumed run
	ctxKeyTry                             // the attempt an assured or retried run goes on with
	ctxKeyTrack                           // where the loop around the run keeps its conversation
	ctxKeyAnswerTo                        // the chat waiting for the run's answer
	ctxKeyOnStart                         // what to call when the run starts
)

// WithSeed carries a suspended run's prior conversation and iteration into a
// resume dispatch, so the run continues the interrupted loop instead of
// starting fresh.
//
// Set by the resumer; read only by the run engine.
func WithSeed(ctx context.Context, messages []llm.Message, iter int) context.Context {
	if len(messages) == 0 {
		return ctx
	}
	return context.WithValue(ctx, ctxKeySeed, &seed{messages: messages, iter: iter})
}

// WithTry tells the resumed loop of the given kind which attempt was cut off, and what was
// missing before it.
func WithTry(ctx context.Context, kind string, n int, gap string) context.Context {
	return context.WithValue(ctx, ctxKeyTry, try{kind: kind, n: n, gap: gap})
}

type try struct {
	kind string
	n    int
	gap  string
}

// TryFromCtx returns the attempt from which a loop of the given kind goes on: the first
// one, unless the run was cut off in a later one.
func TryFromCtx(ctx context.Context, kind string) (n int, gap string) {
	if t, ok := ctx.Value(ctxKeyTry).(try); ok && t.kind == kind && t.n > 1 {
		return t.n, t.gap
	}
	return 1, ""
}

// Track keeps the conversation of the last attempt for the loop that makes the attempts, so
// that the next one knows what was done. One that began with nothing but the task sent its
// letters again.
type Track struct {
	corr     string
	mu       sync.Mutex
	messages []llm.Message
	iter     int
}

// WithTrack returns the track of the run corr: the one of a loop further out, or a new one.
func WithTrack(ctx context.Context, corr string) (context.Context, *Track) {
	if t := trackFromCtx(ctx, corr); t != nil {
		return ctx, t
	}
	t := &Track{corr: corr}
	return context.WithValue(ctx, ctxKeyTrack, t), t
}

func trackFromCtx(ctx context.Context, corr string) *Track {
	if t, ok := ctx.Value(ctxKeyTrack).(*Track); ok && t.corr == corr {
		return t
	}
	return nil
}

// Tracked adds the track of the run, if a loop keeps one, to its checkpoint.
func Tracked(ctx context.Context, corr string, checkpoint func(int, []llm.Message)) func(int, []llm.Message) {
	t := trackFromCtx(ctx, corr)
	if t == nil {
		return checkpoint
	}
	return func(iter int, messages []llm.Message) {
		t.mu.Lock()
		t.messages, t.iter = append([]llm.Message(nil), messages...), iter
		t.mu.Unlock()
		if checkpoint != nil {
			checkpoint(iter, messages)
		}
	}
}

// Last returns the conversation so far and its iteration.
func (t *Track) Last() ([]llm.Message, int) {
	t.mu.Lock()
	defer t.mu.Unlock()
	return append([]llm.Message(nil), t.messages...), t.iter
}

// WithOwned marks that a ticket for this corr already exists and is owned by
// an outer frame — a governed wrapper (RunAssured/RunWithRetry) or the
// resumer. The run then neither creates nor deletes the ticket; it only
// refreshes the snapshot.
func WithOwned(ctx context.Context, kind string) context.Context {
	return context.WithValue(ctx, ctxKeyOwned, kind)
}

// seed is the seeded conversation and the iteration to continue from.
type seed struct {
	messages []llm.Message
	iter     int
	taken    atomic.Bool
}

// SeedFromCtx returns the seeded conversation and the iteration to continue
// from, when the context carries one. It does so once: a later attempt must not start with
// what an earlier one was given.
func SeedFromCtx(ctx context.Context) ([]llm.Message, int, bool) {
	s, ok := ctx.Value(ctxKeySeed).(*seed)
	if !ok || len(s.messages) == 0 || s.taken.Swap(true) {
		return nil, 0, false
	}
	return s.messages, s.iter, true
}

// OwnedKindFromCtx returns the kind of the ticket an outer frame owns, when
// the context carries one.
func OwnedKindFromCtx(ctx context.Context) (string, bool) {
	kind, ok := ctx.Value(ctxKeyOwned).(string)
	return kind, ok
}

// WithAnswerTo names the chat the caller will send the run's answer to. The
// ticket records it, so that a restart does not lose the answer with the caller.
func WithAnswerTo(ctx context.Context, to toolapi.Conversation) context.Context {
	return context.WithValue(ctx, ctxKeyAnswerTo, to)
}

// WithOnStart names what is called when the run starts: after its ticket was written, if it
// has one. The caller can then forget what it would have needed to start the run again.
func WithOnStart(ctx context.Context, started func()) context.Context {
	return context.WithValue(ctx, ctxKeyOnStart, started)
}

// AnswerToFromCtx returns the chat waiting for the run's answer, if any.
func AnswerToFromCtx(ctx context.Context) *toolapi.Conversation {
	to, ok := ctx.Value(ctxKeyAnswerTo).(toolapi.Conversation)
	if !ok {
		return nil
	}
	return &to
}
