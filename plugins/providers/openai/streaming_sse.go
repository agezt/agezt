// SPDX-License-Identifier: MIT

package openai

// OpenAI streaming SSE parser: parseStream + dispatchSSEFrame +
// assembleResponse. Carved out of streaming.go during the Day 148 god-file
// split so the entry file can focus on CompleteStream + request encoding.
// Public API unchanged.

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"strconv"
	"strings"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/plugins/providers/internal/retry"
)

func parseStream(body io.Reader, onChunk func(llm.Chunk) error) (*llm.CompletionResponse, error) {
	scanner := bufio.NewScanner(body)
	// Tool input JSON can be large; bump from default 64K to 1MB.
	scanner.Buffer(make([]byte, 64*1024), 1024*1024)

	st := &streamState{tools: map[int]*openTool{}}

	for scanner.Scan() {
		line := scanner.Text()
		if line == "" || !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "" {
			continue
		}
		if data == "[DONE]" {
			if err := stopTools(st, onChunk); err != nil {
				return nil, err
			}
			return assembleResponse(st), nil
		}
		if err := dispatchSSEFrame(data, st, onChunk); err != nil {
			return nil, err
		}
	}
	if err := scanner.Err(); err != nil {
		return nil, retry.BrokeOff(err)
	}
	// Some compatible servers leave out [DONE]; a finish reason is as good. With
	// neither, the connection was lost and this is not the whole answer.
	if st.finishReason == "" {
		return nil, fmt.Errorf("openai: %w", retry.ErrCutShort)
	}
	// A compatible server may start another call after an early finish.
	if err := stopTools(st, onChunk); err != nil {
		return nil, err
	}
	return assembleResponse(st), nil
}

// dispatchSSEFrame parses one JSON chunk and updates state.
func dispatchSSEFrame(data string, st *streamState, onChunk func(llm.Chunk) error) error {
	var f struct {
		Model   string `json:"model"`
		Choices []struct {
			Index int `json:"index"`
			Delta struct {
				Role             string `json:"role"`
				Content          string `json:"content"`
				ReasoningContent string `json:"reasoning_content"` // DeepSeek-R1 (M317)
				Reasoning        string `json:"reasoning"`         // other compat gateways
				ToolCalls        []struct {
					Index    int    `json:"index"`
					ID       string `json:"id"`
					Type     string `json:"type"`
					Function struct {
						Name      string `json:"name"`
						Arguments string `json:"arguments"`
					} `json:"function"`
				} `json:"tool_calls"`
			} `json:"delta"`
			FinishReason string `json:"finish_reason"`
		} `json:"choices"`
		Usage *struct {
			PromptTokens        int `json:"prompt_tokens"`
			CompletionTokens    int `json:"completion_tokens"`
			PromptTokensDetails struct {
				CachedTokens int `json:"cached_tokens"`
			} `json:"prompt_tokens_details"`
			// DeepSeek's spelling of the cache-read count (M887); see oaResponse.
			PromptCacheHitTokens int `json:"prompt_cache_hit_tokens"`
		} `json:"usage"`
		Error json.RawMessage `json:"error"`
	}
	if err := json.Unmarshal([]byte(data), &f); err != nil {
		// Don't fail the whole stream on one unparseable frame —
		// OpenAI proxies (and some openai-compatible vendors) have
		// been seen to inject keepalive comments as malformed JSON.
		return nil
	}
	// A gateway that has already answered 200 reports a failure in the stream.
	if len(f.Error) > 0 && string(f.Error) != "null" {
		return fmt.Errorf("openai: stream error: %s", f.Error)
	}
	if f.Model != "" {
		st.model = f.Model
	}
	if f.Usage != nil {
		st.inputTokens = f.Usage.PromptTokens
		st.outputTokens = f.Usage.CompletionTokens
		st.cachedTokens = cachedInputTokens(f.Usage.PromptTokensDetails.CachedTokens, f.Usage.PromptCacheHitTokens)
	}

	if len(f.Choices) == 0 {
		return nil
	}
	choice := f.Choices[0]
	if choice.FinishReason != "" {
		st.finishReason = choice.FinishReason
	}

	// Reasoning delta (M317): DeepSeek-R1 streams its chain of thought in a
	// separate reasoning_content field before the answer tokens.
	if rd := choice.Delta.ReasoningContent; rd != "" {
		st.reasoningParts.WriteString(rd)
		if err := onChunk(llm.Chunk{ReasoningDelta: rd}); err != nil {
			return err
		}
	} else if rd := choice.Delta.Reasoning; rd != "" {
		st.reasoningParts.WriteString(rd)
		if err := onChunk(llm.Chunk{ReasoningDelta: rd}); err != nil {
			return err
		}
	}

	if choice.Delta.Content != "" {
		st.textParts.WriteString(choice.Delta.Content)
		if err := onChunk(llm.Chunk{TextDelta: choice.Delta.Content}); err != nil {
			return err
		}
	}

	for _, tcd := range choice.Delta.ToolCalls {
		idx := tcd.Index
		tool, exists := st.tools[idx]
		if !exists {
			tool = &openTool{}
			st.tools[idx] = tool
			st.toolOrder = append(st.toolOrder, idx)
		}
		// Some compatible servers send a finish reason more than once, so text can
		// still follow one. A call it has closed is whole: nothing is added to it.
		if tool.closed {
			continue
		}
		// Some compatible servers send arguments before the name. Keep
		// those fragments local until we can announce the call.
		if tool.id == "" && tcd.ID != "" {
			tool.id = tcd.ID
		}
		if tool.name == "" {
			if tcd.Function.Name == "" {
				tool.argsBuf.WriteString(tcd.Function.Arguments)
				continue
			}
			tool.name = tcd.Function.Name
			// Emit ToolUseStart only once per index, on the first
			// chunk where we know the name.
			start := &llm.ToolCall{
				ID:    tool.id,
				Name:  tool.name,
				Input: json.RawMessage(`{}`),
			}
			if start.ID == "" {
				// Some openai-compatible vendors omit the id; synthesize
				// a deterministic one so the loop's tool-result message
				// can still reference it.
				start.ID = "call-" + strconv.Itoa(idx)
				tool.id = start.ID
			}
			if err := onChunk(llm.Chunk{ToolUseStart: start}); err != nil {
				return err
			}
			if tool.argsBuf.Len() > 0 {
				if err := onChunk(llm.Chunk{ToolInputJSONDelta: tool.argsBuf.String()}); err != nil {
					return err
				}
			}
		}
		if tcd.Function.Arguments != "" {
			tool.argsBuf.WriteString(tcd.Function.Arguments)
			if err := onChunk(llm.Chunk{ToolInputJSONDelta: tcd.Function.Arguments}); err != nil {
				return err
			}
		}
	}

	// Tool stop signal: emit a ToolUseStop for each open tool once
	// finish_reason arrives. OpenAI doesn't have an explicit
	// per-tool-stop frame; we synthesize on the terminal frame so
	// callers get a clean lifecycle.
	if choice.FinishReason != "" {
		return stopTools(st, onChunk)
	}
	return nil
}

