// SPDX-License-Identifier: MIT

package governor_test

import (
	"context"
	"errors"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/governor"
)

// flakyProvider fails its first `failures` calls with errText, then succeeds.
type flakyProvider struct {
	name     string
	failures int64
	errText  string
	calls    atomic.Int64
}

func (p *flakyProvider) Name() string { return p.name }
func (p *flakyProvider) Complete(ctx context.Context, _ llm.CompletionRequest) (*llm.CompletionResponse, error) {
	n := p.calls.Add(1)
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if n <= p.failures {
		return nil, errors.New(p.errText)
	}
	return okResp(p.name, 1, 1), nil
}

// TestGovernor_RetryInPlaceOnTransient (M882): a transient error (429) on the
// primary is retried with backoff ON THE SAME provider — the call recovers
// without ever falling back, and a provider.retry event is journaled.
func TestGovernor_RetryInPlaceOnTransient(t *testing.T) {
	b, j := newBus(t)
	primary := &flakyProvider{name: "p1", failures: 1, errText: "upstream 429 too many requests"}
	fallback := &fakeProvider{name: "p2", resp: okResp("p2", 1, 1)}
	r := governor.NewRegistry()
	mustRegister(t, r,
		&governor.ProviderInfo{Name: "p1", Provider: primary, AuthMode: governor.AuthAPIKey},
		&governor.ProviderInfo{Name: "p2", Provider: fallback, IsFallback: true},
	)
	g, err := governor.New(governor.Config{Registry: r, Bus: b, RetryBaseDelay: time.Millisecond})
	if err != nil {
		t.Fatalf("New: %v", err)
	}

	resp, err := g.Complete(context.Background(), llm.CompletionRequest{Model: "m"})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}
	if resp.Message.Content != "ok from p1" {
		t.Errorf("answered by %q, want the retried primary", resp.Message.Content)
	}
	if got := primary.calls.Load(); got != 2 {
		t.Errorf("primary calls = %d, want 2 (initial + 1 retry)", got)
	}
	if got := fallback.calls.Load(); got != 0 {
		t.Errorf("fallback calls = %d, want 0 — the retry should have kept the call on the primary", got)
	}

	var retries, fallbacks int
	_ = j.Range(func(e *event.Event) error {
		switch e.Kind {
		case event.KindProviderRetry:
			retries++
		case event.KindProviderFallback:
			fallbacks++
		}
		return nil
	})
	if retries != 1 {
		t.Errorf("provider.retry events = %d, want 1", retries)
	}
	if fallbacks != 0 {
		t.Errorf("provider.fallback events = %d, want 0", fallbacks)
	}
}

// TestGovernor_NoRetryOnNonTransient (M882): a non-transient provider error
// (auth) is NOT retried in place — the chain falls back immediately, exactly
// the historical behaviour.
func TestGovernor_NoRetryOnNonTransient(t *testing.T) {
	b, _ := newBus(t)
	primary := &fakeProvider{name: "p1", err: errors.New("401 invalid api key")}
	fallback := &fakeProvider{name: "p2", resp: okResp("p2", 1, 1)}
	r := governor.NewRegistry()
	mustRegister(t, r,
		&governor.ProviderInfo{Name: "p1", Provider: primary, AuthMode: governor.AuthAPIKey},
		&governor.ProviderInfo{Name: "p2", Provider: fallback, IsFallback: true},
	)
	g, err := governor.New(governor.Config{Registry: r, Bus: b, RetryBaseDelay: time.Millisecond})
	if err != nil {
		t.Fatalf("New: %v", err)
	}

	resp, err := g.Complete(context.Background(), llm.CompletionRequest{Model: "m"})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}
	if resp.Message.Content != "ok from p2" {
		t.Errorf("answered by %q, want the fallback", resp.Message.Content)
	}
	if got := primary.calls.Load(); got != 1 {
		t.Errorf("primary calls = %d, want exactly 1 (no in-place retry of an auth error)", got)
	}
}

