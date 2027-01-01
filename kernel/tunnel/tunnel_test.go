// SPDX-License-Identifier: MIT

package tunnel

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/platform/sandbox"
)

func TestBuildCommand(t *testing.T) {
	cases := []struct {
		name    string
		cfg     Config
		want    []string
		err     bool
		errText string
	}{
		{name: "cloudflared preset", cfg: Config{Provider: "cloudflared", TargetURL: "http://127.0.0.1:8787"},
			want: []string{"cloudflared", "tunnel", "--url", "http://127.0.0.1:8787"}},
		{name: "cloudflare alias", cfg: Config{Provider: "cloudflare", TargetURL: "http://127.0.0.1:8787"},
			want: []string{"cloudflared", "tunnel", "--url", "http://127.0.0.1:8787"}},
		{name: "ngrok preset strips scheme", cfg: Config{Provider: "ngrok", TargetURL: "http://127.0.0.1:8800/api"},
			want: []string{"ngrok", "http", "127.0.0.1:8800", "--log=stdout", "--log-format=logfmt"}},
		{name: "tailscale serve preset", cfg: Config{Provider: "tailscale", TargetURL: "http://127.0.0.1:8787"},
			want: []string{"tailscale", "serve", "http://127.0.0.1:8787"}},
		{name: "tailscale funnel preset", cfg: Config{Provider: "tailscale-funnel", TargetURL: "http://127.0.0.1:8787"},
			want: []string{"tailscale", "funnel", "http://127.0.0.1:8787"}},
		{name: "explicit command wins", cfg: Config{Command: []string{"mytunnel", "--port", "9000"}, Provider: "cloudflared"},
			want: []string{"mytunnel", "--port", "9000"}},
		{name: "custom provider requires explicit command", cfg: Config{Provider: "custom", TargetURL: "http://127.0.0.1:8787"}, err: true,
			errText: "AGEZT_TUNNEL=custom requires AGEZT_TUNNEL_CMD"},
		{name: "custom provider with explicit command", cfg: Config{Command: []string{"mytunnel", "--port", "9000"}, Provider: "custom"},
			want: []string{"mytunnel", "--port", "9000"}},
		{name: "preset needs target", cfg: Config{Provider: "cloudflared"}, err: true},
		{name: "unknown provider", cfg: Config{Provider: "frpc", TargetURL: "http://x"}, err: true},
		{name: "empty provider, no command", cfg: Config{TargetURL: "http://x"}, err: true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got, err := buildCommand(c.cfg)
			if c.err {
				if err == nil {
					t.Fatalf("want error, got cmd %v", got)
				}
				if c.errText != "" && !strings.Contains(err.Error(), c.errText) {
					t.Fatalf("error %q does not contain %q", err.Error(), c.errText)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if !reflect.DeepEqual(got, c.want) {
				t.Errorf("got %v, want %v", got, c.want)
			}
		})
	}
}

func TestFindAddress(t *testing.T) {
	const terms = "Thank you for trying Cloudflare Tunnel. (…) subject to the Cloudflare Online Services Terms of Use (https://www.cloudflare.com/website-terms/), and"
	for _, c := range []struct {
		provider, line, want string
		known                bool
	}{
		{"cloudflared", "|  https://happy-tree-1234.trycloudflare.com  |", "https://happy-tree-1234.trycloudflare.com", true},
		{"cloudflared", terms, "", false},
		{"cloudflared", `failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp: lookup`, "", false},
		{"cloudflared", "https://trycloudflare.com.evil.example", "", false},
		{"cloudflared", `ERR Request failed error="context canceled" dest=https://x.trycloudflare.com/?token=k`, "", false},
		{"ngrok", `t=2026-06-08 lvl=info msg="started tunnel" url=https://abcd.ngrok-free.app`, "https://abcd.ngrok-free.app", true},
		{"ngrok", `lvl=info msg="started tunnel" url=https://my.own.example`, "https://my.own.example", true},
		{"ngrok", "ERROR:  Sign up for an account: https://dashboard.ngrok.com/signup", "", false},
		{"ngrok", "ERROR:  https://my.own.example", "", false},
		{"tailscale", "Available on: https://agezt.tail000.ts.net/", "https://agezt.tail000.ts.net", true},
		{"tailscale", "https://login.tailscale.com/f/serve?node=abc", "", false},
		{"tailscale", "https://www.assets.net/", "", false},
		// An own command.
		{"", terms, "", false},
		{"", "visit https://help.example/ or use https://x.trycloudflare.com now", "https://x.trycloudflare.com", true},
		{"", "your url is: https://x.loca.lt", "https://x.loca.lt", true},
		{"", "forwarding to https://my.custom.example:8443/path).", "https://my.custom.example:8443", false},
		{"", "https://a.example https://b.example", "https://a.example", false},
		{"", "https://[bad", "", false},
		{"", "GET /https://x.trycloudflare.com", "", false},
		{"", "no url here", "", false},
		{"", "http://insecure.example only http is ignored", "", false},
	} {
		if got, known := findAddress(c.provider, c.line); got != c.want || known != c.known {
			t.Errorf("%s %q: %q %v, want %q", c.provider, c.line, got, known, c.want)
		}
	}
}

func TestWithoutKeys(t *testing.T) {
	hex := strings.Repeat("0a1b", 12)
	for _, line := range []string{"GET /?token=" + hex, "GET /events?a=1&st=short", hex} {
		if got := withoutKeys(line); strings.Contains(got, hex[:8]) || strings.Contains(got, "short") {
			t.Error(got)
		}
	}
	out := &sandbox.Tail{}
	_, _ = out.Write([]byte("GET /?token=0a1b0a1b " + strings.Repeat("word ", 199))) // cut within the token
	if got := lastWords(out); strings.Contains(got, "0a1b") || !strings.Contains(got, "word") {
		t.Error(got)
	}
	const line = `dest=https://x.example/?token=abc error="authtoken 2aBcDefGhIjKlMnOpQrSt_7x is wrong, see happy-tree-1234-and-more-words"`
	if got := withoutKeys(line); got != `dest=https://x.example/?token=(hidden) error="authtoken (hidden) is wrong, see happy-tree-1234-and-more-words"` {
		t.Error(got)
	}
}

// What cloudflared says before the address must not be taken for it: AGEZT showed the
// terms of use as its own address, with the token of the console in it.
func TestTheAddressIsNotTheFirstLinkThatIsPrinted(t *testing.T) {
	var shown []Address
	tu, err := New(Config{Provider: "cloudflare", TargetURL: "http://127.0.0.1:1", OnURL: func(a Address) { shown = append(shown, a) }})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	tu.run = func(_ context.Context, _ string, _ []string, onLine func(string)) error {
		onLine("INF Terms of Use (https://www.cloudflare.com/website-terms/), and")
		onLine("INF |  https://demo.trycloudflare.com  |")
		// What others write into requests is printed, too.
		onLine("INF GET http://demo/https://evil.trycloudflare.com")
		if got := tu.Status(); got.URL != "https://demo.trycloudflare.com" || got.Problem != "" {
			t.Errorf("status %+v", got)
		}
		cancel()
		return nil
	}
	tu.Start(ctx)
	if want := []Address{{URL: "https://demo.trycloudflare.com"}}; !reflect.DeepEqual(shown, want) {
		t.Errorf("shown %v", shown)
	}
}

func TestWhichAddressCounts(t *testing.T) {
	type step struct{ line, want string }
	for provider, steps := range map[string][]step{
		"": {
			{"see https://first.example", "https://first.example"},
			{"see https://second.example", "https://first.example"},
			{"at https://x.ngrok.app", "https://x.ngrok.app"},
			{"see https://third.example", "https://x.ngrok.app"},
			{"GET https://y.ngrok.app", "https://x.ngrok.app"},
		},
		"ngrok": {
			{`msg="started tunnel" url=https://x.ngrok.app`, "https://x.ngrok.app"},
			{"GET https://z.ngrok.app", "https://x.ngrok.app"},
			{`msg="started tunnel" url=https://y.ngrok.app`, "https://y.ngrok.app"}, // it connected again
		},
	} {
		tu := &Tunnel{provider: provider, output: &sandbox.Tail{}, started: time.Now()}
		for _, s := range steps {
			tu.line(s.line)
			if got := tu.Status(); got.URL != s.want || got.Guessed != (provider == "") {
				t.Errorf("%q after %q: %+v", provider, s.line, got)
			}
		}
	}
}

// Later, a link in a log line is somebody's request.
func TestAVisitorDoesNotChangeTheAddress(t *testing.T) {
	tu := &Tunnel{output: &sandbox.Tail{}, started: time.Now().Add(-time.Hour)}
	tu.line("ready at https://my.own.example")
	tu.line("GET https://evil.trycloudflare.com")
	if got := tu.Status().URL; got != "https://my.own.example" {
		t.Error(got)
	}
}

func TestAnAddressThatCameInTimeStays(t *testing.T) {
	tu := &Tunnel{provider: "ngrok", output: &sandbox.Tail{}}
	tu.line(`msg="started tunnel" url=https://x.ngrok.app`)
	tu.fail("no address yet", true)
	if got := tu.Status(); got.URL == "" || got.Problem != "" {
		t.Errorf("%+v", got)
	}
}

func TestWhatIsWrongIsSaidOnce(t *testing.T) {
	defer func() { afterFunc = time.After }()
	afterFunc = func(time.Duration) <-chan time.Time { return time.After(0) }
	t.Setenv("NGROK_AUTHTOKEN", "secret-token")
	var told []string
	tu, err := New(Config{Provider: "ngrok", TargetURL: "http://127.0.0.1:1", OnProblem: func(p string) { told = append(told, p) }})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	runs := 0
	tu.run = func(_ context.Context, _ string, _ []string, onLine func(string)) error {
		runs++
		switch runs {
		case 1:
			onLine("ERROR: the token secret-token\tis wrong\x1b")
			return errors.New("exit status 1")
		case 2:
			if got := tu.Status().Problem; !strings.Contains(got, "is wrong") {
				t.Errorf("while it is tried again: %q", got)
			}
		case 3:
			onLine(`msg="started tunnel" url=https://x.ngrok.app`)
		case 4:
			cancel()
		}
		return nil
	}
	tu.Start(ctx)
	if want := []string{"ngrok is not running (exit status 1): ERROR: the token (NGROK_AUTHTOKEN) is wrong", `ngrok is not running: msg="started tunnel" url=https://x.ngrok.app`}; !reflect.DeepEqual(told, want) {
		t.Errorf("told %q", told)
	}
	if got := tu.Status(); got != (Status{}) {
		t.Errorf("at the end: %+v", got)
	}
}

func TestAPresetWithoutAnAddress(t *testing.T) {
	defer func(d time.Duration) { addressWithin = d }(addressWithin)
	addressWithin = 10 * time.Millisecond
	told := make(chan string, 1)
	tu, err := New(Config{Provider: "tailscale", TargetURL: "http://127.0.0.1:1", OnProblem: func(p string) { told <- p }})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	tu.run = func(ctx context.Context, _ string, _ []string, onLine func(string)) error {
		onLine("Serve is not enabled on your tailnet. To enable, visit: https://login.tailscale.com/f/serve")
		if got := <-told; !strings.HasPrefix(got, "no address yet: Serve is not enabled") {
			t.Errorf("told %q", got)
		}
		cancel()
		return nil
	}
	tu.Start(ctx)
}

// cloudflared goes on trying with a Quick Tunnel that no longer exists.
func TestAForgottenQuickTunnelIsStartedAgain(t *testing.T) {
	defer func() { afterFunc = time.After }()
	afterFunc = func(time.Duration) <-chan time.Time { return time.After(0) }
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	runs := 0
	tu := &Tunnel{cmd: []string{"cloudflared"}, provider: "cloudflared"}
	tu.run = func(ctx context.Context, _ string, _ []string, onLine func(string)) error {
		if runs++; runs == 2 {
			cancel()
			return nil
		}
		onLine(`ERR Register tunnel error from server side error="Unauthorized: Tunnel not found" connIndex=0`)
		select {
		case <-ctx.Done():
		case <-time.After(5 * time.Second):
			t.Error("it goes on")
			cancel()
		}
		return nil
	}
	tu.Start(ctx)
	if runs != 2 {
		t.Errorf("%d runs", runs)
	}
}

func TestLines(t *testing.T) {
	var got []string
	l := &lines{each: func(s string) { got = append(got, s) }}
	long := strings.Repeat("x", maxLine)
	for _, part := range []string{"one\ntw", "o\n\n", long, "more", "\nend"} {
		if n, err := l.Write([]byte(part)); n != len(part) || err != nil {
			t.Fatal(n, err)
		}
	}
	l.flush()
	if want := []string{"one", "two", long, "end"}; !reflect.DeepEqual(got, want) {
		t.Errorf("%d lines", len(got))
	}
}

func TestStripScheme(t *testing.T) {
	for in, want := range map[string]string{
		"http://127.0.0.1:8787":      "127.0.0.1:8787",
		"https://host:9000/path?q=1": "host:9000",
		"127.0.0.1:8800":             "127.0.0.1:8800",
	} {
		if got := stripScheme(in); got != want {
			t.Errorf("stripScheme(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestNew_ErrorsWithoutConfig(t *testing.T) {
	if _, err := New(Config{}); err == nil {
		t.Error("New with empty config must error")
	}
	tu, err := New(Config{Provider: "cloudflared", TargetURL: "http://127.0.0.1:8787"})
	if err != nil {
		t.Fatal(err)
	}
	if len(tu.cmd) == 0 || tu.cmd[0] != "cloudflared" {
		t.Errorf("cmd = %v, want cloudflared command", tu.cmd)
	}
}

// The supervisor captures the URL the process advertises.
func TestStart_CapturesURL(t *testing.T) {
	tu := &Tunnel{cmd: []string{"fake"}, run: func(ctx context.Context, _ string, _ []string, onLine func(string)) error {
		onLine("starting…")
		onLine("|  https://demo.trycloudflare.com  |")
		<-ctx.Done() // stay "running" until shutdown
		return nil
	}}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { tu.Start(ctx); close(done) }()

	waitFor(t, func() bool { return tu.Status().URL == "https://demo.trycloudflare.com" })
	cancel()
	<-done
	if tu.Status().URL != "" {
		t.Errorf("URL should clear after shutdown, got %q", tu.Status().URL)
	}
}

// The supervisor restarts the binary when it exits unexpectedly, and the backoff
// sleep is injected so the test doesn't actually wait.
func TestStart_RestartsOnExit(t *testing.T) {
	defer func() { afterFunc = time.After }()
	afterFunc = func(time.Duration) <-chan time.Time {
		ch := make(chan time.Time, 1)
		ch <- time.Time{} // fire immediately — no real sleep
		return ch
	}

	var calls int32
	ctx, cancel := context.WithCancel(context.Background())
	tu := &Tunnel{cmd: []string{"fake"}, run: func(ctx context.Context, _ string, _ []string, onLine func(string)) error {
		n := atomic.AddInt32(&calls, 1)
		if n < 3 {
			return nil // exit immediately → supervisor should restart
		}
		onLine("url=https://stable.ngrok-free.app")
		<-ctx.Done()
		return nil
	}}
	done := make(chan struct{})
	go func() { tu.Start(ctx); close(done) }()

	waitFor(t, func() bool {
		return atomic.LoadInt32(&calls) >= 3 && tu.Status().URL == "https://stable.ngrok-free.app"
	})
	cancel()
	<-done
}

func waitFor(t *testing.T, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if cond() {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("condition not met within deadline")
}
