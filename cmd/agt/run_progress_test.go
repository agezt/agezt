// SPDX-License-Identifier: MIT

package main

import (
	"encoding/json"
	"testing"

	"github.com/agezt/agezt/kernel/event"
)

func TestRunProgressSaysWhatTheAgentDoes(t *testing.T) {
	for _, c := range []struct {
		kind    event.Kind
		payload string
		want    string
	}{
		{event.KindToolInvoked, `{"tool":"shell","input":{"command":"go test ./...\n echo done"}}`, "  → shell: go test ./... echo done"},
		{event.KindToolInvoked, `{"tool":"clock","input":{}}`, "  → clock"},
		{event.KindToolResult, `{"tool":"shell","output":"exit status 1","error":true}`, "    ✗ that failed: exit status 1"},
		{event.KindToolResult, `{"tool":"shell","output":"ok","error":false}`, ""},
		{event.KindPolicyDecision, `{"allow":false,"reason":"rm -rf is never allowed"}`, "    ✗ not allowed: rm -rf is never allowed"},
		{event.KindPolicyDecision, `{"allow":true,"reason":"fine"}`, ""},
		{event.KindToolResult, `{"tool":"shell","output":"tool call denied by policy: x","error":true}`, ""},
		{event.KindPolicyDecision, `{"allow":false,"reason":"approval deny: not today"}`, "    ✗ you said no: not today"},
		{event.KindPolicyDecision, `{"allow":false,"reason":"approval timeout: no operator response"}`, "    ✗ nobody answered in time, so it goes on without that"},
		{event.KindApprovalRequested, `{"approval_id":"ap-1","tool_name":"shell","input":"{\"command\":\"ls\"}"}`, "  ? may it use shell: ls\n    it waits for your answer: agt approve ap-1  or  agt deny ap-1"},
		{event.KindAgentRetry, `{"reason":"timeout"}`, "  … it tries again: timeout"},
		{event.KindLLMRequest, `{}`, ""},
		{event.KindBudgetConsumed, `{}`, ""},
		// A page or a model must not control the terminal.
		{event.KindToolInvoked, `{"tool":"http","input":{"url":"\u001b[2Jhttps://x.test\u0007"}}`, "  → http: [2Jhttps://x.test"},
	} {
		if got := runProgress(&event.Event{Kind: c.kind, Payload: json.RawMessage(c.payload)}); got != c.want {
			t.Errorf("%s %s: got %q, want %q", c.kind, c.payload, got, c.want)
		}
	}
}

func TestSuggestCommandsPutsTheNearestFirst(t *testing.T) {
	for typo, want := range map[string]string{"statsu": "status", "shedule": "schedule", "jurnal": "journal", "rusn": "runs", "sched": "schedule"} {
		if got := suggestCommands(typo); len(got) == 0 || got[0] != want {
			t.Errorf("%s: %v, want %s first", typo, got, want)
		}
	}
	if got := suggestCommands("foo"); len(got) != 0 {
		t.Errorf("foo has no near command, got %v", got)
	}
}
