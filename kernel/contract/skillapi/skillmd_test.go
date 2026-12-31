// SPDX-License-Identifier: MIT

package skillapi

import (
	"errors"
	"reflect"
	"strings"
	"testing"
)

// TestParseSkillMD_InlineLists: scalars + inline `[a, b]` lists + a Markdown body.
func TestParseSkillMD_InlineLists(t *testing.T) {
	src := `---
name: diagnose-failing-ci
description: Diagnose and fix a red CI build
triggers: [ci, build, failure]
tools_required: [shell, http]
version: 1.2.0
---
# Diagnose CI

1. Pull the failing logs.
2. Identify the failing test.
`
	md, err := ParseSkillMD([]byte(src))
	if err != nil {
		t.Fatalf("ParseSkillMD: %v", err)
	}
	if md.Name != "diagnose-failing-ci" || md.Version != "1.2.0" {
		t.Errorf("name/version wrong: %+v", md)
	}
	if md.Description != "Diagnose and fix a red CI build" {
		t.Errorf("description = %q", md.Description)
	}
	if !reflect.DeepEqual(md.Triggers, []string{"ci", "build", "failure"}) {
		t.Errorf("triggers = %v", md.Triggers)
	}
	if !reflect.DeepEqual(md.ToolsRequired, []string{"shell", "http"}) {
		t.Errorf("tools_required = %v", md.ToolsRequired)
	}
	if !strings.HasPrefix(md.Body, "# Diagnose CI") || !strings.Contains(md.Body, "failing test") {
		t.Errorf("body wrong: %q", md.Body)
	}
}

// TestParseSkillMD_BlockListsAndQuotes: block (`- item`) lists, quoted scalars,
// the `tools` alias, and CRLF line endings.
func TestParseSkillMD_BlockListsAndQuotes(t *testing.T) {
	src := "---\r\n" +
		"name: \"summarize-thread\"\r\n" +
		"description: 'Summarize a long thread'\r\n" +
		"triggers:\r\n" +
		"  - summary\r\n" +
		"  - tldr\r\n" +
		"tools:\r\n" +
		"  - http\r\n" +
		"---\r\n" +
		"Body line one.\r\n"
	md, err := ParseSkillMD([]byte(src))
	if err != nil {
		t.Fatalf("ParseSkillMD: %v", err)
	}
	if md.Name != "summarize-thread" {
		t.Errorf("name = %q (quotes should be stripped)", md.Name)
	}
	if md.Description != "Summarize a long thread" {
		t.Errorf("description = %q (single quotes should be stripped)", md.Description)
	}
	if !reflect.DeepEqual(md.Triggers, []string{"summary", "tldr"}) {
		t.Errorf("block-list triggers = %v", md.Triggers)
	}
	if !reflect.DeepEqual(md.ToolsRequired, []string{"http"}) {
		t.Errorf("tools alias = %v", md.ToolsRequired)
	}
	if md.Body != "Body line one." {
		t.Errorf("body = %q", md.Body)
	}
}

// TestParseSkillMD_Errors: missing frontmatter, missing name, empty body,
// unterminated frontmatter all fail closed.
//
// The error is measured too, not just its presence: a parser that rejects a
// document for the WRONG reason still rejects it, and the reason is what an
// importer (or an operator reading the log) acts on.
func TestParseSkillMD_Errors(t *testing.T) {
	cases := map[string]string{
		"no frontmatter": "# Just markdown, no frontmatter\nbody",
		"missing name":   "---\ndescription: x\n---\nbody",
		"empty body":     "---\nname: x\n---\n   \n",
		"unterminated":   "---\nname: x\ndescription: y\nbody with no closing fence",
	}
	for label, src := range cases {
		if _, err := ParseSkillMD([]byte(src)); err == nil {
			t.Errorf("%s: expected an error, got nil", label)
		}
	}

	// A document without the opening fence fails with the frontmatter error —
	// not with some other error the parser happens to hit on the way.
	if _, err := ParseSkillMD([]byte("# Just markdown, no frontmatter\nbody")); !errors.Is(err, ErrNoFrontmatter) {
		t.Errorf("a document without frontmatter = %v, want ErrNoFrontmatter", err)
	}
	// The unterminated document is a different failure.
	if _, err := ParseSkillMD([]byte("---\nname: x\nbody with no closing fence")); errors.Is(err, ErrNoFrontmatter) {
		t.Error("an unterminated frontmatter must not be reported as a missing one")
	}
	// The empty-body document is neither.
	if _, err := ParseSkillMD([]byte("---\nname: x\n---\n   \n")); errors.Is(err, ErrNoFrontmatter) {
		t.Error("an empty body must not be reported as a missing frontmatter")
	}
}

func TestParseSkillMD_AsTheyAreWrittenOutside(t *testing.T) {
	for name, tc := range map[string]struct{ in, name, desc string }{
		"folded block":    {"---\nname: a\ndescription: >-\n  Measures giraffes: use when\n\n  one must be measured.\nlicense: MIT\n---\nx", "a", "Measures giraffes: use when one must be measured."},
		"literal block":   {"---\nname: a\ndescription: |\n  one\n  two\n---\nx", "a", "one two"},
		"long sentence":   {"---\nname: a\ndescription: one\n  two\n---\nx", "a", "one two"},
		"keys of a block": {"---\nname: a\ndescription: b\nmetadata:\n  name: other\n  description: wrong\n---\nx", "a", "b"},
		"all indented":    {"---\n  name: a\n  description: b\n---\nx", "a", "b"},
		"byte order mark": {"\ufeff---\nname: a\ndescription: b\n---\nx", "a", "b"},
		"quotes inside":   {"---\nname: 'a'\ndescription: \"say \\\"hi\\\"\"\n---\nx", "a", `say "hi"`},
	} {
		md, err := ParseSkillMD([]byte(tc.in))
		if err != nil || md.Name != tc.name || md.Description != tc.desc || md.Body != "x" {
			t.Errorf("%s: %+v, %v", name, md, err)
		}
	}
}

func TestInUse_OneVersionOfEachSkill(t *testing.T) {
	sk := func(id, name, agent string, seen int64, st Status) Skill {
		return Skill{ID: id, Name: name, Agent: agent, ActivatedMS: seen, Status: st}
	}
	all := []Skill{
		sk("old", "deploy", "", 1, StatusActive), sk("new", "Deploy", "", 2, StatusActive), sk("draft", "deploy", "", 3, StatusDraft),
		sk("shared", "pdf", "", 9, StatusActive), sk("own", "pdf", "ada", 1, StatusActive), sk("theirs", "pdf", "bob", 5, StatusActive),
	}
	for agent, want := range map[string]string{"": "new shared", "ada": "new own", "bob": "new theirs"} {
		var got []string
		for _, s := range InUse(all, agent) {
			got = append(got, s.ID)
		}
		if strings.Join(got, " ") != want {
			t.Errorf("%q: %v, want %s", agent, got, want)
		}
	}
}
