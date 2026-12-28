// SPDX-License-Identifier: MIT

package opaudit

import (
	"regexp"
	"sort"
	"strings"
	"unicode/utf8"
)

// ValueMax bounds a journaled string: an argument value or an error message.
const ValueMax = 160

// secretArgFragments mark an argument whose value must never be journaled.
// The bus redactor scrubs secrets it already knows, but a key arriving in
// this very request (provider_key_add, an OAuth code) is not known yet.
var secretArgFragments = []string{
	"key", "token", "secret", "password", "passwd", "passphrase", "cred",
	"auth", "cookie", "value", "private", "signature", "code", "state",
}

// IsSecretArg reports whether an argument's name marks its value as one that
// must never reach the journal.
func IsSecretArg(name string) bool {
	n := strings.ToLower(name)
	for _, frag := range secretArgFragments {
		if strings.Contains(n, frag) {
			return true
		}
	}
	return false
}

// withoutURLSecrets cuts an address where secrets are: the name and password before the host,
// and everything after the path.
func withoutURLSecrets(name, value string) string {
	isURL := strings.Contains(strings.ToLower(name), "url")
	if !isURL && strings.ContainsAny(strings.TrimSpace(value), " \t\r\n") {
		return value // a text, also when it begins with an address
	}
	scheme, rest, ok := strings.Cut(strings.TrimSpace(value), "://")
	if ok = ok && urlScheme.MatchString(scheme); !ok {
		if !isURL {
			return value
		}
		scheme, rest = "", strings.TrimSpace(value) // typed without its scheme
	}
	if i := strings.IndexAny(rest, "?#"); i >= 0 {
		rest = rest[:i+1] + "…"
	}
	if _, after, broken := strings.Cut(rest, "://"); broken && !ok {
		rest = after // what is before it is no scheme
	}
	host, path, slash := strings.Cut(rest, "/")
	host = host[strings.LastIndexByte(host, '@')+1:]
	if slash {
		host += "/" + path
	}
	if ok {
		host = scheme + "://" + host
	}
	return host
}

var urlScheme = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9+.-]*$`)

// TruncateValue bounds a journaled string to ValueMax runes, with an
// ellipsis when it was longer.
func TruncateValue(s string) string {
	if utf8.RuneCountInString(s) > ValueMax {
		return string([]rune(s)[:ValueMax]) + "…"
	}
	return s
}

// SummarizeArgs summarizes request arguments for the journal: scalars
// verbatim (strings truncated), secret-named arguments redacted, and nested
// values reduced to their shape so a secret inside them cannot reach the
// journal.
//
// An empty argument set summarizes to nothing at all (nil), so the journal
// payload carries no empty "args" member.
func SummarizeArgs(args map[string]any) map[string]any {
	if len(args) == 0 {
		return nil
	}
	out := make(map[string]any, len(args))
	for k, v := range args {
		if IsSecretArg(k) {
			out[k] = "[redacted]"
			continue
		}
		switch x := v.(type) {
		case nil:
		case string:
			out[k] = TruncateValue(withoutURLSecrets(k, x))
		case bool, float64, int, int64:
			out[k] = x
		case []any:
			out[k] = "[list]"
		case map[string]any:
			keys := make([]string, 0, len(x))
			for kk := range x {
				keys = append(keys, kk)
			}
			sort.Strings(keys)
			out[k] = "[object: " + strings.Join(keys, ",") + "]"
		default:
			out[k] = "[value]"
		}
	}
	return out
}
