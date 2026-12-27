// SPDX-License-Identifier: MIT

package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"testing"

	"github.com/agezt/agezt/kernel/contract/toolapi"
)

type namedTool string

func (t namedTool) Invoke(context.Context, json.RawMessage) (toolapi.Result, error) {
	return toolapi.Result{}, nil
}

func (t namedTool) Definition() toolapi.ToolDef {
	return toolapi.ToolDef{Name: string(t), Description: "d", InputSchema: json.RawMessage(`{"type":"object"}`)}
}

// A provider reads the start of a request from its cache only while it is the same as
// the last one, and the tools are at the start.
func TestToolDefsComeInTheSameOrderEveryRun(t *testing.T) {
	tools := map[string]toolapi.Tool{}
	for i := range 30 {
		name := fmt.Sprintf("tool_%02d", i)
		tools[name] = namedTool(name)
	}
	defs, err := buildToolDefs(tools)
	if err != nil {
		t.Fatal(err)
	}
	for i, d := range defs {
		if want := fmt.Sprintf("tool_%02d", i); d.Name != want {
			t.Fatalf("definition %d is %q, want %q", i, d.Name, want)
		}
	}
}
