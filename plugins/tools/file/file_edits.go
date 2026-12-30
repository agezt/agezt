// SPDX-License-Identifier: MIT

package file

import (
	"fmt"
	"strings"
)

// fileEdit is one change of op=replace. Several in one call are made in order, each on
// what the one before left, and written once: all of them or none.
type fileEdit struct {
	Find        string `json:"find"`
	Replacement string `json:"replacement"`
	All         bool   `json:"all,omitempty"`
}

const identicalEdit = "'find' and 'replacement' are identical (no change)"

// replaceIn makes one edit in content. It returns the new text and how many places
// changed, or what is wrong with the edit.
func replaceIn(content, path string, e fileEdit) (updated string, count int, problem string) {
	n := strings.Count(content, e.Find)
	if n == 0 && strings.Contains(content, "\r\n") {
		// Files of Windows end their lines with CR LF, and models write LF.
		crlf := strings.NewReplacer("\r\n", "\r\n", "\n", "\r\n")
		e.Find, e.Replacement = crlf.Replace(e.Find), crlf.Replace(e.Replacement)
		n = strings.Count(content, e.Find)
	}
	if n == 0 {
		return "", 0, fmt.Sprintf("replace: 'find' is not in %s; read the file and copy the text exactly", path)
	}
	// The Windows line-ending fallback can make distinct inputs identical.
	if e.Find == e.Replacement {
		return "", 0, "replace: " + identicalEdit
	}
	if e.All {
		return strings.ReplaceAll(content, e.Find, e.Replacement), n, ""
	}
	if n > 1 {
		return "", 0, fmt.Sprintf("replace: 'find' matches %d times in %s — make it unique (add surrounding context) or set all=true", n, path)
	}
	// Count skips overlapping matches, such as both copies of "aba" in "ababa".
	if strings.Index(content, e.Find) != strings.LastIndex(content, e.Find) {
		return "", 0, fmt.Sprintf("replace: 'find' has overlapping matches in %s — add surrounding context to make it unique", path)
	}
	return strings.Replace(content, e.Find, e.Replacement, 1), 1, ""
}
