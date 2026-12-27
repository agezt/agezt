// SPDX-License-Identifier: MIT

package openairesponses

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/plugins/providers/internal/retry"
)

func TestOpenAIResponsesCoverageBasicProviderBranches(t *testing.T) {
	p := New("chatgpt", "gpt-5-codex", staticToken)
	if p.Name() != "chatgpt" {
		t.Fatalf("Name = %q", p.Name())
	}
	p.BaseURL = "https://example.com/base/"
	if got := p.base(); got != "https://example.com/base" {
		t.Fatalf("base trim = %q", got)
	}
	p.BaseURL = ""
	if got := p.base(); got != DefaultBaseURL {
		t.Fatalf("base default = %q", got)
	}
	p.newSession = func() string { return "fixed-session" }
	if got := p.session(); got != "fixed-session" {
		t.Fatalf("session override = %q", got)
	}

	if _, err := (&Provider{}).Complete(context.Background(), llm.CompletionRequest{Model: "m"}); err == nil || !strings.Contains(err.Error(), "no token") {
		t.Fatalf("missing token error = %v", err)
	}
	if _, err := (&Provider{Token: staticToken}).Complete(context.Background(), llm.CompletionRequest{}); err == nil || !strings.Contains(err.Error(), "no model") {
		t.Fatalf("missing model error = %v", err)
	}
}

func TestOpenAIResponsesCoverageSendTokenErrorAndNoAccountHeader(t *testing.T) {
	p := New("chatgpt", "m", func(context.Context, bool) (string, string, error) {
		return "", "", errors.New("token unavailable")
	})
	if _, err := p.send(context.Background(), []byte(`{}`), true); err == nil || !strings.Contains(err.Error(), "token unavailable") {
		t.Fatalf("send token error = %v", err)
	}

	withLoopbackClient(t)
	var accountHeader string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		accountHeader = r.Header.Get("chatgpt-account-id")
		_, _ = w.Write([]byte("ok"))
	}))
	defer srv.Close()
	p = New("chatgpt", "m", func(context.Context, bool) (string, string, error) { return "access", "", nil })
	p.BaseURL = srv.URL
	resp, err := p.send(context.Background(), []byte(`{}`), false)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if accountHeader != "" {
		t.Fatalf("empty account id should omit header, got %q", accountHeader)
	}
}

func TestOpenAIResponsesCoverageToInputAllRoles(t *testing.T) {
	items := toInput([]llm.Message{
		{Role: llm.RoleSystem, Content: "system note"},
		{Role: llm.RoleUser, Content: "hello"},
		{Role: llm.RoleAssistant, Content: "assistant text", ToolCalls: []llm.ToolCall{{ID: "call-1", Name: "lookup", Input: json.RawMessage(`{"q":"x"}`)}}},
		{Role: llm.RoleAssistant, ToolCalls: []llm.ToolCall{{ID: "call-empty", Name: "noop"}}},
		{Role: llm.RoleTool, ToolCallID: "call-1", Content: "tool output"},
	}, nil)
	b, _ := json.Marshal(items)
	text := string(b)
	for _, want := range []string{"developer", "input_text", "output_text", "function_call", "lookup", `\"q\":\"x\"`, "call-empty", "{}", "function_call_output", "tool output"} {
		if !strings.Contains(text, want) {
			t.Fatalf("toInput missing %q in %s", want, text)
		}
	}
}