// stopTools closes each announced call once. Buffered arguments may still
// receive their name after an early finish, before we emit ToolUseStart.
func stopTools(st *streamState, onChunk func(llm.Chunk) error) error {
	for _, idx := range st.toolOrder {
		tool := st.tools[idx]
		if tool.closed || tool.name == "" {
			continue
		}
		tool.closed = true
		id := tool.id
		if id == "" {
			id = "call-" + strconv.Itoa(idx)
		}
		if err := onChunk(llm.Chunk{ToolUseStop: id}); err != nil {
			return err
		}
	}
	return nil
}

// assembleResponse converts the accumulated streamState into the same
// CompletionResponse shape Complete returns.
func assembleResponse(st *streamState) *llm.CompletionResponse {
	stop := llm.StopEndTurn
	switch st.finishReason {
	case "stop":
		stop = llm.StopEndTurn
	case "tool_calls", "function_call":
		stop = llm.StopToolUse
	case "length":
		stop = llm.StopMaxTokens
	}

	var toolCalls []llm.ToolCall
	for _, idx := range st.toolOrder {
		tool := st.tools[idx]
		args := strings.TrimSpace(tool.argsBuf.String())
		if args == "" {
			args = "{}"
		}
		id := tool.id
		if id == "" {
			id = "call-" + strconv.Itoa(idx)
		}
		toolCalls = append(toolCalls, llm.ToolCall{
			ID:    id,
			Name:  tool.name,
			Input: json.RawMessage(args),
		})
	}
	if len(toolCalls) > 0 && stop == llm.StopEndTurn {
		// finish_reason is sometimes absent on openai-compatible
		// servers when tool calls are emitted (same quirk Complete
		// works around).
		stop = llm.StopToolUse
	}

	return &llm.CompletionResponse{
		ReasoningContent: st.reasoningParts.String(), // M317
		Message: llm.Message{
			Role:      llm.RoleAssistant,
			Content:   st.textParts.String(),
			ToolCalls: toolCalls,
		},
		StopReason: stop,
		Usage: llm.Usage{
			InputTokens:       st.inputTokens,
			CachedInputTokens: st.cachedTokens, // M887: cache hits price at the cache-read rate
			OutputTokens:      st.outputTokens,
			Model:             st.model,
		},
	}
}
