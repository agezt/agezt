// SPDX-License-Identifier: MIT

package providers

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"time"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

type ObservationPageInput struct {
	Limit   *float64 `json:"limit,omitempty"`
	SinceMS float64  `json:"since_ms,omitempty"`
}

type ObservationLogInput struct {
	ObservationPageInput
	Cursor    any  `json:"cursor,omitempty"`
	Fallbacks bool `json:"fallbacks,omitempty"`
}

type ObservationStatsInput struct {
	SinceMS float64 `json:"since_ms,omitempty"`
}

// The provider log's contract names every field the page reads: the page size
// and the window are numbers, the cursor is the text the journal encodes it
// as, and the fallback flag is a boolean.
var providerLogSchema = json.RawMessage(`{"type":"object","additionalProperties":true,"properties":{"cursor":{"type":"string"},"fallbacks":{"type":"boolean"},"limit":{"type":"number"},"since_ms":{"type":"number"}}}`)

func observationWindow(since float64) ObservationInput {
	var window, cutoff int64
	if since > 0 && !math.IsNaN(since) && !math.IsInf(since, 0) {
		if since >= float64(math.MaxInt64) {
			window = math.MaxInt64
		} else {
			window = int64(since)
		}
		if now := time.Now().UnixMilli(); window < now {
			cutoff = now - window
		}
	}
	return ObservationInput{WindowMS: window, CutoffMS: cutoff}
}

func observationPage(in ObservationPageInput) ObservationInput {
	bounded := observationWindow(in.SinceMS)
	bounded.Limit = 20
	if in.Limit != nil {
		bounded.Limit = int(*in.Limit)
	}
	if bounded.Limit < 1 {
		bounded.Limit = 1
	}
	if bounded.Limit > 1000 {
		bounded.Limit = 1000
	}
	return bounded
}

func ObservationOperations(provider func(context.Context) *Observations) ([]app.Operation, error) {
	if provider == nil {
		return nil, errors.New("provider observation service provider required")
	}
	log, err := app.NewOperation(opapi.Spec{Name: opapi.ProviderLog, ReadOnly: true, Authz: opapi.OwnTenant, Tenancy: opapi.CallerTenant, AllowUnknownInput: true, InputSchema: providerLogSchema}, func(ctx context.Context, in ObservationLogInput) (ObservationLogOutput, error) {
		bounded := observationPage(in.ObservationPageInput)
		bounded.Cursor, bounded.FallbacksOnly = in.Cursor, in.Fallbacks
		return provider(ctx).Log(bounded)
	})
	if err != nil {
		return nil, err
	}
	stats, err := app.NewOperation(opapi.Spec{Name: opapi.ProviderStats, ReadOnly: true, Authz: opapi.OwnTenant, Tenancy: opapi.CallerTenant, AllowUnknownInput: true}, func(ctx context.Context, in ObservationStatsInput) (ObservationStatsOutput, error) {
		return provider(ctx).Stats(observationWindow(in.SinceMS))
	})
	if err != nil {
		return nil, err
	}
	rejections, err := app.NewOperation(opapi.Spec{Name: opapi.ProviderRejections, ReadOnly: true, Authz: opapi.OwnTenant, Tenancy: opapi.CallerTenant, AllowUnknownInput: true}, func(ctx context.Context, in ObservationPageInput) (ObservationRejectionsOutput, error) {
		return provider(ctx).Rejections(observationPage(in))
	})
	if err != nil {
		return nil, err
	}
	return []app.Operation{log, stats, rejections}, nil
}
