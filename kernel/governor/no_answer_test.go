// SPDX-License-Identifier: MIT

package governor_test

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/governor"
)

// silentProvider asks a real HTTP server that never answers, with a real
// client timeout: the error is exactly what an adapter hands the governor.
type silentProvider struct {
	name  string
	url   string
	http  *http.Client
	calls atomic.Int64
}

func newSilentProvider(t *testing.T, name string) *silentProvider {
	t.Helper()
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		select {
		case <-release:
		case <-r.Context().Done():
		}
	}))
	t.Cleanup(func() { close(release); srv.Close() })
	return &silentProvider{name: name, url: srv.URL, http: &http.Client{Timeout: 50 * time.Millisecond}}
}

func (p *silentProvider) Name() string { return p.name }
func (p *silentProvider) Complete(ctx context.Context, _ llm.CompletionRequest) (*llm.CompletionResponse, error) {
	p.calls.Add(1)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, p.url, nil)
	if err != nil {
		return nil, err
	}
	resp, err := p.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, resp.Body)
	return nil, errors.New("silent server answered")
}

func twoProviders(t *testing.T, first, second llm.Provider) (*governor.Governor, *eventLog) {
	t.Helper()
	b, j := newBus(t)
	r := governor.NewRegistry()
	mustRegister(t, r, &governor.ProviderInfo{Name: first.Name(), Provider: first, AuthMode: governor.AuthAPIKey})
	if second != nil {
		mustRegister(t, r, &governor.ProviderInfo{Name: second.Name(), Provider: second, IsFallback: true})
	}
	g, err := governor.New(governor.Config{Registry: r, Bus: b, RetryBaseDelay: time.Millisecond})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	return g, &eventLog{t: t, r: j}
}

type eventLog struct {
	t *testing.T
	r interface {
		Range(func(*event.Event) error) error
	}
}

func (l *eventLog) count(kind event.Kind) int {
	l.t.Helper()
	n := 0
	if err := l.r.Range(func(e *event.Event) error {
		if e.Kind == kind {
			n++
		}
		return nil
	}); err != nil {
		l.t.Fatal(err)
	}
	return n
}

// A model that never answers used to look like the user cancelling: the HTTP
// client's own timeout matches context.DeadlineExceeded, so nothing fell back.
func TestGovernor_ASilentModelFallsBack(t *testing.T) {
	primary := newSilentProvider(t, "p1")
	g, log := twoProviders(t, primary, &fakeProvider{name: "p2", resp: okResp("p2", 1, 1)})

	resp, err := g.Complete(context.Background(), llm.CompletionRequest{Model: "m"})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}
	if resp.Message.Content != "ok from p2" {
		t.Errorf("answered by %q, want the fallback", resp.Message.Content)
	}
	if got := primary.calls.Load(); got != 1 {
		t.Errorf("silent provider asked %d times, want 1: each try costs its whole timeout", got)
	}
	if got := log.count(event.KindProviderFallback); got != 1 {
		t.Errorf("provider.fallback events = %d, want 1", got)
	}
}

func TestGovernor_ASilentModelFallsBackToTheNextModel(t *testing.T) {
	primary := newSilentProvider(t, "p1")
	second := &fakeProvider{name: "p2", resp: okResp("p2", 1, 1)}
	b, _ := newBus(t)
	r := governor.NewRegistry()
	mustRegister(t, r,
		&governor.ProviderInfo{Name: "p1", Provider: primary, AuthMode: governor.AuthAPIKey, Models: []string{"slow"}},
		&governor.ProviderInfo{Name: "p2", Provider: second, AuthMode: governor.AuthAPIKey, Models: []string{"quick"}},
	)
	g, err := governor.New(governor.Config{Registry: r, Bus: b, RetryBaseDelay: time.Millisecond})
	if err != nil {
		t.Fatal(err)
	}
	resp, err := g.Complete(context.Background(), llm.CompletionRequest{ModelChain: []string{"slow", "quick"}})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}
	if resp.Message.Content != "ok from p2" {
		t.Errorf("answered by %q, want the second model", resp.Message.Content)
	}
	if got := primary.calls.Load(); got != 1 {
		t.Errorf("silent model asked %d times with another one waiting, want 1", got)
	}
}

// With nothing to fall back to, one more try is all that can help; the error
// then says what happened and is not mistaken for a cancelled run.
func TestGovernor_TheOnlyModelIsAskedOnceMore(t *testing.T) {
	only := newSilentProvider(t, "p1")
	g, _ := twoProviders(t, only, nil)

	_, err := g.Complete(context.Background(), llm.CompletionRequest{Model: "m"})
	if !errors.Is(err, llm.ErrNoAnswer) {
		t.Fatalf("error = %v, want llm.ErrNoAnswer", err)
	}
	if errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("error %v still reads as the run's own deadline", err)
	}
	if got := only.calls.Load(); got != 2 {
		t.Errorf("asked %d times, want 2", got)
	}
}

