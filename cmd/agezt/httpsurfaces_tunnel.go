// SPDX-License-Identifier: MIT

package main

// WebUI tunnel: buildTunnel + the tunnel target / public URL helpers
// (tunnelTargetFromEnv, sameURLTarget, publicURLHost, tunnelNotice,
// urlWithToken, addrToURL). Carved out of httpsurfaces.go during the
// Day 161 god-file split.
// Public API unchanged.

import (
	"context"
	"fmt"
	"io"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/pluginapi"
	"github.com/agezt/agezt/kernel/controlplane"
	"github.com/agezt/agezt/kernel/tunnel"
)

// openTunnel is the tunnel that this daemon keeps open.
type openTunnel struct {
	desc   string // for the start banner
	status func() *controlplane.TunnelInfo
	stop   func()
	closed chan struct{} // the program is gone
}

// info is nil when there is no tunnel.
func (t *openTunnel) info() *controlplane.TunnelInfo {
	if t == nil {
		return nil
	}
	return t.status()
}

// close ends the tunnel. The program must not outlive this one: it leaves the port open to
// everybody.
func (t *openTunnel) close(stdout io.Writer) {
	if t == nil {
		return
	}
	t.stop()
	select {
	case <-t.closed:
	case <-time.After(10 * time.Second):
		fmt.Fprintf(stdout, "  tunnel: its program did not end\n")
	}
}

// buildTunnel starts it; nil means that none is wanted.
//
//	AGEZT_TUNNEL         provider preset: cloudflare/cloudflared | ngrok | tailscale | tailscale-funnel
//	AGEZT_TUNNEL_CMD     explicit command (quotes keep blanks), overrides the preset
//	AGEZT_TUNNEL_TARGET  local URL to expose (default: the Web UI, else REST, addr)
func buildTunnel(ctx context.Context, stdout io.Writer, web webUISurface) *openTunnel {
	provider := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "TUNNEL"))
	cmdStr := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "TUNNEL_CMD"))
	if provider == "" && cmdStr == "" {
		return nil
	}

	target := tunnelTargetFromEnv(web)
	targetsWebUI := target != "" && sameURLTarget(target, web.localURL)
	service := provider
	if cmdStr != "" {
		service = "custom command"
	}

	cfg := tunnel.Config{
		Provider:  provider,
		TargetURL: target,
		OnURL: func(found tunnel.Address) {
			fmt.Fprint(stdout, tunnelNotice(found, web, targetsWebUI))
		},
		OnProblem: func(problem string) {
			fmt.Fprintf(stdout, "  tunnel           : not working: %s  [it is tried again until it works]\n", problem)
		},
	}
	info := func() controlplane.TunnelInfo {
		return controlplane.TunnelInfo{Service: service, Target: target, Console: targetsWebUI, NoPassword: targetsWebUI && !web.hasPassword(),
			NeedsToken: targetsWebUI && web.needsToken()}
	}
	refused := func(err error) *openTunnel {
		// It is still shown in `agt status`: somebody waits for it.
		fmt.Fprintf(stdout, "  tunnel           : disabled (%v)\n", err)
		closed := make(chan struct{})
		close(closed)
		return &openTunnel{stop: func() {}, closed: closed, status: func() *controlplane.TunnelInfo {
			now := info()
			now.Problem = err.Error()
			return &now
		}}
	}
	if cmdStr != "" {
		var err error
		if cfg.Command, err = pluginapi.SplitCommand(cmdStr); err != nil {
			return refused(fmt.Errorf("%sTUNNEL_CMD: %w", brand.EnvPrefix, err))
		}
	}
	tun, err := tunnel.New(cfg)
	if err != nil {
		return refused(err)
	}
	ctx, stop := context.WithCancel(ctx)
	opened := &openTunnel{stop: stop, closed: make(chan struct{}), status: func() *controlplane.TunnelInfo {
		now, st := info(), tun.Status()
		now.URL, now.Guessed, now.Problem = st.URL, st.Guessed, st.Problem
		return &now
	}}
	go func() {
		defer close(opened.closed)
		tun.Start(ctx)
	}()

	opened.desc = fmt.Sprintf("%s → exposing %s (the address prints here once connected; also in `%s status`)", service, target, brand.CLI)
	if target == "" {
		opened.desc = fmt.Sprintf("%s (no local target derived)", service)
	}
	return opened
}

// tunnelNotice lets the console answer to a new address, and is what the log says of it.
func tunnelNotice(found tunnel.Address, web webUISurface, targetsWebUI bool) string {
	if !targetsWebUI {
		return fmt.Sprintf("  tunnel URL       : %s  [the service is now reachable through the tunnel]\n", found.URL)
	}
	if web.allowHost != nil {
		if h := publicURLHost(found.URL); h != "" {
			web.allowHost(h)
		}
	}
	password, strict := web.hasPassword(), web.isStrict() // allowHost may have made it strict
	public := found.URL
	needsToken := web.needsToken()
	if needsToken && !found.Guessed {
		public = urlWithToken(found.URL, web.token)
	}
	out := fmt.Sprintf("  tunnel URL       : %s  [the service is now reachable through the tunnel]\n", public)
	if found.Guessed {
		out += "  tunnel URL       : the command printed this address. If it is not the tunnel's, do not open it\n"
		if needsToken {
			out += "  tunnel auth      : add the ?token=… of the web ui line above to it\n"
		}
	}
	switch {
	case !password:
		out += "  tunnel auth      : WARNING Web UI password is not set; access is token-only\n"
	case strict:
		out += "  tunnel auth      : token and password are both required, also on this computer\n"
	default:
		out += "  tunnel auth      : the password alone opens it\n"
	}
	return out
}

func tunnelTargetFromEnv(web webUISurface) string {
	if target := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "TUNNEL_TARGET")); target != "" {
		return target
	}
	if web.localURL != "" {
		return web.localURL
	}
	if webAddr := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "WEB_ADDR")); webAddr != "" && !envDisabled(webAddr) {
		return addrToURL(webAddr)
	}
	if rest := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "REST_ADDR")); rest != "" && !envDisabled(rest) {
		return addrToURL(rest)
	}
	return ""
}

func sameURLTarget(a, b string) bool {
	return strings.EqualFold(strings.TrimRight(strings.TrimSpace(a), "/"), strings.TrimRight(strings.TrimSpace(b), "/"))
}

func publicURLHost(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" {
		return ""
	}
	return u.Host
}

func urlWithToken(raw, token string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Scheme == "" || u.Host == "" {
		return raw
	}
	if u.Path == "" {
		u.Path = "/"
	}
	q := u.Query()
	q.Set("token", token)
	u.RawQuery = q.Encode()
	return u.String()
}

// addrToURL turns a listen addr (host:port, or :port) into a loopback http URL.
func addrToURL(addr string) string {
	if strings.HasPrefix(addr, ":") {
		addr = "127.0.0.1" + addr
	}
	return "http://" + addr
}

// writeAPIListenToken persists the freshly-minted HTTP listen token to a 0600
// file under the daemon's base directory and returns a short prefix suitable
// for surfacing in the boot banner without leaking the full secret. Banner
// leak audit (VULN banner-token-leak): the FULL token must NEVER appear on
// stdout/stderr or anywhere a log-shipper / `journalctl` / `agt status` will
// scrape it. Callers are expected to embed `prefix` in the banner and point
// operators at the file path for the live secret. On a write failure we
// return the empty prefix AND the error so the caller can fail closed rather
// than print nothing and silently leave the operator without the secret.
