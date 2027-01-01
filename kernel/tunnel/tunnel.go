// SPDX-License-Identifier: MIT

// Package tunnel exposes a local Agezt HTTP service (the Web UI or REST API) to
// the public internet by supervising an operator-chosen tunnel binary —
// cloudflared, ngrok, Tailscale, or any custom command. It spawns the binary
// pointed at the local address, scans its output for the public URL it prints,
// surfaces that URL, restarts it with backoff if it drops, and tears the whole
// process tree down on shutdown.
//
// Why wrap an external binary rather than build a relay: a tunnel needs a public
// rendezvous server, which is exactly what cloudflared/ngrok/Tailscale already
// operate. Agezt already supervises external processes
// (plugins, coding agents), so this fits the model — and keeps the daemon's one
// dependency promise (net/os/exec only, no SDK). The operator stays in authority:
// nothing is exposed unless they configure a tunnel, and they pick the provider.
package tunnel

import (
	"bytes"
	"context"
	"fmt"
	"net/url"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/agezt/agezt/kernel/platform/sandbox"
)

// Config constructs a Tunnel.
type Config struct {
	// Provider is a built-in preset: "cloudflare"/"cloudflared", "ngrok",
	// "tailscale" (tailnet-only serve), or "tailscale-funnel" (public Funnel).
	// "custom" requires Command. Ignored when Command is set.
	Provider string
	// Command is an explicit command + args to run (overrides Provider), for any
	// tunnel binary not covered by a preset. The operator embeds the target.
	Command []string
	// TargetURL is the local service to expose, e.g. http://127.0.0.1:8787.
	// Required for a preset; the presets insert it into the command.
	TargetURL string
	// OnURL, if set, is called each time a new public address is discovered.
	OnURL func(Address)
	// OnProblem, if set, is called when the tunnel stops working or does not come
	// up: once until it works again, not for each attempt.
	OnProblem func(string)
}

// Address is where the tunnel says it can be reached.
type Address struct {
	URL string
	// Guessed says that an own command printed it. It may be a link to a web site, or
	// come from somebody's request, so nothing secret belongs into it.
	Guessed bool
}

// Status is how the tunnel does at the moment. Without an address and a problem it is
// starting, or its program does not say where it can be reached.
type Status struct {
	Address
	Problem string
}

// Tunnel supervises a tunnel subprocess and exposes the public URL it advertises.
type Tunnel struct {
	cmd       []string
	provider  string // "" for an own command
	run       runFunc
	onURL     func(Address)
	onProblem func(string)

	mu      sync.Mutex
	addr    Address
	known   bool // addr is on a domain for tunnels
	problem string
	told    bool          // the problem, since it last worked
	started time.Time     // the current run
	output  *sandbox.Tail // of the current run
}

// runFunc runs name+args until the process exits (or ctx is cancelled), calling
// onLine for every line the process writes to stdout or stderr, one at a time.
// Injectable so tests drive the supervisor without a real subprocess.
type runFunc func(ctx context.Context, name string, args []string, onLine func(string)) error

// supervisor backoff bounds.
const (
	minBackoff    = 1 * time.Second
	maxBackoff    = 2 * time.Minute  // the services refuse who asks too often
	healthyUptime = 30 * time.Second // a run lasting this long resets the backoff
)

// addressWithin is how long a preset may take to say its address.
var addressWithin = 30 * time.Second

// New builds a Tunnel from cfg. It resolves the command (explicit Command, or a
// provider preset around TargetURL) and errors if neither is usable.
func New(cfg Config) (*Tunnel, error) {
	cmd, err := buildCommand(cfg)
	if err != nil {
		return nil, err
	}
	t := &Tunnel{cmd: cmd, run: execRun, onURL: cfg.OnURL, onProblem: cfg.OnProblem}
	if len(cfg.Command) == 0 {
		t.provider = cmd[0]
	}
	return t, nil
}

// Status reports the current address, or what is wrong.
func (t *Tunnel) Status() Status {
	t.mu.Lock()
	defer t.mu.Unlock()
	return Status{Address: t.addr, Problem: t.problem}
}

