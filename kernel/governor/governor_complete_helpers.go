// SPDX-License-Identifier: MIT

package governor

// Provenance: governor_complete_helpers.go: preflightAndRoute + runChain + openChain
//             + ProviderHealth + callWithRetry + isTransient split off from
//             governor_complete.go during the Day 211 god-file refactor (#141).
//             Public API unchanged.

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"net/http"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/event"
)

func (g *Governor) preflightAndRoute(req *llm.CompletionRequest) ([]*ProviderInfo, error) {
	if err := g.runPreflight(req); err != nil {
		return nil, err
	}

	chain := g.routeChain(*req)
	if len(chain) == 0 {
		return nil, errors.New("no model provider is set up: run `agt quickstart`, or add one in the console under Models & Keys")
	}

	// Initial routing decision (first pick). task_type is included
	// so operators using `agt pulse --kind routing.decision` can see
	// which task-type overrides actually fired.
	g.publish(event.Spec{
		Subject:       "governor.route",
		Kind:          event.KindRoutingDecision,
		Actor:         "governor",
		CorrelationID: req.CorrelationID,
		Payload: map[string]any{
			"primary":    chain[0].Name,
			"chain":      providerNames(chain),
			"task_model": req.Model,
			"task_type":  req.TaskType,
		},
	})

	return chain, nil
}

// runChain executes req against the routed provider chain, recording usage on
// the first success and falling back on retryable errors. callOne performs the
// actual provider call for one chain entry — Complete passes the non-streaming
// call, CompleteStream the streaming one — so routing, fallback and usage
// accounting are identical for both.
func (g *Governor) runChain(ctx context.Context, req llm.CompletionRequest, chain []*ProviderInfo, lastModel bool, callOne func(context.Context, *ProviderInfo) (*llm.CompletionResponse, error)) (*llm.CompletionResponse, error) {
	// Skip providers whose circuit breaker is open, UNLESS that would skip the
	// whole chain — then try them all rather than hard-fail (a possibly-recovered
	// provider beats a guaranteed outage). M997.
	chain = g.openChain(chain)
	tried := make([]string, 0, len(chain))
	var lastErr error
	for i, p := range chain {
		tried = append(tried, p.Name)
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		resp, err := g.callWithRetry(ctx, req, p, lastModel && i == len(chain)-1, callOne)
		if err == nil {
			g.recordUsage(p, req, resp)
			if g.breaker != nil && g.breaker.success(p.Name) {
				g.publish(event.Spec{
					Subject:       "governor.breaker_closed",
					Kind:          event.KindProviderBreakerClosed,
					Actor:         "governor",
					CorrelationID: req.CorrelationID,
					Payload:       map[string]any{"provider": p.Name},
				})
			}
			return resp, nil
		}
		lastErr = err
		if !shouldFallback(err) {
			// Don't try further providers when the user cancelled or the
			// budget is exhausted. Such errors are not the provider's fault,
			// so they don't count against its circuit breaker.
			return nil, err
		}
		// A genuine provider failure that triggers fall-back counts toward the
		// breaker tripping this provider out of the chain.
		if g.breaker != nil && g.breaker.failure(p.Name) {
			g.publish(event.Spec{
				Subject:       "governor.breaker_open",
				Kind:          event.KindProviderBreakerOpen,
				Actor:         "governor",
				CorrelationID: req.CorrelationID,
				Payload:       map[string]any{"provider": p.Name, "reason": err.Error()},
			})
		}
		// Fall back to next in chain.
		if i+1 < len(chain) {
			g.publish(event.Spec{
				Subject:       "governor.fallback",
				Kind:          event.KindProviderFallback,
				Actor:         "governor",
				CorrelationID: req.CorrelationID,
				Payload: map[string]any{
					"failed": p.Name,
					"next":   chain[i+1].Name,
					"reason": err.Error(),
				},
			})
		}
	}
	return nil, &ErrNoProviders{Tried: tried, Last: lastErr}
}

// openChain filters out providers whose circuit breaker is currently open. If
// that would empty the chain (every provider is tripped), it returns the
// original chain so the Governor still attempts a (possibly recovered) provider
// rather than hard-failing. M997.
func (g *Governor) openChain(chain []*ProviderInfo) []*ProviderInfo {
	if g.breaker == nil || !g.breaker.enabled() {
		return chain
	}
	allowed := make([]*ProviderInfo, 0, len(chain))
	for _, p := range chain {
		if g.breaker.allow(p.Name) {
			allowed = append(allowed, p)
		}
	}
	if len(allowed) == 0 {
		return chain
	}
	return allowed
}

// ProviderHealth returns the circuit-breaker state ("closed"/"open"/
// "half-open"/"disabled") for each registered provider, for diagnostics and the
// Models/health surface (M997).
func (g *Governor) ProviderHealth() map[string]string {
	out := map[string]string{}
	if g.breaker == nil {
		return out
	}
	for _, p := range g.cfg.Registry.All() {
		out[p.Name] = g.breaker.state(p.Name)
	}
	return out
}

