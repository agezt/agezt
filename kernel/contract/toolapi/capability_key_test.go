// SPDX-License-Identifier: MIT

package toolapi

import (
	"encoding/json"
	"strings"
	"testing"
)

// The gate must read the same value the tool will. A tool decodes its input into
// a struct, which matches keys without regard to case and lets the last one win;
// a gate that looked only at the exact key called this POST a read.
func TestCapabilityReadsTheValueTheToolReads(t *testing.T) {
	c := ToolCapability{Name: "read", Field: "method", ByValue: map[string]string{"post": "write"}}
	for _, raw := range []string{
		`{"method":"POST"}`,
		`{"method":" post "}`,
		`{"Method":"POST"}`,
		`{"METHOD":"POST"}`,
		`{"method":"GET","Method":"POST"}`,
		`{"Method":"POST","method":"GET"}`,
		`{"method":"GET","method":"POST"}`,
		`{"method":"POST","Method":null}`,
		`{"\u006dethod":"POST"}`,
		`{"x":{"method":"GET"},"method":"POST","y":[{"method":"GET"}]}`,
		`{"method":"GET"}`,
		`{"url":"x"}`,
		`{}`,
		`null`,
	} {
		var tool struct {
			Method string `json:"method"`
		}
		if err := json.Unmarshal([]byte(raw), &tool); err != nil {
			t.Fatal(raw, err)
		}
		want := "read"
		if strings.EqualFold(strings.TrimSpace(tool.Method), "post") {
			want = "write"
		}
		if got := c.For([]byte(raw)); got != want {
			t.Errorf("%s: gated as %s, the tool runs %q", raw, got, tool.Method)
		}
	}
}