// line takes one line of the program's output. It reports whether the program should be
// started again.
func (t *Tunnel) line(s string) (again bool) {
	_, _ = t.output.Write([]byte(s + "\n"))
	// A Quick Tunnel that Cloudflare has forgotten, such as while the computer slept,
	// never comes back, but cloudflared goes on trying.
	if t.provider == "cloudflared" && strings.Contains(s, "Register tunnel error from server side") && strings.Contains(s, "Unauthorized") {
		return true
	}
	at, known := findAddress(t.provider, s)
	found := Address{URL: at, Guessed: t.provider == ""}
	t.mu.Lock()
	// The first one counts: later lines tell of requests, which hold what others wrote.
	// Only while it starts, a link to a web site may come before the address.
	starting := nowFunc().Sub(t.started) < addressWithin
	fresh := at != "" && at != t.addr.URL &&
		(t.addr.URL == "" || known && !t.known && starting || t.provider == "ngrok" && ngrokStarted(s))
	if fresh {
		t.addr, t.known, t.problem, t.told = found, known, "", false
	}
	t.mu.Unlock()
	if fresh && t.onURL != nil {
		t.onURL(found)
	}
	return false
}

// fail notes what is wrong, with what the program said last. unlessFound leaves it if an
// address is known by now.
func (t *Tunnel) fail(what string, unlessFound bool) {
	if said := lastWords(t.output); said != "" {
		what += ": " + said
	}
	t.mu.Lock()
	if unlessFound && t.addr.URL != "" {
		t.mu.Unlock()
		return
	}
	t.addr, t.known, t.problem = Address{}, false, what
	tell := !t.told && t.onProblem != nil
	t.told = true
	t.mu.Unlock()
	if tell {
		t.onProblem(what)
	}
}

// Start supervises the tunnel until ctx is cancelled: it (re)spawns the binary,
// captures the public URL from its output, and restarts it with capped
// exponential backoff if it exits unexpectedly. Returns when ctx is done and the
// program has ended.
func (t *Tunnel) Start(ctx context.Context) {
	backoff := minBackoff
	for ctx.Err() == nil {
		start := nowFunc()
		t.runOnce(ctx)
		if ctx.Err() != nil {
			break
		}
		if nowFunc().Sub(start) >= healthyUptime {
			backoff = minBackoff // it ran a healthy while; treat the drop as fresh
		}
		select {
		case <-ctx.Done():
		case <-afterFunc(backoff):
		}
		backoff = min(backoff*2, maxBackoff)
	}
	t.mu.Lock()
	t.addr, t.problem = Address{}, ""
	t.mu.Unlock()
}

func (t *Tunnel) runOnce(ctx context.Context) {
	run, stop := context.WithCancel(ctx)
	defer stop()
	t.output, t.started = &sandbox.Tail{}, nowFunc()
	if t.provider != "" { // an own command may never say an address
		waited := make(chan struct{})
		late := time.AfterFunc(addressWithin, func() {
			defer close(waited)
			if run.Err() == nil {
				t.fail("no address yet", true)
			}
		})
		defer func() {
			if !late.Stop() {
				<-waited
			}
		}()
	}
	err := t.run(run, t.cmd[0], t.cmd[1:], func(s string) {
		if t.line(s) {
			stop()
		}
	})
	if ctx.Err() != nil {
		return
	}
	stop()
	what := t.cmd[0] + " is not running"
	if err != nil {
		what += " (" + err.Error() + ")"
	}
	t.fail(what, false)
}

// secretVars are what the tunnel programs get of the daemon's secrets.
var secretVars = []string{"NGROK_AUTHTOKEN", "TUNNEL_TOKEN", "TUNNEL_ORIGIN_CERT"}

var (
	query    = regexp.MustCompile(`([?&][A-Za-z_]+=)[^\s"'&]+`)
	longHex  = regexp.MustCompile(`[0-9a-fA-F]{32,}`) // the tokens of the console
	longWord = regexp.MustCompile(`[A-Za-z0-9_=-]{20,}`)
)

