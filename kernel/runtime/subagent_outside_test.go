// SPDX-License-Identifier: MIT

package runtime_test

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/runtime"
	"github.com/agezt/agezt/plugins/providers/mock"
)

// pageTool stands for a tool whose results are read under the name it is given.
type pageTool struct{ name string }

func (p pageTool) Definition() toolapi.ToolDef {
	return toolapi.ToolDef{Name: p.name, Description: "reads", InputSchema: json.RawMessage(`{"type":"object"}`)}
}

func (pageTool) Invoke(context.Context, json.RawMessage) (toolapi.Result, error) {
	return toolapi.Result{Output: "some text"}, nil
}

// readingChild lets a sub-agent call one tool before it answers, and records what the lead
// got back from it.
type readingChild struct {
	mu    sync.Mutex
	tool  string
	async bool
	got   string
}

func (*readingChild) Name() string { return "reading-child" }

func (p *readingChild) Complete(_ context.Context, req llm.CompletionRequest) (*llm.CompletionResponse, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	last := lastToolMessage(req)
	r := mock.FinalText("done")
	switch child := strings.Contains(req.System, "focused sub-agent"); {
	case child && last == "":
		r = testToolUse("c1", p.tool, map[string]any{})
	case child:
	case last == "":
		r = testToolUse("a1", "delegate", map[string]any{"task": "t1", "async": p.async})
	case spawnIDRe.MatchString(last):
		r = testToolUse("a2", "delegate_await", map[string]any{"spawn_id": spawnIDRe.FindStringSubmatch(last)[1]})
	default:
		p.got = last
	}
	return &r, nil
}

// nestingTool runs another tool of the kernel, as a workflow does.
type nestingTool struct{ k **runtime.Kernel }

func (nestingTool) Definition() toolapi.ToolDef {
	return toolapi.ToolDef{Name: "outer", Capability: toolapi.ToolCapability{Name: "memory"}, Description: "runs", InputSchema: json.RawMessage(`{"type":"object"}`)}
}

func (n nestingTool) Invoke(ctx context.Context, _ json.RawMessage) (toolapi.Result, error) {
	return (*n.k).RunTool(ctx, "nested", "n1", "http", json.RawMessage(`{}`))
}

func TestWhatAToolReadsThroughAnotherIsTextFromOutside(t *testing.T) {
	var k *runtime.Kernel
	prov := mock.New(testToolUse("a1", "outer", map[string]any{}), mock.FinalText("done"))
	k, err := runtime.Open(runtime.Config{BaseDir: t.TempDir(), Provider: prov,
		Tools: map[string]toolapi.Tool{"outer": nestingTool{&k}, "http": pageTool{"http"}}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { k.Close() })
	_, corr, err := runForTest(k, context.Background(), "go")
	if err != nil || !k.Journal().ReadOutside(corr) {
		t.Errorf("not marked, %v", err)
	}
}

func TestAnswerOfAHelperThatReadAPageIsTextFromOutside(t *testing.T) {
	for _, tc := range []struct {
		tool    string
		async   bool
		outside bool
	}{{"http", false, true}, {"http", true, true}, {"file", false, false}, {"file", true, false}} {
		prov := &readingChild{tool: tc.tool, async: tc.async}
		k, err := runtime.Open(runtime.Config{
			BaseDir: t.TempDir(), Provider: prov, SubAgentTool: true, SubAgentMaxDepth: 1,
			Tools: map[string]toolapi.Tool{tc.tool: pageTool{tc.tool}},
		})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { k.Close() })
		_, corr, err := runForTest(k, context.Background(), "ask the helper")
		if err != nil {
			t.Fatal(err)
		}
		if marked := strings.HasPrefix(prov.got, "UNTRUSTED OBSERVATION"); marked != tc.outside || k.Journal().ReadOutside(corr) != tc.outside || !strings.Contains(prov.got, "done") {
			t.Errorf("%+v: the lead got %q", tc, prov.got)
		}
	}
}
