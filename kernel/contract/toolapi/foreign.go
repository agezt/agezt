// SPDX-License-Identifier: MIT

package toolapi

// foreign.go is for the tools of programs that are not part of AGEZT, such as MCP servers and
// plugins: what they send is not always what a provider takes.

import (
	"bytes"
	"encoding/json"
	"fmt"
	"unicode/utf8"
)

// MaxAnswerBytes is what a model gets of one answer, as for the shell tool.
const MaxAnswerBytes = 64 << 10

// ObjectSchema is raw when a provider can take it as the input of a tool, and the nearest
// thing to it otherwise. Providers refuse the whole request for one bad schema, so a single
// server or plugin would stop every run.
func ObjectSchema(raw json.RawMessage) json.RawMessage {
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

// CutAnswer is out, or its beginning and a note when it is too long for a model.
func CutAnswer(out string) string {
	if len(out) <= MaxAnswerBytes {
		return out
	}
	end := MaxAnswerBytes
	for end > 0 && !utf8.RuneStart(out[end]) {
		end--
	}
	return fmt.Sprintf("%s\n[cut here: the answer has %d KB, and only the first %d KB are shown; ask for less at a time]", out[:end], len(out)>>10, MaxAnswerBytes>>10)
}