// withoutKeys hides what may let somebody in: ngrok repeats a wrong authtoken, and the
// address of a request may hold the token of the console.
func withoutKeys(s string) string {
	s = query.ReplaceAllString(s, "$1(hidden)")
	s = longHex.ReplaceAllString(s, "(hidden)")
	return longWord.ReplaceAllStringFunc(s, func(w string) string {
		if strings.ContainsFunc(w, unicode.IsDigit) && strings.ContainsFunc(w, unicode.IsUpper) && strings.ContainsFunc(w, unicode.IsLower) {
			return "(hidden)"
		}
		return w
	})
}

// lastWords is the end of the output as one line, without the secrets in it.
func lastWords(out *sandbox.Tail) string {
	secrets := map[string]string{}
	for _, name := range secretVars {
		if v := os.Getenv(name); v != "" {
			secrets[name] = v
		}
	}
	text := out.Text(secrets)
	if _, whole, found := strings.Cut(text, " "); found && len(text) > 900 {
		text = whole // the first word may be the end of a key that was cut
	}
	return strings.Join(strings.FieldsFunc(withoutKeys(text), func(r rune) bool {
		return unicode.IsSpace(r) || !unicode.IsPrint(r)
	}), " ")
}

// nowFunc and afterFunc are time.Now / time.After, overridable so tests exercise
// the supervisor's restart/backoff path without real sleeping.
var (
	nowFunc   = time.Now
	afterFunc = time.After
)

// buildCommand resolves a Config into a command + args.
func buildCommand(cfg Config) ([]string, error) {
	if len(cfg.Command) > 0 {
		return cfg.Command, nil
	}
	provider := strings.ToLower(strings.TrimSpace(cfg.Provider))
	switch provider {
	case "cloudflare", "cloudflared":
		target := strings.TrimSpace(cfg.TargetURL)
		if target == "" {
			return nil, fmt.Errorf("tunnel: a target URL is required for the %q preset", cfg.Provider)
		}
		// Quick Tunnel: no account needed, prints an https://*.trycloudflare.com URL.
		return []string{"cloudflared", "tunnel", "--url", target}, nil
	case "ngrok":
		target := strings.TrimSpace(cfg.TargetURL)
		if target == "" {
			return nil, fmt.Errorf("tunnel: a target URL is required for the %q preset", cfg.Provider)
		}
		// ngrok wants a host:port (or addr), not a full URL; logfmt to stdout so we
		// can scan the "url=" field.
		return []string{"ngrok", "http", stripScheme(target), "--log=stdout", "--log-format=logfmt"}, nil
	case "tailscale", "tailscale-serve":
		target := strings.TrimSpace(cfg.TargetURL)
		if target == "" {
			return nil, fmt.Errorf("tunnel: a target URL is required for the %q preset", cfg.Provider)
		}
		// Tailscale Serve shares the local service inside the operator's tailnet.
		return []string{"tailscale", "serve", target}, nil
	case "tailscale-funnel", "funnel":
		target := strings.TrimSpace(cfg.TargetURL)
		if target == "" {
			return nil, fmt.Errorf("tunnel: a target URL is required for the %q preset", cfg.Provider)
		}
		// Tailscale Funnel publishes the local service to the public internet.
		return []string{"tailscale", "funnel", target}, nil
	case "custom":
		return nil, fmt.Errorf("tunnel: AGEZT_TUNNEL=custom requires AGEZT_TUNNEL_CMD")
	case "":
		return nil, fmt.Errorf("tunnel: set AGEZT_TUNNEL to a provider (cloudflare|cloudflared|ngrok|tailscale|tailscale-funnel) or AGEZT_TUNNEL_CMD to a command")
	default:
		return nil, fmt.Errorf("tunnel: unknown provider %q (use cloudflare, cloudflared, ngrok, tailscale, tailscale-funnel, or AGEZT_TUNNEL_CMD)", cfg.Provider)
	}
}

// stripScheme reduces http(s)://host:port[/path] to host:port for binaries (ngrok)
// that take an address rather than a URL.
func stripScheme(u string) string {
	s := u
	if i := strings.Index(s, "://"); i >= 0 {
		s = s[i+3:]
	}
	if i := strings.IndexByte(s, '/'); i >= 0 {
		s = s[:i]
	}
	return s
}

