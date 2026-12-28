// SPDX-License-Identifier: MIT

package agent_test

import (
	"context"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/modules/runs/agent"
	"github.com/agezt/agezt/plugins/providers/mock"
)

func cutOff(resp llm.CompletionResponse) llm.CompletionResponse {
	resp.StopReason = llm.StopMaxTokens
	return resp
}

func TestRun_AReplyThatReachedTheLengthLimitGoesOn(t *testing.T) {
	call := testToolUse("c1", "dump", map[string]any{})
	for name, c := range map[string]struct {
		replies []llm.CompletionResponse
		limit   int
		want    string
	}{
		"the answer is put together":   {[]llm.CompletionResponse{cutOff(mock.FinalText("one, ")), cutOff(mock.FinalText("two, ")), mock.FinalText("three")}, 0, "one, two, three"},
		"half a call does not run":     {[]llm.CompletionResponse{cutOff(call), mock.FinalText("done")}, 0, "done"},
		"words before a tool are gone": {[]llm.CompletionResponse{cutOff(mock.FinalText("I will look")), call, mock.FinalText("done")}, 0, "done"},
		"only thoughts":                {[]llm.CompletionResponse{cutOff(mock.FinalText("")), mock.FinalText("done")}, 0, "done"},
		"the caller set the limit":     {[]llm.CompletionResponse{cutOff(mock.FinalText("one, "))}, 10, "one, "},
		"it ends some time": {[]llm.CompletionResponse{
			cutOff(mock.FinalText("a")), cutOff(mock.FinalText("a")), cutOff(mock.FinalText("a")), cutOff(mock.FinalText("a")), cutOff(mock.FinalText("a")),
		}, 0, "aaaaa"},
	} {
		b, _ := newTestBus(t)
		got, err := agent.Run(context.Background(), agent.LoopConfig{
			Provider: mock.New(c.replies...), Bus: b, Actor: "agent-1", CorrelationID: "corr-cut", MaxTokens: c.limit,
			Tools: map[string]toolapi.Tool{"dump": bigTool{out: "x"}},
		}, "count")
		if err != nil || got != c.want {
			t.Errorf("%s: %q, %v", name, got, err)
		}
	}
}
