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

func visible(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r == '\n' || r == ' ' || unicode.IsPrint(r) {
			b.WriteRune(r)
		} else {
			fmt.Fprintf(&b, "\\u{%x}", r)
		}
	}
	return b.String()
}

func firstRunes(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}