// urlRe matches an https URL up to the first whitespace/quote/bracket.
var urlRe = regexp.MustCompile(`https://[^\s"'<>|]+`)

// domains are where the services put tunnels, by the program of the preset.
var domains = map[string][]string{
	"cloudflared": {"trycloudflare.com"},
	"ngrok":       {"ngrok.io", "ngrok.app", "ngrok.dev", "ngrok.pizza", "ngrok-free.app", "ngrok-free.dev", "ngrok-free.pizza"},
	"tailscale":   {"ts.net"},
	"":            {"loca.lt", "lhr.life", "serveo.net", "devtunnels.ms"}, // only by an own command
}

// notTunnels are the addresses at which the services themselves can be reached.
var notTunnels = []string{"api.trycloudflare.com", "cloudflare.com", "ngrok.com", "tailscale.com", "localhost.run", "github.com"}

// ngrokStarted reports the line in which ngrok says its address, also if the domain is
// one's own.
func ngrokStarted(line string) bool { return strings.Contains(line, `msg="started tunnel"`) }

// findAddress finds the public address of the tunnel in one line of its program's output,
// without a path; known says that it is on a domain for tunnels. All of these programs
// also print links to terms, help and sign-up pages, so a preset is only believed on a
// domain of its service.
func findAddress(provider, line string) (address string, known bool) {
	if strings.Contains(line, "dest=") { // how cloudflared tells of a request
		return "", false
	}
	for _, i := range urlRe.FindAllStringIndex(line, -1) {
		if i[0] > 0 && line[i[0]-1] == '/' { // in the path of a request
			continue
		}
		m := line[i[0]:i[1]]
		u, err := url.Parse(strings.TrimRight(m, ".,);]"))
		if err != nil || u.Host == "" || within(u.Hostname(), notTunnels) {
			continue
		}
		at := "https://" + u.Host
		if provider == "ngrok" && ngrokStarted(line) {
			return at, true
		}
		for program, names := range domains {
			if (provider == "" || provider == program) && within(u.Hostname(), names) {
				return at, true
			}
		}
		if provider == "" && address == "" {
			address = at
		}
	}
	return address, false
}

// within reports whether host is one of names or below one.
func within(host string, names []string) bool {
	host = strings.ToLower(host)
	for _, name := range names {
		if host == name || strings.HasSuffix(host, "."+name) {
			return true
		}
	}
	return false
}

// execRun is the production runFunc: it spawns the binary, reads its merged
// stdout+stderr line by line, and ends it with everything it started when ctx is
// cancelled or this process ends.
func execRun(ctx context.Context, name string, args []string, onLine func(string)) error {
	cmd := sandbox.CommandContext(ctx, name, args...)
	// The tunnel binary gets its own credential variables and nothing else
	// secret-shaped from the daemon.
	cmd.Env = sandbox.HelperEnv(secretVars...)
	cmd.Cancel = func() error { sandbox.KillTree(cmd); return nil }
	// A program that it started may keep the output open.
	cmd.WaitDelay = 5 * time.Second
	out := &lines{each: onLine}
	cmd.Stdout, cmd.Stderr = out, out
	end, err := sandbox.StartTied(cmd)
	if err != nil {
		return err
	}
	defer end()
	err = cmd.Wait()
	out.flush()
	return err
}

// maxLine is how much of a line is kept.
const maxLine = 64 << 10

// lines hands on what is written to it line by line.
type lines struct {
	each func(string)
	buf  []byte
}

func (l *lines) Write(p []byte) (int, error) {
	n := len(p)
	for {
		i := bytes.IndexByte(p, '\n')
		part := p
		if i >= 0 {
			part = p[:i]
		}
		l.buf = append(l.buf, part[:min(len(part), maxLine-len(l.buf))]...)
		if i < 0 {
			return n, nil
		}
		l.flush()
		p = p[i+1:]
	}
}

func (l *lines) flush() {
	if len(l.buf) > 0 {
		l.each(string(l.buf))
	}
	l.buf = l.buf[:0]
}
