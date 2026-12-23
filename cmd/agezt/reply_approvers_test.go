// SPDX-License-Identifier: MIT

package main

import (
	"slices"
	"testing"

	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/plugins/builtinchannels"
)

func TestReplyApprovers(t *testing.T) {
	l := func(ids ...string) []string { return ids }
	for name, tc := range map[string]struct {
		kind                 string
		allowed, named, want []string
	}{
		"the only person":           {"signal", l("+1"), nil, l("+1")},
		"several, nobody named":     {"signal", l("+1", "+2"), nil, nil},
		"several, one named":        {"signal", l("+1", "+2"), l("+2"), l("+2")},
		"named but may not write":   {"signal", l("+1"), l("+9"), nil},
		"nobody":                    {"signal", nil, nil, nil},
		"a WhatsApp group":          {"whatsappgw", l("120363021234567890"), nil, nil},
		"an old WhatsApp group":     {"whatsappgw", l("491511234567-1400000000"), nil, nil},
		"a WhatsApp group is named": {"whatsappgw", l("4915112345678", "120363021234567890"), l("120363021234567890"), nil},
		"a WhatsApp number":         {"whatsappgw", l("4915112345678"), nil, l("4915112345678")},
		"a LINE group":              {"line", l("C123"), nil, nil},
		"a LINE user, listed twice": {"line", l("U123", " U123 "), nil, l("U123")},
	} {
		if got := replyApprovers(tc.kind, tc.allowed, tc.named); !slices.Equal(got, tc.want) && len(got)+len(tc.want) > 0 {
			t.Errorf("%s: approvers = %v, want %v", name, got, tc.want)
		}
	}
}

// Only channels that can write to exactly one person, whose name the platform
// vouches for, may carry approvals.
func TestWhichChannelsTakeApprovalsByReply(t *testing.T) {
	builtinchannels.RegisterAll()
	want := []string{"line", "signal", "wecom", "whatsapp", "whatsappgw"}
	var got []string
	for _, m := range channel.Manifests() {
		if m.ApproversEnv != "" {
			got = append(got, m.Kind)
			if m.FixedTarget || m.AllowlistEnv == "" || !m.Duplex {
				t.Errorf("%s cannot reach one person", m.Kind)
			}
		}
	}
	slices.Sort(got)
	if !slices.Equal(got, want) {
		t.Errorf("channels = %v, want %v", got, want)
	}
}
