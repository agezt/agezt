// SPDX-License-Identifier: MIT

package openairesponses

// Provenance: OpenAI Responses provider: Provider type + Complete + send + client +
//             request-build helpers + wire types. Code extracted from
//             openairesponses.go during the Day-124 god-file split. Public API
//             unchanged.

import (
	"context"
	"crypto/rand"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/netguard"
	"github.com/agezt/agezt/plugins/providers/internal/provopts"
	"github.com/agezt/agezt/plugins/providers/internal/retry"
	"github.com/agezt/agezt/plugins/providers/internal/toolname"
)

//go:embed instructions.md
var codexInstructions string

const (
	// DefaultBaseURL is the backend of the Codex CLI, for a login taken over from it.
	DefaultBaseURL = "https://chatgpt.com/backend-api/codex"
	// officialBaseURL answers a sign-in to AGEZT itself.
	officialBaseURL = "https://api.openai.com/v1"
	betaHeader      = "responses=experimental"
	originator      = "codex_cli_rs"
)

// httpClientFor builds the HTTP client. Defaults to an SSRF-guarded client
// (the backend is public); tests override it to reach an httptest server.
var httpClientFor = func(timeout time.Duration) *http.Client {
	return netguard.New().HTTPClient(timeout)
}

// BaseURL is the address that answers one of the two kinds of login.
func BaseURL(official bool) string {
	if official {
		return officialBaseURL
	}
	return DefaultBaseURL
}

// TokenFunc returns a valid access token + ChatGPT account id; force requests a
// refresh (used after a 401). Backed by chatgptauth.Manager in production.
type TokenFunc func(ctx context.Context, force bool) (access, accountID string, err error)

// Provider implements llm.Provider over the ChatGPT Responses backend.
type Provider struct {
	ID      string
	Model   string
	BaseURL string
	Token   TokenFunc
	// Official: the person signed in to AGEZT itself. The request then carries nothing of
	// the Codex CLI, neither its headers nor its system prompt.
	Official        bool
	ReasoningEffort string // "" omits the reasoning field; default "medium"
	// Instructions holds each model's own base_instructions, as served by
	// /models (see ListModels). The backend ships a distinct system prompt per
	// model; the vendored instructions.md is only the fallback for models
	// discovery didn't cover. Set at construction; never mutated after.
	Instructions map[string]string
	newSession   func() string
}

// New builds a provider with id (catalog name), default model, and a token source.
func New(id, model string, token TokenFunc) *Provider {
	return &Provider{ID: id, Model: model, BaseURL: DefaultBaseURL, Token: token, ReasoningEffort: "medium"}
}

func (p *Provider) Name() string { return p.ID }

func (p *Provider) base() string {
	if p.BaseURL != "" {
		return strings.TrimRight(p.BaseURL, "/")
	}
	return DefaultBaseURL
}

func (p *Provider) session() string {
	if p.newSession != nil {
		return p.newSession()
	}
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// Complete sends one request, retrying once after a forced token refresh on 401.
func (p *Provider) Complete(ctx context.Context, req llm.CompletionRequest) (*llm.CompletionResponse, error) {
	return p.CompleteStream(ctx, req, func(llm.Chunk) error { return nil })
}

// CompleteStream is Complete, with the answer handed on while it is written.
func (p *Provider) CompleteStream(ctx context.Context, req llm.CompletionRequest, onChunk func(llm.Chunk) error) (*llm.CompletionResponse, error) {
	if p.Token == nil {
		return nil, fmt.Errorf("openairesponses: no token source")
	}
	model := req.Model
	if model == "" {
		model = p.Model
	}
	if model == "" {
		return nil, fmt.Errorf("openairesponses: no model")
	}
	body, err := p.buildBody(req, model)
	if err != nil {
		return nil, err
	}

	resp, err := p.send(ctx, body, false)
	var refusal *retry.HTTPError
	if errors.As(err, &refusal) && refusal.StatusCode == http.StatusUnauthorized {
		// Reactive refresh-and-retry once.
		resp, err = p.send(ctx, body, true)
	}
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	names := toolname.Reverse(req.Tools)
	out, err := parseSSE(resp.Body, func(c llm.Chunk) error {
		if c.ToolUseStart != nil && names[c.ToolUseStart.Name] != "" {
			c.ToolUseStart.Name = names[c.ToolUseStart.Name]
		}
		return onChunk(c)
	})
	if err != nil {
		return nil, err
	}
	// The model calls tools by their wire name; map them back so the call routes
	// to the real tool.
	toolname.RestoreCalls(out, names)
	return out, nil
}

// send performs one POST, returning the raw body bytes + status. When force, it
// asks the token source to refresh first.
func (p *Provider) send(ctx context.Context, body []byte, force bool) (*http.Response, error) {
	// Transient failures (connection errors, 429/5xx) retry via the shared
	// transport (LD-4). The forced token refresh applies to the FIRST attempt
	// only — later attempts reuse the freshly cached token instead of hammering
	// the OAuth endpoint once per backoff round.
	first := true
	return retry.DoHTTPStream(ctx, p.client(), func() (*http.Request, error) {
		access, accountID, err := p.Token(ctx, force && first)
		first = false
		if err != nil {
			return nil, err
		}
		httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, p.base()+"/responses", strings.NewReader(string(body)))
		if err != nil {
			return nil, err
		}
		httpReq.Header.Set("Authorization", "Bearer "+access)
		if !p.Official {
			if accountID != "" {
				httpReq.Header.Set("chatgpt-account-id", accountID)
			}
			httpReq.Header.Set("OpenAI-Beta", betaHeader)
			httpReq.Header.Set("originator", originator)
			httpReq.Header.Set("session_id", p.session())
		}
		httpReq.Header.Set("Content-Type", "application/json")
		httpReq.Header.Set("Accept", "text/event-stream")
		return httpReq, nil
	}, 16<<20)
}

