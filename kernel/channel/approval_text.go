// SPDX-License-Identifier: MIT

package channel

import (
	"fmt"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// approvalMaxInput is the longest tool input shown in full. A longer one cannot
// be judged on a phone, so it can only be denied from a chat.
const approvalMaxInput = 12000

// ApprovalText is the message an approver reads. It is sent as plain text, and
// characters that would not show, or would reorder what does, are spelled out:
// the approver must see what will really run. A request that is not readable must
// not be granted from the chat.
func ApprovalText(p ApprovalPrompt) (text string, readable bool) {
	var b strings.Builder
	fmt.Fprintf(&b, "Approval needed: %s\n", visible(p.Capability))
	if p.Tool != "" && p.Tool != p.Capability {
		fmt.Fprintf(&b, "Tool: %s\n", visible(p.Tool))
	}
	if p.Actor != "" && !strings.HasPrefix(p.Actor, "agent-") { // "agent-<run id>" names nobody
		fmt.Fprintf(&b, "Asked by: %s\n", visible(firstRunes(p.Actor, 100)))
	}
	if p.Reason != "" && !p.Rememberable { // a plain policy ask only repeats the first line
		fmt.Fprintf(&b, "Why it asks: %s\n", visible(firstRunes(p.Reason, 400)))
	}
	input := visible(p.Input)
	switch {
	case p.InputHidden:
		fmt.Fprintf(&b, "\n%s\n\nPart of this input is hidden because it looks like a secret. Read and approve it in the console, or deny it now.\n", firstRunes(input, 1500))
	case utf8.RuneCountInString(input) <= approvalMaxInput:
		readable = true
		fmt.Fprintf(&b, "\n%s\n", input)
	default:
		fmt.Fprintf(&b, "\n%s…\n\nThis input is too long to show here. Read and approve it in the console, or deny it now.\n", firstRunes(input, 1500))
	}
	if p.ExpiresUnix > 0 {
		fmt.Fprintf(&b, "\nIf nobody answers, it is denied at %s.", time.Unix(p.ExpiresUnix, 0).Format("15:04"))
	}
	return b.String(), readable
}

// ApprovalPieces cuts a request's text for a platform that limits a message to
// limit UTF-16 units. Each piece says which one it is, so that no part is missed,
// and whether its cut is inside a line: then nothing stands between the two, not
// even a space.
func ApprovalPieces(text string, limit int) []string {
	if utf16Len(text) <= limit {
		return []string{text}
	}
	limit -= 80 // for the first line
	var parts []string
	for rest := []rune(text); len(rest) > 0; {
		end, units := 0, 0
		for end < len(rest) && units+runeUnits(rest[end]) <= limit {
			units += runeUnits(rest[end])
			end++
		}
		if end < len(rest) {
			cut := end
			for cut > end/2 && rest[cut-1] != '\n' {
				cut--
			}
			if cut == end/2 { // one long line: beside no space, which would not show
				for cut = end; cut > 1 && (rest[cut-1] == ' ' || rest[cut] == ' '); cut-- {
				}
				if cut == 1 {
					cut = end
				}
			}
			end = cut
		}
		parts = append(parts, string(rest[:end]))
		rest = rest[end:]
	}
	out := make([]string, len(parts))
	for i, part := range parts {
		inside := ""
		if i > 0 && !strings.HasSuffix(parts[i-1], "\n") {
			inside = ", goes on inside the last line"
		}
		out[i] = fmt.Sprintf("[part %d of %d%s]\n%s", i+1, len(parts), inside, part)
	}
	return out
}

func visible(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r == '\n' || r == ' ' || unicode.IsPrint(r) && !unseen(r) {
			b.WriteRune(r)
		} else {
			fmt.Fprintf(&b, "\\u{%x}", r)
		}
	}
	return b.String()
}

// unseen are characters that count as printable and show nothing.
func unseen(r rune) bool {
	return r == '\u2800' || unicode.In(r, unicode.Other_Default_Ignorable_Code_Point, unicode.Variation_Selector)
}

func firstRunes(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}
