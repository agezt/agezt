// SPDX-License-Identifier: MIT

package main

import (
	"strings"
	"testing"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/tunnel"
	"github.com/agezt/agezt/kernel/webui"
	"io"
	"time"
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

// A new public host makes the console ask for token and password. The link in the log must
// then hold the token: read before that, it led to a page that let nobody in.
func TestTunnelNotice(t *testing.T) {
	password := func() string { return "pw" }
	for _, tc := range []struct {
		name    string
		host    string
		guessed bool
		web     webUISurface
		token   bool
		says    string
	}{
		{name: "no password", host: "demo.trycloudflare.com", web: webUISurface{}, token: true, says: "WARNING"},
		{name: "password, made strict by the new host", host: "demo.trycloudflare.com", web: webUISurface{password: password}, token: true, says: "both required"},
		{name: "a guess gets no token", host: "docs.example", guessed: true, web: webUISurface{password: password}, says: "?token="},
	} {
		t.Run(tc.name, func(t *testing.T) {
			web, strict, allowed := tc.web, false, ""
			web.token = "tok"
			web.strict = func() bool { return strict }
			web.allowHost = func(host string) { allowed, strict = host, true }
			out := tunnelNotice(tunnel.Address{URL: "https://" + tc.host, Guessed: tc.guessed}, web, true)
			if allowed != tc.host || strings.Contains(out, "token=tok") != tc.token || !strings.Contains(out, tc.says) {
				t.Errorf("allowed %q, said:\n%s", allowed, out)
			}
		})
	}
	// The owner decided that the password is enough.
	web := webUISurface{token: "tok", password: password}
	if out := tunnelNotice(tunnel.Address{URL: "https://x.ngrok.app"}, web, true); strings.Contains(out, "token=") || !strings.Contains(out, "password alone") {
		t.Errorf("said:\n%s", out)
	}
	if out := tunnelNotice(tunnel.Address{URL: "https://x.ngrok.app"}, webUISurface{token: "tok"}, false); strings.Contains(out, "tok=") || strings.Contains(out, "auth") {
		t.Errorf("another service: %s", out)
	}
}

func TestBuildTunnelSaysWhatIsWrong(t *testing.T) {
	t.Setenv(brand.EnvPrefix+"TUNNEL", "")
	t.Setenv(brand.EnvPrefix+"TUNNEL_CMD", "")
	if tun := buildTunnel(t.Context(), io.Discard, webUISurface{}); tun != nil {
		t.Fatal("a tunnel nobody asked for")
	}
	for cmd, want := range map[string]string{
		`"no end`:                  "unterminated",
		`"no such program xyz" up`: "no such program xyz",
	} {
		t.Setenv(brand.EnvPrefix+"TUNNEL_CMD", cmd)
		tun := buildTunnel(t.Context(), io.Discard, webUISurface{localURL: "http://127.0.0.1:1"})
		for start := time.Now(); tun.status().Problem == "" && time.Since(start) < 10*time.Second; time.Sleep(5 * time.Millisecond) {
		}
		if st := tun.status(); !strings.Contains(st.Problem, want) || !st.NoPassword || st.URL != "" {
			t.Errorf("%s: %+v", cmd, st)
		}
		tun.close(io.Discard)
	}
}

// Only on and off decide. Before, "true" switched the protection off.
func TestTheOwnersWordOnTokenAndPassword(t *testing.T) {
	for word, want := range map[string]bool{"": true, "true": true, "on": true, "maybe": true, "off": false, "0": false} {
		t.Setenv(brand.EnvPrefix+"WEB_PASSWORD_STRICT", word)
		w := webui.New(nil, nil, "tok")
		w.SetAllowedHosts("demo.trycloudflare.com")
		ownersStrictness(w)
		if w.PasswordStrict() != want {
			t.Errorf("%q: strict is %v", word, w.PasswordStrict())
		}
	}
}
