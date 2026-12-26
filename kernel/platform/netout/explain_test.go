// SPDX-License-Identifier: MIT

package netout

import (
	"fmt"
	"strings"
	"testing"
)

func TestExplain(t *testing.T) {
	guard := Egress{}.Guard()
	for address, want := range map[string]string{
		"127.0.0.1:80":       "AGEZT_HTTP_ALLOW_LOOPBACK=1",
		"192.168.1.1:80":     "AGEZT_HTTP_ALLOW_PRIVATE=1",
		"169.254.169.254:80": "never open",
	} {
		err := guard.Control("tcp", address, nil)
		if got := Explain(fmt.Errorf("Get: %w", err), "AGEZT_HTTP"); !strings.Contains(got, want) {
			t.Errorf("%s: %s", address, got)
		}
		// The journal and `agt netguard` keep the short form.
		if want := "netguard: blocked "; !strings.HasPrefix(err.Error(), want) {
			t.Errorf("%s: %v", address, err)
		}
	}
}

func TestWithScheme(t *testing.T) {
	for in, want := range map[string]string{
		" example.com/a ": "https://example.com/a", "example.com:8080": "https://example.com:8080",
		"localhost:3000/x": "https://localhost:3000/x", "http://a.b": "http://a.b", "file:///etc": "file:///etc",
		"javascript:alert(1)": "javascript:alert(1)", "data:text/html,x": "data:text/html,x", "/etc/passwd": "/etc/passwd", "": "",
	} {
		if got := WithScheme(in); got != want {
			t.Errorf("%q: %q, want %q", in, got, want)
		}
	}
}