// The run's own deadline and a cancel stay final.
func TestGovernor_TheRunsOwnDeadlineDoesNotFallBack(t *testing.T) {
	primary := newSilentProvider(t, "p1")
	primary.http.Timeout = 0
	second := &fakeProvider{name: "p2", resp: okResp("p2", 1, 1)}
	g, _ := twoProviders(t, primary, second)
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()

	_, err := g.Complete(ctx, llm.CompletionRequest{Model: "m"})
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("error = %v, want the run's deadline", err)
	}
	if got := second.calls.Load(); got != 0 {
		t.Errorf("fallback asked %d times after the run ran out of time", got)
	}
}

// cutProvider streams `parts` and then drops the connection, `cuts` times;
// after that it streams a whole answer.
type cutProvider struct {
	fakeProvider
	chunk llm.Chunk
	cuts  int64
}

func (p *cutProvider) CompleteStream(_ context.Context, _ llm.CompletionRequest, onChunk func(llm.Chunk) error) (*llm.CompletionResponse, error) {
	if p.calls.Add(1) <= p.cuts {
		if err := onChunk(p.chunk); err != nil {
			return nil, err
		}
		return nil, io.ErrUnexpectedEOF
	}
	if err := onChunk(llm.Chunk{TextDelta: "whole answer"}); err != nil {
		return nil, err
	}
	return okResp(p.name, 1, 1), nil
}

// screen is what a consumer that honours Restart ends up showing.
func screen(shown *strings.Builder, restarts *int) func(llm.Chunk) error {
	return func(c llm.Chunk) error {
		if c.Restart {
			*restarts++
			shown.Reset()
		}
		shown.WriteString(c.TextDelta)
		return nil
	}
}

// A connection lost halfway through an answer used to fail the whole run.
func TestGovernor_ACutAnswerStartsAgain(t *testing.T) {
	primary := &cutProvider{fakeProvider: fakeProvider{name: "p1"}, chunk: llm.Chunk{TextDelta: "half an "}, cuts: 1}
	g, _ := twoProviders(t, primary, nil)
	var shown strings.Builder
	var restarts int
	if _, err := g.CompleteStream(context.Background(), llm.CompletionRequest{Model: "m"}, screen(&shown, &restarts)); err != nil {
		t.Fatalf("CompleteStream: %v", err)
	}
	if shown.String() != "whole answer" || restarts != 1 {
		t.Errorf("shown %q after %d restart(s), want the whole answer after 1", shown.String(), restarts)
	}
}

func TestGovernor_ACutAnswerFallsBackWhenItKeepsHappening(t *testing.T) {
	primary := &cutProvider{fakeProvider: fakeProvider{name: "p1"}, chunk: llm.Chunk{TextDelta: "half an "}, cuts: 99}
	second := &cutProvider{fakeProvider: fakeProvider{name: "p2"}}
	g, _ := twoProviders(t, primary, second)
	var shown strings.Builder
	var restarts int
	resp, err := g.CompleteStream(context.Background(), llm.CompletionRequest{Model: "m"}, screen(&shown, &restarts))
	if err != nil {
		t.Fatalf("CompleteStream: %v", err)
	}
	if resp.Message.Content != "ok from p2" || shown.String() != "whole answer" {
		t.Errorf("answer %q, shown %q; want p2's whole answer", resp.Message.Content, shown.String())
	}
}

// A consumer that cannot take text back (an API stream already on the wire)
// asks for the old rule: once text is out, a failure ends the call. Reasoning
// alone does not count as text.
func TestGovernor_AFinalStreamIsNeverRestarted(t *testing.T) {
	for _, tc := range []struct {
		name  string
		chunk llm.Chunk
		ends  bool
	}{
		{"text", llm.Chunk{TextDelta: "half an "}, true},
		{"reasoning", llm.Chunk{ReasoningDelta: "let me think"}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			primary := &cutProvider{fakeProvider: fakeProvider{name: "p1"}, chunk: tc.chunk, cuts: 1}
			g, _ := twoProviders(t, primary, nil)
			_, err := g.CompleteStream(llm.WithFinalStream(context.Background()), llm.CompletionRequest{Model: "m"}, func(llm.Chunk) error { return nil })
			if ended := errors.Is(err, governor.ErrStreamInterrupted); ended != tc.ends {
				t.Errorf("error = %v, want interrupted=%v", err, tc.ends)
			}
		})
	}
}

// The consumer stopping the stream is not the provider's failure.
func TestGovernor_AConsumerThatStopsIsNotRetried(t *testing.T) {
	primary := &cutProvider{fakeProvider: fakeProvider{name: "p1"}}
	g, _ := twoProviders(t, primary, &fakeProvider{name: "p2", resp: okResp("p2", 1, 1)})
	stop := errors.New("enough")
	_, err := g.CompleteStream(context.Background(), llm.CompletionRequest{Model: "m"}, func(llm.Chunk) error { return stop })
	if !errors.Is(err, stop) {
		t.Fatalf("error = %v, want the consumer's own", err)
	}
	if got := primary.calls.Load(); got != 1 {
		t.Errorf("asked %d times after the consumer stopped, want 1", got)
	}
}
