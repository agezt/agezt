// SPDX-License-Identifier: MIT

package telegram

import (
	"html"
	"regexp"
	"strings"
)

// Models write Markdown. Telegram has its own dialect, which refuses a whole message
// for one stray character, so the common marks become its HTML and everything else
// stays text.

var (
	mdCode     = regexp.MustCompile("`([^`\n]+)`")
	mdLink     = regexp.MustCompile(`\[([^\]\n]+)\]\((https?://[^\s)]+)\)`)
	mdBoldLink = regexp.MustCompile(`\*\*(\[[^\]\n]+\]\(https?://[^\s)]+\))\*\*`)
	mdBold     = regexp.MustCompile(`\*\*([^\s*](?:[^*\n]*[^\s*])?)\*\*`)
	mdStrike   = regexp.MustCompile(`~~([^\s~](?:[^~\n]*[^\s~])?)~~`)
	mdHeading  = regexp.MustCompile(`^#{1,6}\s+(.+?)\s*#*$`)
	mdBullet   = regexp.MustCompile(`^(\s*)[*-]\s+`)
	mdFence    = regexp.MustCompile("^\\s*```")
)

// toHTML turns Markdown into the HTML that Telegram reads. What a reader sees is never
// longer than the Markdown, so a chunk that fits before fits after.
func toHTML(md string) string {
	var out strings.Builder
	inCode := false
	lines := strings.Split(md, "\n")
	for i, line := range lines {
		if mdFence.MatchString(line) {
			if inCode = !inCode; inCode {
				out.WriteString("<pre>")
			} else {
				out.WriteString("</pre>")
				if i < len(lines)-1 {
					out.WriteByte('\n')
				}
			}
			continue
		}
		if inCode {
			out.WriteString(html.EscapeString(line))
		} else {
			out.WriteString(lineToHTML(line))
		}
		if i < len(lines)-1 {
			out.WriteByte('\n')
		}
	}
	if inCode {
		out.WriteString("</pre>")
	}
	return out.String()
}

func lineToHTML(line string) string {
	heading := false
	if m := mdHeading.FindStringSubmatch(line); m != nil {
		// Telegram allows no code inside bold.
		line, heading = strings.NewReplacer("**", "", "`", "").Replace(m[1]), true
	}
	line = mdBullet.ReplaceAllString(line, "$1• ")
	var out strings.Builder
	last := 0
	for _, m := range mdCode.FindAllStringSubmatchIndex(line, -1) { // no marks inside code
		out.WriteString(marksToHTML(line[last:m[0]]))
		out.WriteString("<code>" + html.EscapeString(line[m[2]:m[3]]) + "</code>")
		last = m[1]
	}
	out.WriteString(marksToHTML(line[last:]))
	if heading {
		return "<b>" + out.String() + "</b>"
	}
	return out.String()
}

func marksToHTML(s string) string {
	s = mdBoldLink.ReplaceAllString(s, "$1")
	var out strings.Builder
	last := 0
	for _, m := range mdLink.FindAllStringSubmatchIndex(s, -1) {
		out.WriteString(emphasisToHTML(s[last:m[0]]))
		out.WriteString(`<a href="` + html.EscapeString(s[m[4]:m[5]]) + `">` + html.EscapeString(strings.ReplaceAll(s[m[2]:m[3]], "**", "")) + "</a>") // no marks inside a link
		last = m[1]
	}
	out.WriteString(emphasisToHTML(s[last:]))
	return out.String()
}

func emphasisToHTML(s string) string {
	s = html.EscapeString(s)
	s = mdBold.ReplaceAllString(s, "<b>$1</b>")
	return mdStrike.ReplaceAllString(s, "<s>$1</s>")
}

// closeFences makes each chunk of a long text whole: a code block that is cut goes on
// as a code block in the next message.
func closeFences(chunks []string) []string {
	open := false
	out := make([]string, len(chunks))
	for i, chunk := range chunks {
		starts := open
		for line := range strings.SplitSeq(chunk, "\n") {
			if mdFence.MatchString(line) {
				open = !open
			}
		}
		if starts {
			chunk = "```\n" + chunk
		}
		out[i] = chunk
	}
	return out
}
