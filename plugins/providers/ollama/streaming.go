// SPDX-License-Identifier: MIT

package ollama

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/plugins/providers/internal/httpread"
	"github.com/agezt/agezt/plugins/providers/internal/provopts"
	"github.com/agezt/agezt/plugins/providers/internal/retry"
)

// CompleteStream implements llm.StreamingProvider for Ollama.
// Unlike Anthropic / OpenAI / Google, Ollama doesn't use SSE — its
// streaming format is JSON-lines (NDJSON): one complete JSON object
// per `\n`-delimited line, no `data:` prefix, no event tags. The
// final line has `done: true` and carries the usage counters.
//
// Tool calls in Ollama's streaming arrive whole (the entire
// `tool_calls` array in one chunk, same convention as Gemini), so
// we synthesize the full ToolUseStart → ToolInputJSONDelta →
// ToolUseStop lifecycle to keep the chunk contract consistent
// across providers.
func (p *Provider) CompleteStream(ctx context.Context, req llm.CompletionRequest, onChunk func(llm.Chunk) error) (*llm.CompletionResponse, error) {
	endpoint := p.resolveEndpoint()
	if endpoint == "" {
		return nil, ErrNoEndpoint
	}
	if onChunk == nil {
		return nil, errors.New("ollama: CompleteStream requires non-nil onChunk")
	}
	model := req.Model
	if model == "" {
		model = p.Model
	}
	if model == "" {
		return nil, ErrNoModel
	}

	body, err := encodeStreamRequest(model, req.System, req.Messages, req.Tools, req.MaxTokens, req.JSONMode, req.Params, req.ProviderOptions["ollama"])
	if err != nil {
		return nil, fmt.Errorf("ollama: encode request: %w", err)
	}

	// Stream SETUP retries transient failures (connection errors, 429/5xx)
	// before the first frame; mid-stream failures are never replayed (LD-4).
	httpResp, err := retry.DoHTTPStream(ctx, p.HTTP, func() (*http.Request, error) {
		httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
		if err != nil {
			return nil, fmt.Errorf("ollama: build request: %w", err)
		}
		httpReq.Header.Set("Content-Type", "application/json")
		// Ollama doesn't require an Accept header for its NDJSON stream,
		// but setting it makes the protocol intent explicit in logs/proxies.
		httpReq.Header.Set("Accept", "application/x-ndjson")
		return httpReq, nil
	}, httpread.DefaultMaxResponseBytes)
	if err != nil {
		var h *retry.HTTPError
		if errors.As(err, &h) {
			return nil, &APIError{Status: h.StatusCode, Body: h.Body}
		}
		return nil, retry.Unreachable(err)
	}
	defer httpResp.Body.Close()

	return parseStream(httpResp.Body, model, onChunk)
}

// encodeStreamRequest mirrors encodeRequest but flips stream=true.
// Kept separate so the non-streaming wire format stays byte-identical
// to what existing tests verified.
func encodeStreamRequest(model, system string, msgs []llm.Message, tools []toolapi.ToolDef, maxTokens int, jsonMode bool, params llm.Params, extra json.RawMessage) ([]byte, error) {
	out := ollamaRequest{
		Model:  model,
		Stream: true,
	}
	if jsonMode {
		out.Format = "json" // see encodeRequest (M311)
	}
	// Token cap + per-request sampling knobs (M997) — see encodeRequest/buildOptions.
	out.Options = buildOptions(maxTokens, params)
	if system != "" {
		out.Messages = append(out.Messages, ollamaMessage{Role: "system", Content: system})
	}
	for _, m := range msgs {
		om, err := canonicalToOllama(m)
		if err != nil {
			return nil, err
		}
		out.Messages = append(out.Messages, om)
	}
	for _, t := range tools {
		out.Tools = append(out.Tools, ollamaTool{
			Type: "function",
			Function: ollamaToolFunction{
				Name:        t.Name,
				Description: t.Description,
				Parameters:  t.InputSchema,
			},
		})
	}
	body, err := json.Marshal(out)
	if err != nil {
		return nil, err
	}
	return provopts.Merge(body, extra)
}

