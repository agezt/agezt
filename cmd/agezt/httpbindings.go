// SPDX-License-Identifier: MIT

package main

import (
	"os"
	"strings"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/controlplane"
)

// defaultWebAddr is where the console is served when nothing is set.
const defaultWebAddr = "127.0.0.1:8787"

// httpBindingsFromEnv lists the HTTP servers this daemon serves. The console is on
// unless it is turned off; the other two are off unless they are given an address.
func httpBindingsFromEnv() []controlplane.HTTPBinding {
	var out []controlplane.HTTPBinding
	for _, b := range []struct{ name, env, unset string }{
		{"web ui", "WEB_ADDR", defaultWebAddr},
		{"rest api", "REST_ADDR", ""},
		{"openai api", "API_ADDR", ""},
	} {
		addr := strings.TrimSpace(os.Getenv(brand.EnvPrefix + b.env))
		if addr == "" {
			addr = b.unset
		}
		if addr == "" || envDisabled(addr) {
			continue
		}
		out = append(out, controlplane.HTTPBinding{Name: b.name, Addr: addr, Loopback: isLoopback(addr)})
	}
	return out
}
