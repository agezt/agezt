// SPDX-License-Identifier: MIT

package channel

import (
	"regexp"
	"strings"
)

var (
	markCode    = regexp.MustCompile("`[^`\n]+`")
	markLink    = regexp.MustCompile(`\[([^\]\n]+)\]\((https?://[^\s)]+)\)`)
	markBold    = regexp.MustCompile(`\*\*([^\s*](?:[^*\n]*[^\s*])?)\*\*`)
	markStrike  = regexp.MustCompile(`~~([^\s~](?:[^~\n]*[^\s~])?)~~`)
	markHeading = regexp.MustCompile(`^#{1,6}\s+(.+?)\s*#*$`)
	markBullet  = regexp.MustCompile(`^(\s*)[*-]\s+`)
)

// StarMarks turns the Markdown that models write into the marks of WhatsApp and Slack,
// where one star is bold and a # is only a #. link writes a link of the service. Code
// stays as it is. The result is never longer than the text.
func StarMarks(text string, link func(label, url string) string) string {
	lines := strings.Split(text, "\n")
	inCode := false
	for i, line := range lines {
		if strings.HasPrefix(strings.TrimSpace(line), "```") {
			inCode = !inCode
			continue
		}
		if inCode {
			continue
		}
		if m := markHeading.FindStringSubmatch(line); m != nil {
			line = "**" + strings.ReplaceAll(m[1], "**", "") + "**"
		}
		line = markBullet.ReplaceAllString(line, "$1• ")
		var out strings.Builder
		last := 0
		for _, c := range markCode.FindAllStringIndex(line, -1) {
			out.WriteString(starSpan(line[last:c[0]], link))
			out.WriteString(line[c[0]:c[1]])
			last = c[1]
		}
		out.WriteString(starSpan(line[last:], link))
		lines[i] = out.String()
	}
	return strings.Join(lines, "\n")
}

func starSpan(s string, link func(label, url string) string) string {
	s = markLink.ReplaceAllStringFunc(s, func(raw string) string {
		m := markLink.FindStringSubmatch(raw)
		return link(m[1], m[2])
	})
	return markStrike.ReplaceAllString(markBold.ReplaceAllString(s, "*$1*"), "~$1~")
}

// PlainLink writes a link for a service that has none: the label, then the address.
func PlainLink(label, url string) string {
	if label == url {
		return url
	}
	return label + " (" + url + ")"
}
