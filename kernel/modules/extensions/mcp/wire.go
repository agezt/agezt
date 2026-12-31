// SPDX-License-Identifier: MIT

package mcp

// wire.go is what both transports share: which message answers which request, the tool
// list, and how an answer becomes text for a model.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"
)

const (
	// maxToolPages bounds a list whose server always names a next page.
	maxToolPages = 100
	// maxTools and maxToolListBytes bound what one server may add to every run.
	maxTools         = 1000
	maxToolListBytes = 4 << 20
	// maxAnswerBytes is what a model gets of one answer, as for the shell tool.
	maxAnswerBytes = 64 << 10
)

// errGone: the server ended. Whether it did what it was asked is not known.
var errGone = errors.New("the MCP server ended and gave no answer; if this call changes or sends something, check whether it was done before you repeat it")

type roundTripper func(ctx context.Context, method string, params any, out any) error

func initParams(version string) map[string]any {
	return map[string]any{
		"protocolVersion": version,
		"capabilities":    map[string]any{},
		"clientInfo":      map[string]any{"name": clientName, "version": "1"},
	}
}

// is reports whether m answers the request with this id. A request of the server has an id
// too, and it may be the same number.
func (m *rpcResponse) is(id int64) bool {
	var got int64
	return m.Method == "" && json.Unmarshal(m.ID, &got) == nil && string(m.ID) != "null" && got == id
}

// into reads the result of a call of method into out.
func (m *rpcResponse) into(method string, out any) error {
	if m.Error != nil {
		return fmt.Errorf("mcp: %s: server error %d: %s", method, m.Error.Code, m.Error.Message)
	}
	if out == nil {
		return nil
	}
	if err := json.Unmarshal(m.Result, out); err != nil {
		return fmt.Errorf("mcp: %s: parse result: %w", method, err)
	}
	return nil
}

// listTools reads the whole tool list, which may come in pages.
func listTools(ctx context.Context, call roundTripper) ([]ToolDef, error) {
	var tools []ToolDef
	params, size := map[string]any{}, 0
	for range maxToolPages {
		var page struct {
			Tools      []ToolDef `json:"tools"`
			NextCursor string    `json:"nextCursor"`
		}
		if err := call(ctx, "tools/list", params, &page); err != nil {
			return nil, err
		}
		for _, t := range page.Tools {
			if strings.TrimSpace(t.Name) == "" {
				continue
			}
			t.InputSchema = objectSchema(t.InputSchema)
			size += len(t.Name) + len(t.Description) + len(t.InputSchema)
			if len(tools) == maxTools || size > maxToolListBytes {
				return nil, fmt.Errorf("the server lists too many tools (at most %d, and %d MB with their descriptions)", maxTools, maxToolListBytes>>20)
			}
			tools = append(tools, t)
		}
		if page.NextCursor == "" || page.NextCursor == params["cursor"] {
			break
		}
		params = map[string]any{"cursor": page.NextCursor}
	}
	return tools, nil
}

// objectSchema is raw when a provider can take it as the input of a tool, and the nearest
// thing to it otherwise. Providers refuse the whole request for one bad schema, so a single
// server would stop every run.
func objectSchema(raw json.RawMessage) json.RawMessage {
	var s map[string]json.RawMessage
	if json.Unmarshal(raw, &s) != nil || s == nil {
		return json.RawMessage(`{"type":"object"}`)
	}
	changed := false
	if string(s["type"]) != `"object"` {
		s["type"], changed = json.RawMessage(`"object"`), true
	}
	if p, ok := s["properties"]; ok && !bytes.HasPrefix(bytes.TrimSpace(p), []byte("{")) {
		delete(s, "properties")
		changed = true
	}
	if !changed {
		return raw
	}
	fixed, err := json.Marshal(s)
	if err != nil {
		return json.RawMessage(`{"type":"object"}`)
	}
	return fixed
}

// callTool makes one tools/call and gives its answer as text.
func callTool(ctx context.Context, call roundTripper, tool string, args json.RawMessage) (string, bool, error) {
	if _, hasDeadline := ctx.Deadline(); !hasDeadline {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, callTimeout)
		defer cancel()
	}
	if len(args) == 0 {
		args = json.RawMessage(`{}`) // MCP requires an arguments object
	}
	var res toolAnswer
	if err := call(ctx, "tools/call", map[string]any{"name": tool, "arguments": args}, &res); err != nil {
		return "", false, err
	}
	return res.text(), res.IsError, nil
}

type toolAnswer struct {
	Content    []answerPart    `json:"content"`
	Structured json.RawMessage `json:"structuredContent"`
	IsError    bool            `json:"isError"`
}

type answerPart struct {
	Type     string `json:"type"`
	Text     string `json:"text"`
	Data     string `json:"data"`
	MimeType string `json:"mimeType"`
	Name     string `json:"name"`
	URI      string `json:"uri"`
	Resource *struct {
		URI      string `json:"uri"`
		MimeType string `json:"mimeType"`
		Text     string `json:"text"`
		Blob     string `json:"blob"`
	} `json:"resource"`
}

// text puts the parts of an answer together. What is no text is named, so that the model does
// not take the answer for an empty one.
func (a toolAnswer) text() string {
	var parts []string
	unseen := func(what, mime, data string) {
		parts = append(parts, fmt.Sprintf("[%s %s, %d bytes, which cannot be shown here]", what, mime, len(data)/4*3))
	}
	for _, p := range a.Content {
		switch {
		case p.Text != "":
			parts = append(parts, p.Text)
		case p.Type == "resource_link":
			parts = append(parts, strings.TrimSpace(p.Name+" "+p.URI))
		case p.Data != "":
			unseen(p.Type, p.MimeType, p.Data)
		case p.Resource != nil && p.Resource.Text != "":
			parts = append(parts, p.Resource.Text)
		case p.Resource != nil && p.Resource.Blob != "":
			unseen("file "+p.Resource.URI, p.Resource.MimeType, p.Resource.Blob)
		}
	}
	if len(parts) == 0 && len(a.Structured) > 0 && string(a.Structured) != "null" {
		parts = append(parts, string(a.Structured))
	}
	out := strings.Join(parts, "\n")
	if len(out) <= maxAnswerBytes {
		return out
	}
	end := maxAnswerBytes
	for end > 0 && !utf8.RuneStart(out[end]) {
		end--
	}
	return fmt.Sprintf("%s\n[cut here: the answer has %d KB, and only the first %d KB are shown; ask for less at a time]", out[:end], len(out)>>10, maxAnswerBytes>>10)
}
