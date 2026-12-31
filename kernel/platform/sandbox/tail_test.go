// SPDX-License-Identifier: MIT

package sandbox

import (
	"strings"
	"testing"
)

func TestNoPartOfASecretIsShown(t *testing.T) {
	env := map[string]string{"SHORT": "abcd", "LONG": "abcd-" + strings.Repeat("k", 1500)}
	for _, before := range []int{0, 500, tailBuffer - 700, tailBuffer, 3 * tailBuffer} {
		said := &Tail{}
		_, _ = said.Write([]byte(env["LONG"] + strings.Repeat(".", before) + " end " + env["LONG"] + strings.Repeat("!", 600)))
		if got := said.Text(env); strings.Contains(got, "kk") || strings.Contains(got, "abcd") || !strings.HasSuffix(got, "!") || len(got) > tailBytes {
			t.Errorf("after %d bytes: %d bytes shown, %.60q", before, len(got), got)
		}
	}
}
