// SPDX-License-Identifier: MIT

package reasoning

import (
	"context"
	"errors"
	"strings"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"testing"
)

func TestParseVerdict(t *testing.T) {
	cases := []struct {
		in       string
		verdict  string
		reasonHy string // substring expected in reason
	}{
		{"PASS: looks good", "pass", "looks good"},
		{"FAIL: missing edge case", "fail", "missing edge case"},
		{"pass", "pass", ""},
		{"## PASS\nclean", "pass", "clean"},
		{"The answer is wrong", "fail", "wrong"},
	}
	for _, c := range cases {
		v, r := parseVerdict(c.in)
		if v != c.verdict {
			t.Errorf("parseVerdict(%q) verdict=%q want %q", c.in, v, c.verdict)
		}
		if c.reasonHy != "" && !strings.Contains(strings.ToLower(r), c.reasonHy) {
			t.Errorf("parseVerdict(%q) reason=%q want substring %q", c.in, r, c.reasonHy)
		}
	}
}

func TestParseRoleBriefs(t *testing.T) {
	briefs := parseRoleBriefs("THINKER: plan it\nmore plan\nWORKER: build it\nVERIFIER: check it")
	if briefs[conductorRoleThinker] != "plan it\nmore plan" {
		t.Errorf("thinker brief = %q", briefs[conductorRoleThinker])
	}
	if briefs[conductorRoleWorker] != "build it" || briefs[conductorRoleVerifier] != "check it" {
		t.Errorf("briefs = %v", briefs)
	}
	if len(parseRoleBriefs("no labels here")) != 0 {
		t.Error("unlabelled plan should yield no briefs")
	}
}

func TestExtractRunnableCode(t *testing.T) {
	lang, code, ok := extractRunnableCode("here:\n```python\nprint(1)\n```\ndone")
	if !ok || lang != "python" || code != "print(1)" {
		t.Errorf("got (%q,%q,%v)", lang, code, ok)
	}
	if _, _, ok := extractRunnableCode("```text\nhello\n```"); ok {
		t.Error("non-runnable language should not match")
	}
	if _, _, ok := extractRunnableCode("no fence at all"); ok {
		t.Error("no code block should not match")
	}
	// js/ts aliases normalise.
	if l, _, ok := extractRunnableCode("```js\nconsole.log(1)\n```"); !ok || l != "javascript" {
		t.Errorf("js alias → %q ok=%v", l, ok)
	}
	if l, _, ok := extractRunnableCode("```ts\nlet x=1\n```"); !ok || l != "typescript" {
		t.Errorf("ts alias → %q ok=%v", l, ok)
	}
}

func TestConductorVerifyFailsWhenCodeDidNotRun(t *testing.T) {
	criticAsked := 0
	s := New(Dependencies{
		CodeExecAvailable: func() bool { return true },
		RunCode: func(context.Context, string, string, string, string, string) (toolapi.Result, bool, error) {
			return toolapi.Result{}, false, nil
		},
		// The critic would PASS. A code block that never ran must still be a
		// failure: the execution IS the evidence, and there is none. The critic
		// is not asked, because a question about code nobody ran is not a
		// question for the critic — it is a question for the verdict.
		Complete: func(context.Context, string, string, llm.CompletionRequest) (*llm.CompletionResponse, error) {
			criticAsked++
			return &llm.CompletionResponse{Message: llm.Message{Content: "PASS\nThe snippet looks fine."}}, nil
		},
	})
	step := s.conductorVerify(context.Background(), "corr", 1, "model", "", "task", "```python\nprint(1)\n```")
	if step.Verdict != "fail" || step.Exec == nil || step.Exec.Ran || step.Exec.OK {
		t.Fatalf("step = %+v", step)
	}
	if !strings.Contains(step.Reason, "did not run") {
		t.Fatalf("reason = %q, want the refusal to name that the code did not run", step.Reason)
	}
	if criticAsked != 0 {
		t.Fatalf("the critic was asked %d times, want 0", criticAsked)
	}
}

func TestConductorCritiqueFailsClosedOnProviderError(t *testing.T) {
	s := New(Dependencies{Complete: func(context.Context, string, string, llm.CompletionRequest) (*llm.CompletionResponse, error) {
		return nil, errors.New("provider unavailable")
	}})
	verdict, reason := s.conductorCritique(context.Background(), "corr", "model", "", "task", "answer")
	if verdict != "fail" || !strings.Contains(reason, "provider unavailable") {
		t.Fatalf("verdict=%q reason=%q", verdict, reason)
	}
}

func TestConductorVerifyRequiresCritiqueAfterCleanExecution(t *testing.T) {
	s := New(Dependencies{
		CodeExecAvailable: func() bool { return true },
		RunCode: func(context.Context, string, string, string, string, string) (toolapi.Result, bool, error) {
			return toolapi.Result{}, true, nil
		},
		Complete: func(context.Context, string, string, llm.CompletionRequest) (*llm.CompletionResponse, error) {
			return &llm.CompletionResponse{Message: llm.Message{Content: "FAIL\nThe snippet is unrelated to the task."}}, nil
		},
	})
	step := s.conductorVerify(context.Background(), "corr", 1, "model", "", "solve the task", "```python\nprint(1)\n```")
	if step.Verdict != "fail" || step.Exec == nil || !step.Exec.OK {
		t.Fatalf("step = %+v", step)
	}
}
