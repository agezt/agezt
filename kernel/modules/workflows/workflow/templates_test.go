// SPDX-License-Identifier: MIT

package workflow

import (
	"encoding/json"
	"strings"
	"testing"
)

// TestTemplatesValidate pins every gallery entry to the SAME Validate the
// save path uses — a schema change that breaks a template breaks the build,
// not the user's first click.
func TestTemplatesValidate(t *testing.T) {
	all := Templates()
	if len(all) < 5 {
		t.Fatalf("gallery shrank to %d entries", len(all))
	}
	seen := map[string]bool{}
	for _, tpl := range all {
		if tpl.Name == "" || tpl.Title == "" || tpl.Description == "" || tpl.Category == "" {
			t.Fatalf("template %q missing metadata: %+v", tpl.Name, tpl)
		}
		if seen[tpl.Name] {
			t.Fatalf("duplicate template slug %q", tpl.Name)
		}
		seen[tpl.Name] = true
		if err := Validate(tpl.Workflow); err != nil {
			t.Fatalf("template %q does not validate: %v", tpl.Name, err)
		}
		// Every node is positioned — the gallery must open laid-out.
		for _, n := range tpl.Workflow.Nodes {
			if n.X == 0 && n.Y == 0 {
				t.Fatalf("template %q node %s is unpositioned", tpl.Name, n.ID)
			}
		}
	}
}

func TestTemplateByName(t *testing.T) {
	tpl, ok := templateByName("resilient-fetch")
	if !ok || tpl.Title == "" {
		t.Fatalf("TemplateByName: %v %v", tpl, ok)
	}
	if _, ok := templateByName("ghost"); ok {
		t.Fatal("ghost template found")
	}
}

func templateByName(name string) (Template, bool) {
	for _, t := range Templates() {
		if t.Name == name {
			return t, true
		}
	}
	return Template{}, false
}

// Whoever starts from a template tries it first with its example.
func TestTemplateExamplesAreJSON(t *testing.T) {
	for _, tpl := range Templates() {
		if tpl.Example != "" && !json.Valid([]byte(tpl.Example)) {
			t.Errorf("%s: %s", tpl.Name, tpl.Example)
		}
		usesPayload := false
		for _, n := range tpl.Workflow.Nodes {
			usesPayload = usesPayload || strings.Contains(string(n.Config), "{{trigger.payload")
		}
		if manual := strings.Contains(string(tpl.Workflow.Nodes[0].Config), `"manual"`); manual && usesPayload && tpl.Example == "" {
			t.Errorf("%s reads a payload and shows none", tpl.Name)
		}
	}
}
