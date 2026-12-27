// SPDX-License-Identifier: MIT

package openairesponses

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// answer plays OpenAI and keeps the last request.
func answer(t *testing.T, status int, body string) (last *http.Request, sent *map[string]any, calls *int) {
	t.Helper()
	last, sent, calls = new(http.Request), &map[string]any{}, new(int)
	before := httpClientFor
	httpClientFor = func(time.Duration) *http.Client {
		return &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
			*calls++
			*last = *r
			if r.Body != nil {
				_ = json.NewDecoder(r.Body).Decode(sent)
			}
			return &http.Response{StatusCode: status, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(body)), Request: r}, nil
		})}
	}
	t.Cleanup(func() { httpClientFor = before })
	return last, sent, calls
}

func TestARequestOfAnOfficialSignInCarriesNothingOfTheCodexCLI(t *testing.T) {
	last, sent, _ := answer(t, 200, `data: {"type":"response.output_item.done","item":{"type":"message","role":"assistant","content":[{"type":"output_text","text":"hi"}]}}

data: {"type":"response.completed","response":{"status":"completed","usage":{"input_tokens":11,"output_tokens":7,"input_tokens_details":{"cached_tokens":5}}}}

`)
	p := New("chatgpt", "gpt-x", staticToken)
	p.Official, p.BaseURL = true, BaseURL(true)
	warm := 0.4
	resp, err := p.Complete(context.Background(), llm.CompletionRequest{
		System:          "be brief",
		Messages:        []llm.Message{{Role: llm.RoleUser, Content: "what is this?", Images: []string{"data:image/png;base64,AA=="}}},
		Params:          llm.Params{Temperature: &warm, TopP: &warm},
		MaxTokens:       50,
		ProviderOptions: map[string]json.RawMessage{"openai": json.RawMessage(`{"user":"someone","store":true,"stream":false,"parallel_tool_calls":false}`)},
	})
	if err != nil {
		t.Fatal(err)
	}
	if resp.Message.Content != "hi" || resp.Usage.CachedInputTokens != 5 {
		t.Errorf("answer %q, usage %+v", resp.Message.Content, resp.Usage)
	}
	if last.URL.String() != "https://api.openai.com/v1/responses" || last.Header.Get("Authorization") != "Bearer at-1" {
		t.Errorf("sent to %s", last.URL)
	}
	for _, name := range []string{"chatgpt-account-id", "OpenAI-Beta", "originator", "session_id", "version"} {
		if last.Header.Get(name) != "" {
			t.Errorf("header %s is sent", name)
		}
	}
	body := *sent
	// The instructions come first in the input: there, and not in a field of their own, they
	// and the tools before them can be read from the prompt cache.
	input, _ := json.Marshal(body["input"].([]any)[0])
	if want := `{"content":[{"text":"be brief","type":"input_text"}],"role":"developer","type":"message"}`; string(input) != want || body["instructions"] != nil {
		t.Errorf("the input begins with %s, instructions %v", input, body["instructions"])
	}
	if body["store"] != false || body["stream"] != true || body["parallel_tool_calls"] != false {
		t.Errorf("body: %v", body)
	}
	for _, name := range refused {
		if _, there := body[name]; there {
			t.Errorf("%s is sent, and OpenAI refuses the request for it", name)
		}
	}
	raw, _ := json.Marshal(body["input"])
	if !strings.Contains(string(raw), `"image_url":"data:image/png;base64,AA=="`) || !strings.Contains(string(raw), "what is this?") {
		t.Errorf("the picture is not sent: %s", raw)
	}
}

func TestTheModelsOfAnOfficialSignInAreAskedWithoutTheCodexCLI(t *testing.T) {
	last, _, _ := answer(t, 200, `{"models":[{"slug":"gpt-x","visibility":"list"}]}`)
	models, err := ListModels(context.Background(), BaseURL(true), staticToken)
	if err != nil || len(models) != 1 {
		t.Fatalf("%v, %v", models, err)
	}
	if last.URL.String() != "https://api.openai.com/v1/models" || last.Header.Get("originator") != "" || last.Header.Get("chatgpt-account-id") != "" {
		t.Errorf("asked %s with %v", last.URL, last.Header)
	}
}

// The limit of a plan ends in hours: asking again and again helps nobody, and keeps the
// next model of the chain waiting.
func TestTheLimitOfAPlanIsNotTriedAgain(t *testing.T) {
	_, _, calls := answer(t, 429, `{"error":{"code":"subscription_sharing_usage_limit_exceeded","message":"limit"}}`)
	p := New("chatgpt", "gpt-x", staticToken)
	p.Official, p.BaseURL = true, BaseURL(true)
	_, err := p.Complete(context.Background(), llm.CompletionRequest{Messages: []llm.Message{{Role: llm.RoleUser, Content: "hi"}}})
	if err == nil || *calls != 1 || !strings.Contains(err.Error(), "https://chatgpt.com/settings/usage") {
		t.Errorf("%d calls: %v", *calls, err)
	}
}

// What is written is handed on while it is written, and adds up to the answer.
func TestTheAnswerFlowsWhileItIsWritten(t *testing.T) {
	answer(t, 200, `data: {"type":"response.output_text.delta","delta":"Let me "}

data: {"type":"response.output_text.delta","delta":"look."}

data: {"type":"response.output_item.done","item":{"type":"message","role":"assistant","content":[{"type":"output_text","text":"Let me look."}]}}

data: {"type":"response.output_item.added","item":{"type":"function_call","call_id":"c1","name":"browser_read","arguments":""}}

data: {"type":"response.function_call_arguments.delta","delta":"{\"url\":"}

data: {"type":"response.function_call_arguments.delta","delta":"\"x\"}"}

data: {"type":"response.output_item.done","item":{"type":"function_call","call_id":"c1","name":"browser_read","arguments":"{\"url\":\"x\"}"}}

data: {"type":"response.completed","response":{"status":"completed"}}

`)
	p := New("chatgpt", "gpt-x", staticToken)
	p.Official, p.BaseURL = true, BaseURL(true)
	req := llm.CompletionRequest{Messages: []llm.Message{{Role: llm.RoleUser, Content: "hi"}}, Tools: []toolapi.ToolDef{{Name: "browser.read"}}}
	var got []string
	resp, err := p.CompleteStream(context.Background(), req, func(c llm.Chunk) error {
		switch {
		case c.ToolUseStart != nil:
			got = append(got, "start "+c.ToolUseStart.ID+" "+c.ToolUseStart.Name)
		case c.ToolUseStop != "":
			got = append(got, "stop "+c.ToolUseStop)
		default:
			got = append(got, c.TextDelta+c.ToolInputJSONDelta)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"Let me ", "look.", "start c1 browser.read", `{"url":`, `"x"}`, "stop c1"}
	if !slices.Equal(got, want) {
		t.Errorf("handed on %q, want %q", got, want)
	}
	if resp.Message.Content != "Let me look." || len(resp.Message.ToolCalls) != 1 || resp.Message.ToolCalls[0].Name != "browser.read" {
		t.Errorf("answer: %+v", resp.Message)
	}
	enough := errors.New("enough")
	if _, err := p.CompleteStream(context.Background(), req, func(llm.Chunk) error { return enough }); !errors.Is(err, enough) {
		t.Errorf("a reader that stops: %v", err)
	}
}