// tornStreamProvider emits one text delta and then fails — a stream that dies
// mid-flight after output reached the consumer.
type tornStreamProvider struct {
	fakeProvider
}

func (p *tornStreamProvider) CompleteStream(ctx context.Context, _ llm.CompletionRequest, onChunk func(llm.Chunk) error) (*llm.CompletionResponse, error) {
	p.calls.Add(1)
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if err := onChunk(llm.Chunk{TextDelta: "partial "}); err != nil {
		return nil, err
	}
	return nil, errors.New("upstream 503 mid-stream")
}

// TestGovernor_StreamInterruptedIsTerminal (M882): once text has reached a
// consumer that cannot take it back, a streaming failure must NOT retry or fall
// back — that would send the same text twice.
func TestGovernor_StreamInterruptedIsTerminal(t *testing.T) {
	b, _ := newBus(t)
	primary := &tornStreamProvider{fakeProvider: fakeProvider{name: "p1"}}
	fallback := &fakeProvider{name: "p2", resp: okResp("p2", 1, 1)}
	r := governor.NewRegistry()
	mustRegister(t, r,
		&governor.ProviderInfo{Name: "p1", Provider: primary, AuthMode: governor.AuthAPIKey},
		&governor.ProviderInfo{Name: "p2", Provider: fallback, IsFallback: true},
	)
	g, err := governor.New(governor.Config{Registry: r, Bus: b, RetryBaseDelay: time.Millisecond})
	if err != nil {
		t.Fatalf("New: %v", err)
	}

	_, err = g.CompleteStream(llm.WithFinalStream(context.Background()), llm.CompletionRequest{Model: "m"}, func(llm.Chunk) error { return nil })
	if err == nil {
		t.Fatal("CompleteStream succeeded, want a terminal stream-interrupted error")
	}
	if !errors.Is(err, governor.ErrStreamInterrupted) {
		t.Errorf("error = %v, want ErrStreamInterrupted", err)
	}
	if got := primary.calls.Load(); got != 1 {
		t.Errorf("primary calls = %d, want 1 (no retry after output started)", got)
	}
	if got := fallback.calls.Load(); got != 0 {
		t.Errorf("fallback calls = %d, want 0 (no fallback after output started)", got)
	}
}

// TestGovernor_NoInPlaceRetryOfRefusedDial: a refused dial reaches the
// governor only after the provider adapter's own retry (TransientError) gave
// up, so it falls back immediately instead of being retried again here —
// stacking the two layers multiplied the attempts and delayed the fallback a
// dead endpoint (e.g. a stopped local model server) needs.
func TestGovernor_NoInPlaceRetryOfRefusedDial(t *testing.T) {
	b, _ := newBus(t)
	primary := &fakeProvider{name: "p1", err: errors.New(`Post "http://127.0.0.1:11434/api/chat": dial tcp 127.0.0.1:11434: connect: connection refused`)}
	fallback := &fakeProvider{name: "p2", resp: okResp("p2", 1, 1)}
	r := governor.NewRegistry()
	mustRegister(t, r,
		&governor.ProviderInfo{Name: "p1", Provider: primary, AuthMode: governor.AuthLocal},
		&governor.ProviderInfo{Name: "p2", Provider: fallback, IsFallback: true},
	)
	g, err := governor.New(governor.Config{Registry: r, Bus: b, RetryBaseDelay: time.Millisecond})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	resp, err := g.Complete(context.Background(), llm.CompletionRequest{Model: "m"})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}
	if resp.Message.Content != "ok from p2" {
		t.Errorf("answered by %q, want the fallback", resp.Message.Content)
	}
	if got := primary.calls.Load(); got != 1 {
		t.Errorf("primary calls = %d, want 1 (the adapter already retried the dial)", got)
	}
}

// refusingProvider is an adapter with retries of its own, as the real ones are.
type refusingProvider struct {
	status, own int
	calls       int
}

type refusal int

func (r refusal) Error() string   { return "refused; the prompt had 1500 tokens" } // "500" is no status
func (r refusal) HTTPStatus() int { return int(r) }

