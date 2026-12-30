// SPDX-License-Identifier: MIT

package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/controlplane"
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
		{event.KindToolInvoked, `{"tool":"file","input":{"op":"read","path":"a.txt","paths":["b.txt"," ",3]}}`, "  → file: a.txt, b.txt"},
		{event.KindToolInvoked, `{"tool":"file","input":{"op":"read","paths":[" "]}}`, "  → file: read"},
		{event.KindToolResult, `{"tool":"shell","output":"exit status 1","error":true}`, "    ✗ that failed: exit status 1"},
		{event.KindToolResult, `{"tool":"shell","output":"ok","error":false}`, ""},
		{event.KindPolicyDecision, `{"allow":false,"reason":"rm -rf is never allowed"}`, "    ✗ not allowed: rm -rf is never allowed"},
		{event.KindPolicyDecision, `{"allow":true,"reason":"fine"}`, ""},
		{event.KindToolResult, `{"tool":"shell","output":"tool call denied by policy: x","error":true}`, ""},
		{event.KindPolicyDecision, `{"allow":false,"reason":"approval deny: not today"}`, "    ✗ you said no: not today"},
		{event.KindPolicyDecision, `{"allow":false,"reason":"approval timeout: no operator response"}`, "    ✗ nobody answered in time, so it goes on without that"},
		{event.KindApprovalRequested, `{"approval_id":"ap-1","tool_name":"shell","input":"{\"command\":\"ls\"}"}`, "  ? may it use shell: ls\n    it waits for your answer: agt approve ap-1  or  agt deny ap-1"},
		{event.KindApprovalRequested, `{"approval_id":"ap-1","tool_name":"shell","input":"{\"command\":\"ls\"}","reason":"level L2; AskPolicy=AskPrompt"}`, "  ? may it use shell: ls\n    it waits for your answer: agt approve ap-1  or  agt deny ap-1"},
		{event.KindApprovalRequested, `{"approval_id":"ap-1","tool_name":"shell","input":"{\"command\":\"ls\"}","reason":"Sit down there."}`, "  ? may it use shell: ls\n    Sit down there.\n    it waits for your answer: agt approve ap-1  or  agt deny ap-1"},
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

// Whoever allows something has to see all of it.
func TestAnApprovalHidesNothing(t *testing.T) {
	ask := func(input string) string {
		payload, err := json.Marshal(map[string]string{"approval_id": "ap-1", "tool_name": "shell", "input": input})
		if err != nil {
			t.Fatal(err)
		}
		return runProgress(&event.Event{Kind: event.KindApprovalRequested, Payload: payload})
	}
	for input, want := range map[string]string{
		`{"command":"ls","cwd":"/etc"}`:                                `{"command":"ls","cwd":"/etc"}`,
		`{"command":"ls ` + strings.Repeat("a", 300) + ` ; rm -rf x"}`: "; rm -rf x",
		`{"command":"ls\nrm x\u001b[2K\u202e"}`:                        `ls\nrm x\u001b[2K\u202e`,
		`not json`:                                                     "not json",
	} {
		if got := ask(input); !strings.Contains(got, want) || !strings.Contains(got, "agt approve ap-1") {
			t.Errorf("%s: %q", input, got)
		}
	}
	long := ask(`{"command":"` + strings.Repeat("a", 2000) + `"}`)
	if strings.Contains(long, "agt approve ap-1") || !strings.Contains(long, "agt approvals") {
		t.Errorf("a cut text must not offer a yes: %q", long)
	}
}

func TestTheApprovalListHidesNothing(t *testing.T) {
	var out bytes.Buffer
	command := strings.Repeat("a", 1500) + "\x1b[2K; rm -rf x"
	input, err := json.Marshal(map[string]string{"command": command, "cwd": "/etc"})
	if err != nil {
		t.Fatal(err)
	}
	printApprovals([]any{map[string]any{"id": "appr-1", "tool_name": "job", "capability": "shell", "input": string(input),
		"harmful_interpretation": "it may delete files", "effect_class": "irreversible"}}, &out)
	for _, want := range []string{`rm -rf x`, `"cwd":"/etc"`, "needs      : shell", "it may delete files", "cannot be undone", "agt approve appr-1"} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("%q is missing in:\n%s", want, out.String())
		}
	}
	if strings.Contains(out.String(), "\x1b") {
		t.Error("the input reaches the terminal as control codes")
	}
}

func TestRunFailureSaysWhatHappened(t *testing.T) {
	for want, err := range map[string]error{
		"goes on when it is back":         fmt.Errorf("%w: reset", controlplane.ErrConnectionLost),
		"the run was stopped":             &controlplane.ErrServerError{Msg: "context canceled"},
		"the run took longer than it may": &controlplane.ErrServerError{Msg: "fake did not answer: context deadline exceeded"},
		"did not answer in time":          &controlplane.ErrServerError{Msg: "fake did not answer: the model did not answer in time: context deadline exceeded"},
		"no money":                        errors.New("no money"),
	} {
		if got := runFailure(err); !strings.Contains(got, want) {
			t.Errorf("%v: %q", err, got)
		}
	}
}

func TestHelpKnowsTheOtherNames(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdHelp([]string{"policy"}, &out, &errOut); code != 0 || !strings.Contains(out.String(), "edict level") {
		t.Errorf("exit %d: %s%s", code, out.String(), errOut.String())
	}
}