// callWithRetry invokes one chain entry, retrying IN PLACE with exponential
// backoff + jitter on transient errors (M882) before the caller falls back to
// the next provider. Terminal errors (cancel, budget, stream-interrupted) and
// non-transient provider errors (auth, invalid request) return immediately —
// retrying those wastes time at best and duplicates output at worst. A provider
// that did not answer has already cost its whole timeout, so it is asked again
// (once) only when it is the last resort: no provider or model comes after it.
func (g *Governor) callWithRetry(ctx context.Context, req llm.CompletionRequest, p *ProviderInfo, last bool, callOne func(context.Context, *ProviderInfo) (*llm.CompletionResponse, error)) (*llm.CompletionResponse, error) {
	retries := g.cfg.ProviderRetries
	if retries == 0 {
		retries = DefaultProviderRetries
	}
	if retries < 0 {
		retries = 0
	}
	base := g.cfg.RetryBaseDelay
	if base <= 0 {
		base = DefaultRetryBaseDelay
	}
	// An adapter repeats a refused request itself. Those retries are reported like
	// the ones below and not repeated at once: that made twelve requests out of four
	// and kept a backup model waiting. Only when nothing comes after this provider is
	// there one more round, after a pause worth the name.
	exhausted := false
	calling := llm.WithRetryNotice(ctx, func(r llm.Retry) {
		exhausted = r.Attempt >= r.Of
		g.publishRetry(req, p.Name, r)
	})
	for attempt := 0; ; attempt++ {
		exhausted = false
		resp, err := callOne(calling, p)
		if err == nil {
			return resp, nil
		}
		err = noAnswer(ctx, err)
		if attempt >= retries || !shouldFallback(err) || !isTransient(err) {
			return nil, err
		}
		if (exhausted || errors.Is(err, llm.ErrNoAnswer)) && (!last || attempt > 0) {
			return nil, err
		}
		delay := base << attempt // 0.5s, 1s, 2s, …
		if exhausted {
			delay = 20 * base // 10s
		}
		if delay >= 4 {
			delay += time.Duration(rand.Int64N(int64(delay) / 4)) // +0–25% jitter
		}
		g.publishRetry(req, p.Name, llm.Retry{Attempt: attempt + 1, Of: retries, Delay: delay, Err: err})
		t := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			t.Stop()
			return nil, ctx.Err()
		case <-t.C:
		}
	}
}

func (g *Governor) publishRetry(req llm.CompletionRequest, provider string, r llm.Retry) {
	reason := ""
	if r.Err != nil {
		reason = r.Err.Error()
	}
	g.publish(event.Spec{
		Subject:       "governor.retry",
		Kind:          event.KindProviderRetry,
		Actor:         "governor",
		CorrelationID: req.CorrelationID,
		Payload: map[string]any{
			"provider": provider,
			"attempt":  r.Attempt,
			"of":       r.Of,
			"delay_ms": r.Delay.Milliseconds(),
			"reason":   reason,
		},
	})
}

// noAnswer turns a provider's timeout into llm.ErrNoAnswer. net/http reports a
// client timeout as context.DeadlineExceeded, which is also how the run's own
// deadline looks; only ctx tells them apart. Taken for the latter, a silent
// provider ended the run with no retry and no fallback.
func noAnswer(ctx context.Context, err error) error {
	if err == nil || ctx.Err() != nil || !errors.Is(err, context.DeadlineExceeded) {
		return err
	}
	return fmt.Errorf("%w: %v", llm.ErrNoAnswer, err)
}

// isTransient reports whether a provider error looks like a passing condition
// worth retrying on the SAME provider: rate limiting, upstream overload/5xx,
// or a network blip. An adapter's error that knows its HTTP status is judged by
// it; the text of any other is searched for conservative markers. An
// unrecognised error falls back to the next provider immediately.
//
// "connection refused" is deliberately NOT a marker: a refused dial can only
// happen inside client.Do, which every provider adapter already retries with
// backoff (plugins/providers/internal/retry, TransientError). Retrying it here
// too multiplied the attempts (governor × adapter) and delayed the fallback a
// dead endpoint needs. Reset/EOF stay: they can also strike while a response
// body or stream is read, outside the adapter's retry.
func isTransient(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, llm.ErrNoAnswer) {
		return true
	}
	var refused interface{ HTTPStatus() int }
	if errors.As(err, &refused) {
		status := refused.HTTPStatus()
		return status == http.StatusTooManyRequests || status == http.StatusRequestTimeout || status >= 500
	}
	msg := strings.ToLower(err.Error())
	for _, marker := range []string{
		"429", "rate limit", "rate_limit", "too many requests",
		"overloaded", "overloaded_error", "529",
		"500", "502", "503", "504",
		"internal server error", "bad gateway", "service unavailable", "gateway timeout",
		"timeout", "timed out", "deadline exceeded",
		"connection reset", "broken pipe",
		"unexpected eof", "eof",
		"temporarily unavailable", "try again",
	} {
		if strings.Contains(msg, marker) {
			return true
		}
	}
	return false
}
