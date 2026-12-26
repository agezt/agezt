// SPDX-License-Identifier: MIT

package openai

// Provenance: OpenAI provider: Provider type + Complete (the entry point) + endpoint
//             resolution + auth + retry. The oa* wire types and helpers live in
//             openai_dialect.go; encodeRequest/decodeResponse live in
//             openai_wire.go. Day-211 god-file split. Public API unchanged.

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/platform/netout"
	"github.com/agezt/agezt/plugins/providers/internal/httpread"
	"github.com/agezt/agezt/plugins/providers/internal/retry"
	"github.com/agezt/agezt/plugins/providers/internal/toolname"
)

const (
	// DefaultEndpoint is the real OpenAI Chat Completions URL.
	DefaultEndpoint = "https://api.openai.com/v1/chat/completions"
	// DefaultTimeout caps a single HTTP request.
	DefaultTimeout = 5 * time.Minute
)

// Provider is the in-process OpenAI Chat Completions Provider.
type Provider struct {
	APIKey string
	// Endpoint is the full Chat Completions URL. If empty, BaseURL is
	// used (appending /chat/completions or /v1/chat/completions as
	// appropriate); if both are empty, DefaultEndpoint.
	Endpoint string
	// BaseURL lets the catalog/compat layer pass a bare provider URL
	// (e.g. "https://api.groq.com/openai/v1") and have this Provider
	// derive the right Chat Completions path. Ignored when Endpoint
	// is set.
	BaseURL string
	Model   string
	HTTP    *http.Client

	// AuthHeader is the HTTP header carrying the credential. Defaults
	// to "Authorization". Azure OpenAI uses "api-key" and no scheme
	// prefix (see AuthScheme).
	AuthHeader string
	// AuthScheme is the prefix prepended to APIKey in the auth
	// header. Defaults to "Bearer " (note trailing space). Set to ""
	// for raw-value headers like Azure's api-key.
	AuthScheme string
}

// New constructs a Provider with sensible defaults.
func New(apiKey string) *Provider {
	return &Provider{
		APIKey:   apiKey,
		Endpoint: DefaultEndpoint,
		HTTP:     netout.OperatorClient(DefaultTimeout),
	}
}

// resolveEndpoint returns the URL to POST to, derived in this order:
//
//  1. explicit p.Endpoint
//  2. p.BaseURL + suffix
//     - if BaseURL already ends with "/v1" (or contains "/v1/"), append "/chat/completions"
//     - otherwise append "/v1/chat/completions"
//  3. DefaultEndpoint
//
// models.dev publishes openai-compatible providers with `api` set to
// the *full v1 root* (e.g. "https://api.groq.com/openai/v1"), so the
// /v1-already-present check is the common path.
func (p *Provider) resolveEndpoint() string {
	if p.Endpoint != "" {
		return p.Endpoint
	}
	if p.BaseURL != "" {
		base := strings.TrimRight(p.BaseURL, "/")
		if strings.HasSuffix(base, "/v1") || strings.Contains(base, "/v1/") {
			return base + "/chat/completions"
		}
		return base + "/v1/chat/completions"
	}
	return DefaultEndpoint
}

// Name implements llm.Provider.
func (p *Provider) Name() string { return "openai" }

// ErrNoAPIKey is returned by Complete when APIKey is empty.
var ErrNoAPIKey = errors.New("openai: API key not set")

// ErrNoModel is returned when a completion request carries no model and the
// provider has none set. The daemon ships with no default model (owner rule), so
// the model must come from the request (AGEZT_MODEL / routing / a fallback chain).
var ErrNoModel = errors.New("openai: no model specified (set CompletionRequest.Model, AGEZT_MODEL, or a routing/fallback chain)")

// APIError is returned for non-2xx responses; it carries the upstream
// status and body so callers (and the journal) can record the failure.
type APIError struct {
	Status int
	Body   string
}

func (e *APIError) Error() string {
	return retry.Explain(e.Status, e.Body)
}

// HTTPStatus tells the governor what kind of failure this is.
func (e *APIError) HTTPStatus() int { return e.Status }

// Complete implements llm.Provider. It honors ctx for HTTP
// cancellation (which is how the agent loop reacts to `agt halt`).
func (p *Provider) Complete(ctx context.Context, req llm.CompletionRequest) (*llm.CompletionResponse, error) {
	if p.APIKey == "" {
		return nil, ErrNoAPIKey
	}
	model := req.Model
	if model == "" {
		model = p.Model
	}
	if model == "" {
		return nil, ErrNoModel
	}

	body, err := encodeRequest(model, req.System, req.Messages, req.Tools, req.MaxTokens, req.JSONMode, req.Params, req.ProviderOptions["openai"])
	if err != nil {
		return nil, fmt.Errorf("openai: encode request: %w", err)
	}

	endpoint := p.resolveEndpoint()
	authHeader := p.AuthHeader
	if authHeader == "" {
		authHeader = "Authorization"
	}
	authScheme := p.AuthScheme
	if authScheme == "" && p.AuthHeader == "" {
		authScheme = "Bearer "
	}

	client := p.HTTP
	if client == nil {
		client = netout.OperatorClient(0)
	}

	// Retry logic with exponential backoff for transient errors (429, 5xx)
	var respBytes []byte
	httpErr := retry.Do(ctx, retry.DefaultConfig, func() error {
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
		if err != nil {
			return err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set(authHeader, authScheme+p.APIKey)

		httpResp, err := client.Do(req)
		if err != nil {
			return &retry.TransientError{Err: err}
		}
		defer httpResp.Body.Close()

		respBytes, err = httpread.All(httpResp.Body, httpread.DefaultMaxResponseBytes)
		if err != nil {
			return fmt.Errorf("openai: read body: %w", err)
		}
		if httpResp.StatusCode/100 != 2 {
			return retry.NewHTTPError(httpResp, string(respBytes))
		}
		return nil
	})
	if httpErr != nil {
		if h, ok := httpErr.(*retry.HTTPError); ok {
			return nil, &APIError{Status: h.StatusCode, Body: h.Body}
		}
		return nil, httpErr
	}
	resp, err := decodeResponse(respBytes)
	if err != nil {
		return nil, err
	}
	toolname.RestoreCalls(resp, toolname.Reverse(req.Tools))
	return resp, nil
}
