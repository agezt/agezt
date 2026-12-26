// SPDX-License-Identifier: MIT

package notify

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/eventapi"
	"github.com/agezt/agezt/kernel/contract/toolapi"
)

type journal struct{ specs []eventapi.Spec }

func (j *journal) Publish(s eventapi.Spec) error { j.specs = append(j.specs, s); return nil }

// What an agent has to say reaches the owner without a chat, and when no chat takes it.
func TestWithoutAChatTheConsoleShowsTheMessage(t *testing.T) {
	ctx := toolapi.WithAgent(context.Background(), "guardian-stuck")
	in := json.RawMessage(`{"text":"A run burns money","severity":"warning"}`)
	j := &journal{}
	tool := New()
	tool.BindConsole(j)
	res, err := tool.Invoke(ctx, in)
	if err != nil || res.IsError || len(j.specs) != 1 {
		t.Fatalf("%+v %v %d", res, err, len(j.specs))
	}
	p, _ := j.specs[0].Payload.(map[string]any)
	if j.specs[0].Kind != "briefing.sent" || p["disposition"] != "alert" || p["body"] != "A run burns money" || p["source"] != "guardian-stuck" {
		t.Errorf("%+v", j.specs[0])
	}

	if res, _ = tool.Invoke(ctx, json.RawMessage(`{"text":"half way"}`)); len(j.specs) != 1 || !strings.Contains(res.Output, "Nothing was sent") {
		t.Errorf("progress without a chat: %+v %d", res, len(j.specs))
	}

	tool.Bind(func(context.Context, string, string, string) error { return errors.New("offline") }, map[string][]string{"telegram": {"1"}})
	if res, _ = tool.Invoke(ctx, in); res.IsError || len(j.specs) != 2 || !strings.Contains(res.Output, "offline") {
		t.Errorf("a failed chat: %+v %d", res, len(j.specs))
	}
	tool.Bind(func(context.Context, string, string, string) error { return nil }, map[string][]string{"telegram": {"1"}})
	if res, _ = tool.Invoke(ctx, in); res.IsError || len(j.specs) != 2 {
		t.Errorf("a chat that took it: %+v %d", res, len(j.specs))
	}
}
