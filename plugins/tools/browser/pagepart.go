// SPDX-License-Identifier: MIT

package browser

import (
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"
)

// What find returns around each hit: a little before it, more after it, since a
// heading or a version number stands before the text it is about.
const (
	findBefore = 200
	findAfter  = 1000
)

// pagePart is the piece of a page's text one call returns.
type pagePart struct {
	text string
	next int    // where the text goes on; 0 when nothing is left
	note string // what the reader has to know about the piece
}

// cutText takes the piece of text the call asks for: the parts around find, or
// limit characters from offset on.
func cutText(text, find string, offset, limit int) pagePart {
	from := runeStart(text, offset)
	if from >= len(text) && offset > 0 {
		return pagePart{note: fmt.Sprintf("the page's text ends at %d", len(text))}
	}
	if find = strings.TrimSpace(find); find != "" {
		return findParts(text, find, from, limit)
	}
	end := cutEnd(text, from, limit)
	if end >= len(text) {
		return pagePart{text: text[from:]}
	}
	return pagePart{text: text[from:end], next: end}
}

// findParts joins the parts of text around each hit after from, up to limit characters.
func findParts(text, find string, from, limit int) pagePart {
	// Any run of spaces or line ends in find matches any other: the text of a page
	// breaks its lines where the page did.
	words := strings.Fields(find)
	for i, w := range words {
		words[i] = regexp.QuoteMeta(w)
	}
	hits := regexp.MustCompile("(?i)"+strings.Join(words, `\s+`)).FindAllStringIndex(text[from:], -1)
	if len(hits) == 0 {
		return pagePart{note: fmt.Sprintf("%q is not in the page's text (%d characters)", find, len(text))}
	}
	var b strings.Builder
	end := from // where the last part ended
	// A context window may contain the beginning of a later hit. Leave that
	// whole hit for the next search, which starts matching at next_offset.
	cut := func(count, next int) pagePart {
		part := b.String()
		for i := count; i < len(hits) && from+hits[i][0] < end; i++ {
			if from+hits[i][1] > end {
				next = from + hits[i][0]
				part = part[:len(part)-(end-next)]
				break
			}
			count++
		}
		return pagePart{text: part, next: next, note: fmt.Sprintf("%d of %d places", count, len(hits))}
	}
	rest := 0 // where a part that did not fit goes on
	for i, h := range hits {
		start, stop := max(end, runeStart(text, from+h[0]-findBefore)), runeStart(text, from+h[1]+findAfter)
		if stop <= end {
			continue // inside the part before
		}
		separator := ""
		if start > end && b.Len() > 0 {
			separator = "\n\n[…]\n\n"
		}
		if b.Len()+len(separator)+stop-start > limit {
			if b.Len() > 0 {
				return cut(i, max(end, from+h[0]))
			}
			// Not even the first part fits: less of what stands before the hit, and the
			// reader can go on from where it ends.
			start = max(end, runeStart(text, from+h[0]-min(findBefore, limit/5)))
			stop = cutEnd(text, start, limit)
			rest = stop
		}
		b.WriteString(separator)
		b.WriteString(text[start:stop])
		end = stop
		if rest > 0 && rest < len(text) {
			return cut(i+1, rest)
		}
	}
	return pagePart{text: b.String(), note: fmt.Sprintf("places on the page: %d", len(hits))}
}

// cutEnd is where limit characters from from on end: at least one character, and no
// more than that above the limit, whatever the page holds.
func cutEnd(text string, from, limit int) int {
	if end := runeStart(text, from+limit); end > from {
		return end
	}
	_, size := utf8.DecodeRuneInString(text[from:])
	return from + size
}

// runeStart moves at back to the start of a character, inside the text. Bytes that
// are no text have no start; there it stays where it is.
func runeStart(text string, at int) int {
	at = min(max(at, 0), len(text))
	for back := 0; back < utf8.UTFMax && at-back >= 0 && at < len(text); back++ {
		if utf8.RuneStart(text[at-back]) {
			return at - back
		}
	}
	return at
}
