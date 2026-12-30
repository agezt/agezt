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

// maxEdits is how many changes one replace takes.
const maxEdits = 50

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
	if n > 1 && !e.All {
		return "", 0, fmt.Sprintf("replace: 'find' matches %d times in %s — make it unique (add surrounding context) or set all=true", n, path)
	}
	// A short text replaced everywhere by a long one multiplies the file, and the next
	// edit multiplies that. Look at the size before the text is made.
	if grow := len(e.Replacement) - len(e.Find); grow > 0 && grow > (MaxScanBytes-len(content))/n {
		return "", 0, fmt.Sprintf("replace: %s would become larger than %d bytes", path, MaxScanBytes)
	}
	if e.All {
		return strings.ReplaceAll(content, e.Find, e.Replacement), n, ""
	}
	// Count skips overlapping matches, such as both copies of "aba" in "ababa".
	if strings.Index(content, e.Find) != strings.LastIndex(content, e.Find) {
		return "", 0, fmt.Sprintf("replace: 'find' has overlapping matches in %s — add surrounding context to make it unique", path)
	}
	return strings.Replace(content, e.Find, e.Replacement, 1), 1, ""
}
