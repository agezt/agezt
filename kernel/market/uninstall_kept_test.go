// SPDX-License-Identifier: MIT

package market

import (
	"slices"
	"testing"

	"github.com/agezt/agezt/kernel/contract/mcpapi"
	"github.com/agezt/agezt/kernel/contract/skillapi"
)

// home answers as the daemon does: it knows what it has.
type home struct {
	skills  map[string]skillapi.Status
	servers map[string]bool
}

func (h *home) Create(_ string, spec skillapi.CreateSpec) (skillapi.Skill, bool, error) {
	status, there := h.skills[spec.Name]
	if !there {
		status = skillapi.StatusDraft
		h.skills[spec.Name] = status
	}
	return skillapi.Skill{ID: spec.Name, Name: spec.Name, Status: status}, !there, nil
}

func (h *home) Promote(_, id string) (skillapi.Status, error) {
	h.skills[id] = skillapi.StatusActive
	return skillapi.StatusActive, nil
}

func (h *home) Quarantine(_, id, _ string) error {
	h.skills[id] = skillapi.StatusQuarantined
	return nil
}

func (h *home) AddMCPServer(_ string, srv mcpapi.Server) (mcpapi.Server, error) {
	h.servers[srv.Name] = true
	return srv, nil
}

func (h *home) RemoveMCPServer(_, ref string) (bool, error) {
	delete(h.servers, ref)
	return true, nil
}

func (h *home) MCPServer(ref string) (mcpapi.Server, bool) {
	return mcpapi.Server{Name: ref}, h.servers[ref]
}

type packs map[string]Pack

func (packs) Marketplaces() []Marketplace                   { return nil }
func (p packs) ResolvePack(_, name, _ string) (Pack, error) { return p[name], nil }

// Removing the pack git-workshop switched off the skill git-ops that every home has, and
// installing a pack with an MCP server a second time failed.
func TestAnUninstallLeavesWhatThePackDidNotBring(t *testing.T) {
	const skill, server = "web-research", "fetch"
	setup := func(had bool) (*Manager, *home) {
		h := &home{map[string]skillapi.Status{}, map[string]bool{}}
		if had {
			h.skills[skill], h.servers[server] = skillapi.StatusActive, true
		}
		one := samplePack()
		two := samplePack()
		one.Name, two.Name = "one", "two"
		return NewManager(Config{Library: packs{"one": one, "two": two}, Store: NewStore(t.TempDir()), Skills: h, MCP: h, Now: func() int64 { return 1 }}), h
	}
	do := func(m *Manager, steps ...string) {
		t.Helper()
		for _, s := range steps {
			var err error
			if s[0] == '-' {
				err = m.Uninstall("", s[1:], nil)
			} else {
				_, err = m.Install("", "", s, "", nil)
			}
			if err != nil {
				t.Fatalf("%s: %v", s, err)
			}
		}
	}
	for _, c := range []struct {
		had, stays bool
		steps      []string
	}{
		{true, true, []string{"one", "-one"}},
		{true, true, []string{"one", "one", "-one"}},
		{true, true, []string{"one", "two", "-one", "-two"}},
		{false, false, []string{"one", "-one"}},
		{false, false, []string{"one", "one", "-one"}},
		{false, true, []string{"one", "two", "-one"}},
		{false, false, []string{"one", "two", "-one", "-two"}},
		{false, false, []string{"one", "-one", "one", "-one"}},
	} {
		m, h := setup(c.had)
		do(m, c.steps...)
		if got := h.skills[skill] == skillapi.StatusActive; got != c.stays {
			t.Errorf("had %v, %v: the skill stays = %v", c.had, c.steps, got)
		}
		if got := h.servers[server]; got != c.stays {
			t.Errorf("had %v, %v: the server stays = %v", c.had, c.steps, got)
		}
	}
	m, _ := setup(true)
	if rec, _ := m.Install("", "", "one", "", nil); !rec.Unsigned || !slices.Contains(rec.KeptMCPServers, server) {
		t.Errorf("%+v", rec)
	}
}
