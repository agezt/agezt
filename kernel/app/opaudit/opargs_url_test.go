// SPDX-License-Identifier: MIT

package opaudit

import "testing"

func TestAddressesLoseTheirSecrets(t *testing.T) {
	for _, tc := range [][3]string{
		{"url", "https://me:pw@shop.example/login?ticket=s3cret#x", "https://shop.example/login?\u2026"},
		{"url", "shop.example/login?ticket=s3cret", "shop.example/login?\u2026"},
		{"endpoint", "https://shop.example/a@b/#frag", "https://shop.example/a@b/#\u2026"},
		{"url", " https://me:pw@shop.example/?q=s3cret", "https://shop.example/?\u2026"},
		{"url", "shop.example/x?next=https://y.example/?t=s3cret", "shop.example/x?\u2026"},
		{"callback_url", "a b://me:pw@shop.example/#s3cret", "shop.example/#\u2026"},
		{"url", "https://shop.example", "https://shop.example"},
		{"text", "https://shop.example/?q=1 is down", "https://shop.example/?q=1 is down"},
		{"text", "is it here? #1", "is it here? #1"},
		{"text", "see https://shop.example/?q=1 now", "see https://shop.example/?q=1 now"},
	} {
		if got := SummarizeArgs(map[string]any{tc[0]: tc[1]})[tc[0]]; got != tc[2] {
			t.Errorf("%s: %v", tc[1], got)
		}
	}
}
