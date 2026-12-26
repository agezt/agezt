// SPDX-License-Identifier: MIT

package governor

// Provenance: Governor: preflightAndRoute + runChain + openChain + ProviderHealth +
//             callWithRetry + isTransient + Complete + CompleteStream. Code
//             extracted from governor_complete.go during the Day-129 god-file split.
//             Public API unchanged.

import (
	"context"
	"errors"
	"fmt"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/event"
)

// ErrStreamInterrupted marks a streaming call that ended after text reached a
// consumer that cannot take it back (llm.WithFinalStream), or because the
// consumer itself stopped it (M882). Retrying or falling back would replay the
// text from the start, so the governor treats it as terminal.
var ErrStreamInterrupted = errors.New("the answer broke off after a part of it was sent")

// Complete implements llm.Provider: the full pre-call gate set, routing and
// fallback over the non-streaming provider call. The agent tool-loop sees a
// single Provider.
func (g *Governor) Complete(ctx context.Context, req llm.CompletionRequest) (*llm.CompletionResponse, error) {
	// Opt-in response cache (M888): an exact repeat within the TTL is served
	// from memory — checked BEFORE preflight so a hit consumes neither a
	// rate-window slot nor budget (it costs the upstream nothing).
	var key string
	if g.respCache != nil {
		key = cacheKey(req)
		if resp, ok := g.respCache.get(key); ok {
			g.publish(event.Spec{
				Subject:       "governor.cache",
				Kind:          event.KindRoutingDecision,
				Actor:         "governor",
				CorrelationID: req.CorrelationID,
				Payload:       map[string]any{"cache": "hit", "task_model": req.Model, "task_type": req.TaskType},
			})
			return resp, nil
		}
	}
	resp, err := g.completeChained(req, func(r llm.CompletionRequest, lastModel bool) (*llm.CompletionResponse, error) {
		chain, err := g.preflightAndRoute(&r)
		if err != nil {
			return nil, err
		}
		return g.runChain(ctx, r, chain, lastModel, func(ctx context.Context, p *ProviderInfo) (*llm.CompletionResponse, error) {
			// A provider returning (nil, nil) violates the contract and would
			// panic every downstream resp.Message deref (and the governor's own
			// usage accounting). Normalize it to an error at the provider
			// boundary — the one choke point every governed call flows through —
			// so callers degrade via their existing err checks instead of
			// crashing (mirrors kernel/agent's loop guard). A nil-returning entry
			// is then treated like a failing one, so the fallback chain proceeds.
			resp, err := p.Provider.Complete(ctx, r)
			if err == nil && resp == nil {
				return nil, fmt.Errorf("governor: provider %s returned a nil response without an error", p.Name)
			}
			return resp, err
		})
	})
	if err == nil && resp != nil && g.respCache != nil {
		g.respCache.put(key, *resp)
	}
	return resp, err
}

// CompleteStream implements llm.StreamingProvider so the GOVERNED provider
// streams token/reasoning deltas to the loop (M1.q.y) instead of collapsing to
// a single response — through the exact same routing, fallback, budget and usage
// path as Complete. Before this, the governor (which every real run goes
// through) only satisfied llm.Provider, so the loop's streaming branch never
// engaged and the Web UI Chat never streamed live with a real provider. A chain
// entry that isn't itself streaming-capable (e.g. the offline mock fallback) is
// called non-streaming and simply yields no deltas; the assembled response still
// flows back unchanged.
func (g *Governor) CompleteStream(ctx context.Context, req llm.CompletionRequest, onChunk func(llm.Chunk) error) (*llm.CompletionResponse, error) {
	// A streaming failure retries / falls back exactly like Complete. If part of
	// the answer was already out, the next attempt first tells the consumer to
	// drop it (Chunk.Restart): losing a connection halfway through an answer
	// must not cost the whole run. Two cases stay terminal: the consumer cannot
	// take text back (WithFinalStream), and the consumer stopped the stream.
	// Attempts and chunks are sequential, so plain variables need no lock.
	final := llm.FinalStream(ctx)
	var out, text bool // something, and answer text, reached the consumer
	var stopped error  // onChunk's own error
	deliver := func(c llm.Chunk) error {
		stopped = onChunk(c)
		return stopped
	}
	wrapped := func(c llm.Chunk) error {
		text = text || !c.IsEmpty()
		out = out || text || c.ReasoningDelta != ""
		return deliver(c)
	}
	return g.completeChained(req, func(r llm.CompletionRequest, lastModel bool) (*llm.CompletionResponse, error) {
		chain, err := g.preflightAndRoute(&r)
		if err != nil {
			return nil, err
		}
		return g.runChain(ctx, r, chain, lastModel, func(ctx context.Context, p *ProviderInfo) (*llm.CompletionResponse, error) {
			if out {
				out, text = false, false
				if err := deliver(llm.Chunk{Restart: true}); err != nil {
					return nil, fmt.Errorf("%w: %w", ErrStreamInterrupted, err)
				}
			}
			if sp, ok := p.Provider.(llm.StreamingProvider); ok {
				resp, err := sp.CompleteStream(ctx, r, wrapped)
				if err != nil && (stopped != nil || final && text) {
					return nil, fmt.Errorf("%w: %w", ErrStreamInterrupted, noAnswer(ctx, err))
				}
				return resp, err
			}
			return p.Provider.Complete(ctx, r)
		})
	})
}
