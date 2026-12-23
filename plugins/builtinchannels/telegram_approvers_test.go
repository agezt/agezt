// SPDX-License-Identifier: MIT

package builtinchannels

import (
	"slices"
	"testing"
)

func TestTelegramApprovers(t *testing.T) {
	for name, tc := range map[string]struct{ chats, named, want []string }{
		"one person":                   {[]string{"42"}, nil, []string{"42"}},
		"one person and a group":       {[]string{"42", "-100"}, nil, []string{"42"}},
		"several people, nobody named": {[]string{"42", "43"}, nil, nil},
		"several people, one named":    {[]string{"42", "43"}, []string{"43"}, []string{"43"}},
		"only a group":                 {[]string{"-100"}, nil, nil},
		"a group named":                {[]string{"42"}, []string{"-100"}, nil},
		"not an id":                    {[]string{"@me"}, nil, nil},
		"nothing":                      {nil, nil, nil},
	} {
		if got := telegramApprovers(tc.chats, tc.named); !slices.Equal(got, tc.want) {
			t.Errorf("%s: %v, want %v", name, got, tc.want)
		}
	}
}
