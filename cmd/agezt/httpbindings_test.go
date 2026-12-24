// SPDX-License-Identifier: MIT

package main

import (
	"reflect"
	"testing"

	"github.com/agezt/agezt/kernel/controlplane"
)

// The list says what is served: a console that is off is not open to the network, and
// one that nothing was said about is served.
func TestHTTPBindingsFromEnv(t *testing.T) {
	for _, tc := range []struct {
		web, rest string
		want      []controlplane.HTTPBinding
	}{
		{"", "", []controlplane.HTTPBinding{{Name: "web ui", Addr: "127.0.0.1:8787", Loopback: true}}},
		{"off", "", nil},
		{"0.0.0.0:80", "127.0.0.1:9", []controlplane.HTTPBinding{{Name: "web ui", Addr: "0.0.0.0:80"}, {Name: "rest api", Addr: "127.0.0.1:9", Loopback: true}}},
	} {
		t.Setenv("AGEZT_WEB_ADDR", tc.web)
		t.Setenv("AGEZT_REST_ADDR", tc.rest)
		t.Setenv("AGEZT_API_ADDR", "")
		if got := httpBindingsFromEnv(); !reflect.DeepEqual(got, tc.want) {
			t.Errorf("web=%q rest=%q: %+v, want %+v", tc.web, tc.rest, got, tc.want)
		}
	}
}
