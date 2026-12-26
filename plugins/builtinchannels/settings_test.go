// SPDX-License-Identifier: MIT

package builtinchannels

import (
	"maps"
	"regexp"
	"testing"

	"github.com/agezt/agezt/kernel/settings"
)

// The console draws a channel's window from its section of the settings. Without one, or
// without a setting the channel cannot start without, nobody can connect it there.
func TestEveryChannelCanBeSetUpInTheConsole(t *testing.T) {
	sections := map[string]map[string]bool{}
	for _, sec := range settings.NewRegistry(t.TempDir()).Sections() {
		fields := map[string]bool{}
		for _, f := range sec.Fields {
			fields[f.Env] = true
		}
		sections[sec.ID] = fields
	}
	for _, m := range manifests {
		fields, ok := sections[m.ConfigSection]
		if !ok {
			t.Errorf("%s: no section %q in the settings", m.Kind, m.ConfigSection)
			continue
		}
		envs := append(append([]string{}, m.RequiredEnv...), m.InboundEnv...)
		for _, env := range append(envs, m.AllowlistEnv, m.ApproversEnv, m.AddrEnv) {
			if env != "" && !fields[env] {
				t.Errorf("%s: %s is not in the settings", m.Kind, env)
			}
		}
	}
}

func TestTheChannelTextsSpeakPlainly(t *testing.T) {
	jargon := regexp.MustCompile(`(?i)outbound|inbound| — |allowlist|webhook route|comma-separated|two-way|\bPOST\b`)
	for _, m := range manifests {
		if hit := jargon.FindString(m.Description); hit != "" {
			t.Errorf("%s: %q in %q", m.Kind, hit, m.Description)
		}
	}
	for _, sec := range settings.NewRegistry(t.TempDir()).Sections() {
		if hit := jargon.FindString(sec.Help); hit != "" {
			t.Errorf("%s: %q in %q", sec.ID, hit, sec.Help)
		}
		for _, f := range sec.Fields {
			if hit := jargon.FindString(f.Label + " " + f.Help); hit != "" {
				t.Errorf("%s: %q in %q", f.Env, hit, f.Help)
			}
		}
	}
}

func TestTeamsTakesAnAddressWithoutAName(t *testing.T) {
	const flow = "https://prod-1.logic.azure.com/workflows/x?api-version=2016-06-01&sig=abc"
	for spec, want := range map[string]map[string]string{
		flow:                                     {"teams": flow},
		flow + ", https://b.example":             {"teams": flow, "teams-2": "https://b.example"},
		"general=" + flow + ",https://b.example": {"general": flow, "teams": "https://b.example"},
		"no address":                             {},
	} {
		if got := parseNamedWebhooks(spec); !maps.Equal(got, want) {
			t.Errorf("%q = %v, want %v", spec, got, want)
		}
	}
}
