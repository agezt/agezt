// SPDX-License-Identifier: MIT

package channel

import (
	"fmt"
	"strings"
	"testing"
)

func TestApprovalPiecesShowEverythingAndWhereTheyAreCut(t *testing.T) {
	for name, text := range map[string]string{
		"lines":         strings.Repeat("rm -rf /tmp/a\n", 60),
		"one line":      strings.Repeat("abcdef /tmp ", 60),
		"no spaces":     strings.Repeat("é😀x", 200),
		"mostly spaces": "a" + strings.Repeat(" ", 700) + "b",
	} {
		pieces := ApprovalPieces(text, 300)
		var got strings.Builder
		for i, p := range pieces {
			head, body, _ := strings.Cut(p, "\n")
			inside := i > 0 && !strings.HasSuffix(got.String(), "\n")
			if !strings.HasPrefix(head, fmt.Sprintf("[part %d of %d", i+1, len(pieces))) || strings.Contains(head, "inside") != inside {
				t.Errorf("%s: piece %d starts %q", name, i, head)
			}
			if utf16Len(p) > 300 {
				t.Errorf("%s: piece %d has %d units", name, i, utf16Len(p))
			}
			if inside && name == "one line" && (strings.HasSuffix(got.String(), " ") || strings.HasPrefix(body, " ")) {
				t.Errorf("a space is hidden at the cut before piece %d", i)
			}
			got.WriteString(body)
		}
		if got.String() != text || len(pieces) < 2 {
			t.Errorf("%s: the pieces are not the text", name)
		}
	}
	if p := ApprovalPieces("short", 300); len(p) != 1 || p[0] != "short" {
		t.Error(p)
	}
}

func TestCharactersThatDoNotShowAreSpelledOut(t *testing.T) {
	for _, r := range []rune{0x3164, 0x115F, 0xFE0F, 0xE0100, 0x2800, 0x200B, 0x202E, 0x00A0} {
		if got, want := visible("a"+string(r)+"b"), fmt.Sprintf("a\\u{%x}b", r); got != want {
			t.Errorf("%U: %q, want %q", r, got, want)
		}
	}
	if got := visible("héllo 日本 😀"); got != "héllo 日本 😀" {
		t.Error(got)
	}
}
