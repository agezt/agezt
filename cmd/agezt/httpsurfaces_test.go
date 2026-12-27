// SPDX-License-Identifier: MIT

package main

import (
	"strings"
	"testing"

	"github.com/agezt/agezt/internal/brand"
)

func TestIsLoopback_ClassifiesExposureCorrectly(t *testing.T) {
	// isLoopback drives the "reachable beyond localhost" exposure warning shown
	// when the web UI / control plane / REST API binds to a public address. A
	// regression that classified 0.0.0.0 or an empty host as loopback would
	// silently suppress the warning and let an operator expose the daemon. Pin the
	// security-critical cases.
	loopback := []string{
		"127.0.0.1:8800", "localhost:8800", "[::1]:8800",
		"127.0.0.1", "127.0.0.53:8800", "::1",
	}
	exposed := []string{
		"0.0.0.0:8800", // binds every interface — the classic mistake
		":8800",        // empty host = every interface
		"0.0.0.0",
		"192.168.1.5:8800", // LAN
		"10.0.0.1:8800",    // private
		"203.0.113.7:8800", // public
		"example.com:8800", // hostname (conservatively not loopback)
		"",
	}
	for _, a := range loopback {
		if !isLoopback(a) {
			t.Errorf("isLoopback(%q) = false, want true (loopback-only bind)", a)
		}
	}
	for _, a := range exposed {
		if isLoopback(a) {
			t.Errorf("isLoopback(%q) = true, want false (reachable beyond localhost)", a)
		}
	}
}

func TestTunnelTargetDefaultsToLiveWebUI(t *testing.T) {
	t.Setenv(brand.EnvPrefix+"TUNNEL_TARGET", "")
	t.Setenv(brand.EnvPrefix+"WEB_ADDR", "")
	t.Setenv(brand.EnvPrefix+"REST_ADDR", "127.0.0.1:8800")

	got := tunnelTargetFromEnv(webUISurface{localURL: "http://127.0.0.1:8787"})
	if got != "http://127.0.0.1:8787" {
		t.Fatalf("target = %q, want live Web UI", got)
	}
}

func TestTunnelTargetFallsBackToRESTWhenWebUIDisabled(t *testing.T) {
	t.Setenv(brand.EnvPrefix+"TUNNEL_TARGET", "")
	t.Setenv(brand.EnvPrefix+"WEB_ADDR", "off")
	t.Setenv(brand.EnvPrefix+"REST_ADDR", ":8800")

	got := tunnelTargetFromEnv(webUISurface{})
	if got != "http://127.0.0.1:8800" {
		t.Fatalf("target = %q, want REST loopback URL", got)
	}
}

func TestURLWithToken(t *testing.T) {
	got := urlWithToken("https://demo.trycloudflare.com/path?x=1", "abc123")
	if !strings.Contains(got, "token=abc123") || !strings.Contains(got, "x=1") {
		t.Fatalf("tokened url = %q, want existing query plus token", got)
	}
	if host := publicURLHost(got); host != "demo.trycloudflare.com" {
		t.Fatalf("host = %q, want demo.trycloudflare.com", host)
	}
}

func TestTunnelPublicURLUsesPasswordLoginWhenAvailable(t *testing.T) {
	base := "https://demo.trycloudflare.com/"
	cases := []struct {
		name string
		web  webUISurface
		want string
	}{
		{
			name: "no password stays tokened",
			web:  webUISurface{token: "tok"},
			want: "token=tok",
		},
		{
			name: "password without strict prints login url",
			web:  webUISurface{token: "tok", passwordOn: true},
			want: base,
		},
		{
			name: "strict password needs tokened url",
			web:  webUISurface{token: "tok", passwordOn: true, passwordStrict: true},
			want: "token=tok",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := tunnelPublicURL(base, tc.web, true)
			if tc.want == base {
				if got != base {
					t.Fatalf("public url = %q, want plain password login URL", got)
				}
				return
			}
			if !strings.Contains(got, tc.want) {
				t.Fatalf("public url = %q, want %q", got, tc.want)
			}
		})
	}
	if got := tunnelPublicURL(base, webUISurface{token: "tok", passwordOn: true}, false); got != base {
		t.Fatalf("non-Web UI tunnel URL = %q, want untouched URL", got)
	}
}
