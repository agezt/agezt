// SPDX-License-Identifier: MIT

package chrome

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/agezt/agezt/kernel/netguard"
)

// proxy carries the browser's traffic and dials only what the guard allows. The guard sees
// the address that is dialed, so a name that points somewhere else a moment later does not
// pass either.
type proxy struct {
	dial   func(ctx context.Context, network, addr string) (net.Conn, error)
	server *http.Server
	addr   string
	client *http.Transport
	asked  atomic.Bool // for anything

	mu      sync.Mutex
	refused map[string]string // host:port that the guard refused -> why
	tunnels map[net.Conn]bool
	closed  bool
}

func startProxy(guard *netguard.Guard) (*proxy, error) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	p := &proxy{dial: guard.Dialer(20 * time.Second).DialContext, addr: l.Addr().String(), tunnels: map[net.Conn]bool{}, refused: map[string]string{}}
	p.client = &http.Transport{DialContext: p.dial, DisableCompression: true, ResponseHeaderTimeout: 2 * time.Minute}
	p.server = &http.Server{Handler: p, ReadHeaderTimeout: 30 * time.Second}
	go func() { _ = p.server.Serve(l) }()
	return p, nil
}

func (p *proxy) close() {
	_ = p.server.Close()
	p.client.CloseIdleConnections()
	p.mu.Lock()
	defer p.mu.Unlock()
	p.closed = true
	for c := range p.tunnels {
		_ = c.Close()
	}
}

// refusal says why the guard refused the host of an address, or "".
func (p *proxy) refusal(u *url.URL) string {
	if p == nil {
		return ""
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.refused[hostPort(u.Host, u.Scheme)]
}

func hostPort(host, scheme string) string {
	if _, _, err := net.SplitHostPort(host); err == nil {
		return strings.ToLower(host)
	}
	port := "80"
	if scheme == "https" || scheme == "wss" {
		port = "443"
	}
	return strings.ToLower(net.JoinHostPort(strings.Trim(host, "[]"), port))
}

func (p *proxy) fail(w http.ResponseWriter, host string, err error) {
	var blocked *netguard.BlockedError
	if errors.As(err, &blocked) {
		p.mu.Lock()
		p.refused[hostPort(host, "http")] = blocked.IP + " (" + blocked.Reason + ")"
		p.mu.Unlock()
		http.Error(w, "AGEZT does not open this address: "+blocked.Reason, http.StatusForbidden)
		return
	}
	http.Error(w, "AGEZT could not reach "+host, http.StatusBadGateway)
}

// hopHeaders belong to one connection and are not passed on.
var hopHeaders = []string{"Connection", "Proxy-Connection", "Keep-Alive", "Proxy-Authenticate", "Proxy-Authorization", "Te", "Trailer", "Transfer-Encoding", "Upgrade"}

func (p *proxy) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	p.asked.Store(true)
	if r.Method == http.MethodConnect {
		p.tunnel(w, r)
		return
	}
	if !r.URL.IsAbs() || r.URL.Scheme != "http" {
		http.Error(w, "only for the browser of AGEZT", http.StatusBadRequest)
		return
	}
	out := r.Clone(r.Context())
	out.RequestURI = ""
	for _, h := range hopHeaders {
		out.Header.Del(h)
	}
	res, err := p.client.RoundTrip(out)
	if err != nil {
		p.fail(w, r.URL.Host, err)
		return
	}
	defer res.Body.Close()
	for _, h := range hopHeaders {
		res.Header.Del(h)
	}
	for k, v := range res.Header {
		w.Header()[k] = v
	}
	w.WriteHeader(res.StatusCode)
	flush := http.NewResponseController(w)
	buf := make([]byte, 32<<10)
	for {
		n, err := res.Body.Read(buf)
		if n > 0 {
			if _, werr := w.Write(buf[:n]); werr != nil {
				return
			}
			_ = flush.Flush() // events of a page that stays open come at once
		}
		if err != nil {
			return
		}
	}
}

func (p *proxy) tunnel(w http.ResponseWriter, r *http.Request) {
	up, err := p.dial(r.Context(), "tcp", r.Host)
	if err != nil {
		p.fail(w, r.Host, err)
		return
	}
	defer up.Close()
	hj, ok := w.(http.Hijacker)
	if !ok {
		http.Error(w, "no tunnel", http.StatusInternalServerError)
		return
	}
	down, rw, err := hj.Hijack()
	if err != nil {
		return
	}
	defer down.Close()
	if !p.keep(down, up) {
		return
	}
	defer p.drop(down, up)
	if _, err := io.WriteString(down, "HTTP/1.1 200 Connection established\r\n\r\n"); err != nil {
		return
	}
	done := make(chan struct{}, 2)
	go func() { _, _ = io.Copy(up, rw); done <- struct{}{} }()
	go func() { _, _ = io.Copy(down, up); done <- struct{}{} }()
	<-done
}

func (p *proxy) keep(conns ...net.Conn) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return false
	}
	for _, c := range conns {
		p.tunnels[c] = true
	}
	return true
}

func (p *proxy) drop(conns ...net.Conn) {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, c := range conns {
		delete(p.tunnels, c)
	}
}