// ----- NDJSON parsing -----

type streamState struct {
	textParts    strings.Builder
	toolCalls    []llm.ToolCall
	model        string
	doneReason   string
	done         bool
	inputTokens  int
	outputTokens int
}

// parseStream consumes the NDJSON response body line-by-line until
// EOF or a chunk with `done: true`. Empty lines are skipped (some
// proxies introduce them).
func parseStream(body io.Reader, model string, onChunk func(llm.Chunk) error) (*llm.CompletionResponse, error) {
	scanner := bufio.NewScanner(body)
	// Large tool inputs can blow the default 64K line limit, same as
	// the SSE parsers in the other adapters.
	scanner.Buffer(make([]byte, 64*1024), 1024*1024)

	st := &streamState{model: model}
	toolIdx := 0
	seenCalls := make(map[string]bool)

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var frame ollamaResponse
		if err := json.Unmarshal([]byte(line), &frame); err != nil {
			// Same forgiving stance as the other parsers — a single bad
			// frame shouldn't kill the stream.
			continue
		}
		if frame.Error != "" {
			return nil, fmt.Errorf("ollama: %s", frame.Error)
		}
		if frame.Model != "" {
			st.model = frame.Model
		}

		// Text fragment in this chunk's message.
		if frame.Message.Content != "" {
			st.textParts.WriteString(frame.Message.Content)
			if err := onChunk(llm.Chunk{TextDelta: frame.Message.Content}); err != nil {
				return nil, err
			}
		}

		// Tool calls in stream — arrive whole. Synthesize the lifecycle.
		for _, tc := range frame.Message.ToolCalls {
			callID := tc.ID
			if callID == "" {
				callID = "call-" + strconv.Itoa(toolIdx)
			} else {
				// Only explicit IDs identify replays. Identical anonymous calls
				// can represent distinct requests.
				if seenCalls[callID] {
					continue
				}
				seenCalls[callID] = true
			}
			toolIdx++
			args := tc.Function.Arguments
			if len(args) == 0 {
				args = json.RawMessage(`{}`)
			}
			start := &llm.ToolCall{
				ID:    callID,
				Name:  tc.Function.Name,
				Input: args,
			}
			if err := onChunk(llm.Chunk{ToolUseStart: start}); err != nil {
				return nil, err
			}
			if err := onChunk(llm.Chunk{ToolInputJSONDelta: string(args)}); err != nil {
				return nil, err
			}
			if err := onChunk(llm.Chunk{ToolUseStop: callID}); err != nil {
				return nil, err
			}
			st.toolCalls = append(st.toolCalls, llm.ToolCall{
				ID:    callID,
				Name:  tc.Function.Name,
				Input: args,
			})
		}

		if frame.Done {
			st.done = true
			if frame.DoneReason != "" {
				st.doneReason = frame.DoneReason
			}
			if frame.PromptEvalCount > 0 {
				st.inputTokens = frame.PromptEvalCount
			}
			if frame.EvalCount > 0 {
				st.outputTokens = frame.EvalCount
			}
			break
		}
	}
	if err := scanner.Err(); err != nil {
		return nil, retry.BrokeOff(err)
	}
	if !st.done {
		return nil, fmt.Errorf("ollama: %w", retry.ErrCutShort)
	}
	return assembleResponse(st), nil
}

func assembleResponse(st *streamState) *llm.CompletionResponse {
	var stop llm.StopReason
	switch {
	case len(st.toolCalls) > 0:
		stop = llm.StopToolUse
	case st.doneReason == "length":
		stop = llm.StopMaxTokens
	default:
		stop = llm.StopEndTurn
	}
	return &llm.CompletionResponse{
		Message: llm.Message{
			Role:      llm.RoleAssistant,
			Content:   st.textParts.String(),
			ToolCalls: st.toolCalls,
		},
		StopReason: stop,
		Usage: llm.Usage{
			InputTokens:  st.inputTokens,
			OutputTokens: st.outputTokens,
			Model:        st.model,
		},
	}
}