func (p *refusingProvider) Name() string { return "p1" }
func (p *refusingProvider) Complete(ctx context.Context, _ llm.CompletionRequest) (*llm.CompletionResponse, error) {
	p.calls++
	for i := 1; i <= p.own; i++ {
		llm.NoteRetry(ctx, llm.Retry{Attempt: i, Of: p.own, Err: refusal(p.status)})
		p.calls++
	}
	return nil, refusal(p.status)
}

// What the adapter has repeated in vain is not repeated again; the retries are told.
// A status decides over what a text happens to contain.
func TestGovernor_DoesNotMultiplyTheAdaptersRetries(t *testing.T) {
	for name, c := range map[string]struct{ status, own, calls, told int }{
		"the adapter gave up": {429, 3, 8, 7}, // one more round, as nothing comes after
		"a refused request":   {400, 0, 1, 0},
		"no retry of its own": {503, 0, 3, 2},
	} {
		t.Run(name, func(t *testing.T) {
			b, j := newBus(t)
			p := &refusingProvider{status: c.status, own: c.own}
			r := governor.NewRegistry()
			mustRegister(t, r, &governor.ProviderInfo{Name: "p1", Provider: p, AuthMode: governor.AuthAPIKey})
			g, err := governor.New(governor.Config{Registry: r, Bus: b, RetryBaseDelay: time.Millisecond, ProviderRetries: 2})
			if err != nil {
				t.Fatal(err)
			}
			if _, err := g.Complete(t.Context(), llm.CompletionRequest{Model: "m"}); err == nil {
				t.Fatal("no error")
			}
			told := 0
			_ = j.Range(func(e *event.Event) error {
				if e.Kind == event.KindProviderRetry {
					told++
				}
				return nil
			})
			if p.calls != c.calls || told != c.told {
				t.Errorf("%d requests, %d told; want %d and %d", p.calls, told, c.calls, c.told)
			}
		})
	}
}

// With a backup behind it, four requests are enough.
func TestGovernor_ABackupDoesNotWaitForASecondRound(t *testing.T) {
	b, _ := newBus(t)
	p := &refusingProvider{status: 429, own: 3}
	backup := &fakeProvider{name: "p2", resp: okResp("p2", 1, 1)}
	r := governor.NewRegistry()
	mustRegister(t, r,
		&governor.ProviderInfo{Name: "p1", Provider: p, AuthMode: governor.AuthAPIKey},
		&governor.ProviderInfo{Name: "p2", Provider: backup, IsFallback: true})
	g, err := governor.New(governor.Config{Registry: r, Bus: b, RetryBaseDelay: time.Millisecond, ProviderRetries: 2})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := g.Complete(t.Context(), llm.CompletionRequest{Model: "m"}); err != nil || p.calls != 4 {
		t.Fatalf("%d requests, err %v", p.calls, err)
	}
}

// The name of a chain that is not there must not reach a provider as a model.
func TestGovernor_AnUnknownChainIsNoModel(t *testing.T) {
	b, _ := newBus(t)
	p := &fakeProvider{name: "p1", resp: okResp("p1", 1, 1)}
	r := governor.NewRegistry()
	mustRegister(t, r, &governor.ProviderInfo{Name: "p1", Provider: p, AuthMode: governor.AuthAPIKey})
	g, err := governor.New(governor.Config{Registry: r, Bus: b})
	if err != nil {
		t.Fatal(err)
	}
	g.SetFallbackChains(map[string][]string{"fast": {"m"}}, "")
	_, err = g.Complete(t.Context(), llm.CompletionRequest{Model: "@nope"})
	if !errors.Is(err, governor.ErrUnknownChain) || !strings.Contains(err.Error(), "fast") || p.calls.Load() != 0 {
		t.Fatalf("%d calls, err %v", p.calls.Load(), err)
	}
	if _, err := g.Complete(t.Context(), llm.CompletionRequest{Model: "m", ModelChain: []string{"@fast"}}); err != nil {
		t.Fatal(err)
	}
}