func TestOpenAIResponsesCoverageBuildBodyOptionsAndTools(t *testing.T) {
	temp := 0.25
	topP := 0.75
	p := New("chatgpt", "default", staticToken)
	p.ReasoningEffort = ""
	body, err := p.buildBody(llm.CompletionRequest{
		Messages: []llm.Message{{Role: llm.RoleUser, Content: "hi"}},
		Tools:    []toolapi.ToolDef{{Name: "plain_tool"}},
		Params:   llm.Params{Temperature: &temp, TopP: &topP, ReasoningEffort: "high"},
		ProviderOptions: map[string]json.RawMessage{
			"openai": json.RawMessage(`{"metadata":{"source":"test"}}`),
		},
	}, "model-x")
	if err != nil {
		t.Fatalf("buildBody: %v", err)
	}
	var got map[string]any
	if err := json.Unmarshal(body, &got); err != nil {
		t.Fatalf("body json: %v\n%s", err, body)
	}
	if got["tool_choice"] != "auto" || got["temperature"] != temp || got["top_p"] != topP {
		t.Fatalf("body knobs = %s", body)
	}
	if got["metadata"] == nil {
		t.Fatalf("provider options were not merged: %s", body)
	}
	reasoning, _ := got["reasoning"].(map[string]any)
	if reasoning["effort"] != "high" {
		t.Fatalf("reasoning = %#v", reasoning)
	}
	tools, _ := got["tools"].([]any)
	if len(tools) != 1 || !strings.Contains(string(body), `"parameters":{"type":"object"}`) {
		t.Fatalf("default tool parameters missing: %s", body)
	}
}

func TestOpenAIResponsesCoverageParseSSEFallbacksAndErrors(t *testing.T) {
	fallback := []byte("data: {\"type\":\"response.completed\",\"response\":{\"usage\":{\"input_tokens\":3,\"output_tokens\":4,\"cached_input_tokens\":1},\"output\":[{\"type\":\"message\",\"role\":\"assistant\",\"content\":[{\"type\":\"text\",\"text\":\"fallback text\"}]}]}}\n\n")
	resp, err := parseSSE(bytes.NewReader(fallback), func(llm.Chunk) error { return nil })
	if err != nil {
		t.Fatalf("parse fallback: %v", err)
	}
	if resp.Message.Content != "fallback text" || resp.Usage.CachedInputTokens != 1 {
		t.Fatalf("fallback response = %+v", resp)
	}

	deltaOnly := []byte("data: {\"type\":\"response.output_text.delta\",\"delta\":\"hello\"}\n\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\" world\"}\n\ndata: {\"type\":\"response.completed\",\"response\":{}}\n\n")
	resp, err = parseSSE(bytes.NewReader(deltaOnly), func(llm.Chunk) error { return nil })
	if err != nil || resp.Message.Content != "hello world" {
		t.Fatalf("delta parse resp=%+v err=%v", resp, err)
	}

	// Without its closing event the answer is not whole.
	cut := []byte("data: {\"type\":\"response.output_text.delta\",\"delta\":\"hel\"}\n\n")
	if resp, err := parseSSE(bytes.NewReader(cut), func(llm.Chunk) error { return nil }); !errors.Is(err, retry.ErrCutShort) {
		t.Fatalf("cut stream resp=%+v err=%v, want ErrCutShort", resp, err)
	}
	// The length limit is an end, not a lost connection.
	limit := []byte("data: {\"type\":\"response.output_text.delta\",\"delta\":\"long\"}\n\ndata: {\"type\":\"response.incomplete\",\"response\":{\"incomplete_details\":{\"reason\":\"max_output_tokens\"}}}\n\n")
	resp, err = parseSSE(bytes.NewReader(limit), func(llm.Chunk) error { return nil })
	if err != nil || resp.Message.Content != "long" || resp.StopReason != llm.StopMaxTokens {
		t.Fatalf("length-limited resp=%+v err=%v", resp, err)
	}

	failed := []byte("data: {\"type\":\"response.failed\",\"response\":{\"error\":{\"message\":\"bad things\"}}}\n\n")
	if _, err := parseSSE(bytes.NewReader(failed), func(llm.Chunk) error { return nil }); err == nil || !strings.Contains(err.Error(), "bad things") {
		t.Fatalf("failed SSE error = %v", err)
	}
	errorEvent := sseEvent{Error: json.RawMessage(`{"message":"event failed"}`)}
	if got := sseError(errorEvent); got != "event failed" {
		t.Fatalf("sseError event = %q", got)
	}
	if got := sseError(sseEvent{}); got != "response failed" {
		t.Fatalf("sseError default = %q", got)
	}
}