func (p *Provider) client() *http.Client {
	return httpClientFor(120 * time.Second)
}

// --- request translation ---

type toolDef struct {
	Type        string          `json:"type"`
	Name        string          `json:"name"`
	Description string          `json:"description,omitempty"`
	Parameters  json.RawMessage `json:"parameters,omitempty"`
	Strict      bool            `json:"strict"`
}

type reasoningField struct {
	Effort string `json:"effort"`
}

type reqBody struct {
	Model             string          `json:"model"`
	Instructions      string          `json:"instructions,omitempty"`
	Input             []any           `json:"input"`
	Tools             []toolDef       `json:"tools,omitempty"`
	ToolChoice        string          `json:"tool_choice,omitempty"`
	ParallelToolCalls bool            `json:"parallel_tool_calls"`
	Reasoning         *reasoningField `json:"reasoning,omitempty"`
	Store             bool            `json:"store"`
	Stream            bool            `json:"stream"`
	// Per-request sampling knobs (M997). The Responses API accepts top-level
	// temperature/top_p; the other llm.Params knobs (top_k, seed, stop,
	// penalties) are not part of the Responses request shape, so they are
	// omitted. Nil-able so an unset Params leaves the body unchanged.
	Temperature *float64 `json:"temperature,omitempty"`
	TopP        *float64 `json:"top_p,omitempty"`
}

// instructionsFor returns the model's own base_instructions when discovery
// supplied them, else the vendored Codex prompt.
func (p *Provider) instructionsFor(model string) string {
	if s := strings.TrimSpace(p.Instructions[model]); s != "" {
		return s
	}
	return codexInstructions
}

func (p *Provider) buildBody(req llm.CompletionRequest, model string) ([]byte, error) {
	instructions := strings.TrimSpace(req.System)
	if !p.Official {
		instructions = strings.TrimSpace(p.instructionsFor(model) + "\n\n" + instructions)
	}
	fwd, _ := toolname.Maps(req.Tools)
	b := reqBody{
		Model:        model,
		Instructions: instructions,
		Input:        toInput(req.Messages, fwd),
		Tools:        toTools(req.Tools, fwd),
		Store:        false,
		Stream:       true,
	}
	if p.Official && instructions != "" {
		// From GPT-6.2 on OpenAI appends `instructions` after the input, where they are
		// never read from the prompt cache. As the first message they can be. OpenAI gives
		// each request on a plan a cache key of its own whatever is asked for, so hits are
		// a matter of luck there.
		b.Instructions = ""
		b.Input = append([]any{map[string]any{
			"type": "message", "role": "developer",
			"content": []any{map[string]any{"type": "input_text", "text": instructions}},
		}}, b.Input...)
	}
	if len(b.Tools) > 0 {
		b.ToolChoice = "auto"
	}
	// Reasoning effort: a per-request Params.ReasoningEffort (M997) overrides the
	// construction-time default; otherwise the provider's configured effort stands.
	effort := p.ReasoningEffort
	if e := provopts.NormalizeEffort(req.Params.ReasoningEffort); e != "" {
		effort = e
	}
	if effort != "" {
		b.Reasoning = &reasoningField{Effort: effort}
	}
	// Sampling knobs the Responses API supports (temperature/top_p only).
	if !req.Params.IsZero() {
		b.Temperature = req.Params.Temperature
		b.TopP = req.Params.TopP
	}
	body, err := json.Marshal(b)
	if err != nil {
		return nil, err
	}
	if body, err = provopts.Merge(body, req.ProviderOptions["openai"]); err != nil || !p.Official {
		return body, err
	}
	return withoutRefused(body)
}

// refused are the fields for which a request that uses a ChatGPT plan is turned down.
var refused = []string{
	"background", "conversation", "max_output_tokens", "max_tool_calls", "metadata", "moderation", "multi_agent",
	"previous_response_id", "programmatic_tool_calling", "prompt", "prompt_cache_retention", "safety_identifier", "temperature", "top_logprobs",
	"top_p", "truncation", "user",
}

// withoutRefused drops them, whoever set them: an agent with a temperature of its own must
// not fail because of it.
func withoutRefused(body []byte) ([]byte, error) {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(body, &fields); err != nil {
		return nil, err
	}
	for _, name := range refused {
		delete(fields, name)
	}
	fields["store"], fields["stream"] = json.RawMessage("false"), json.RawMessage("true")
	return json.Marshal(fields)
}
