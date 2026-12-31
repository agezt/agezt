// SPDX-License-Identifier: MIT

package sandbox

import (
	"cmp"
	"maps"
	"slices"
	"strings"
	"sync"
)

// Tail keeps the end of what is written to it.
type Tail struct {
	mu  sync.Mutex
	buf []byte
	cut bool // something before buf is gone
}

const (
	tailBytes  = 1000     // what is shown
	tailBuffer = 64 << 10 // what is kept, so that a secret is found whole before the cut
)

func (t *Tail) Write(p []byte) (int, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.buf = append(t.buf, p...)
	if extra := len(t.buf) - tailBuffer; extra > 0 {
		t.buf = append(t.buf[:0], t.buf[extra:]...)
		t.cut = true
	}
	return len(p), nil
}

// Text is the end of it, without the secrets that the program was given.
func (t *Tail) Text(env map[string]string) string {
	t.mu.Lock()
	defer t.mu.Unlock()
	out := string(t.buf)
	names := slices.Collect(maps.Keys(env))
	// The longest first: a short value may be a part of a long one.
	slices.SortFunc(names, func(a, b string) int {
		return cmp.Or(len(env[b])-len(env[a]), strings.Compare(a, b))
	})
	for _, name := range names {
		if len(env[name]) >= 4 {
			out = strings.ReplaceAll(out, env[name], "("+name+")")
		}
	}
	if t.cut && len(names) > 0 { // it may begin with the end of a secret
		out = out[min(len(out), len(env[names[0]])):]
	}
	out = strings.TrimSpace(out)
	if extra := len(out) - tailBytes; extra > 0 {
		out = out[extra:]
	}
	return strings.ToValidUTF8(out, "")
}
