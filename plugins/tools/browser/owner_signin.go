// SPDX-License-Identifier: MIT

package browser

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"golang.org/x/net/publicsuffix"

	"github.com/agezt/agezt/kernel/contract/browserapi"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/plugins/tools/browser/chrome"
)

// Desk opens a window in which the owner signs in for the agents, before one needs it.
// Nobody is asked: the owner did ask for it.
type Desk struct {
	tool   *ActionTool // nil when agents have no browser
	ctx    context.Context
	cancel context.CancelFunc
	done   sync.WaitGroup

	mu   sync.Mutex
	last *browserapi.SignInWindow
}

var _ browserapi.OwnerSignIn = (*Desk)(nil)

// NewDesk returns the desk for the browser that agents use, which may be nil.
func NewDesk(tool *ActionTool) *Desk {
	ctx, cancel := context.WithCancel(context.Background())
	return &Desk{tool: tool, ctx: ctx, cancel: cancel}
}

// Close closes an open window and waits until its session is whole again.
func (d *Desk) Close() {
	d.mu.Lock() // no window starts after this
	d.cancel()
	d.mu.Unlock()
	d.done.Wait()
}

func (d *Desk) unavailable() string {
	switch {
	case d.tool == nil:
		return "Agents have no browser. Turn on Browser Actions in the Config Center and restart AGEZT."
	case d.tool.DriverPath != "":
		return "Agents use a Playwright driver here, which has no window to sign in."
	case d.tool.canSignIn():
		return ""
	case runtime.GOOS == "darwin":
		return "This does not work on a Mac yet."
	default:
		return "AGEZT runs without a screen here, so nobody could see the window."
	}
}

// Desk implements browserapi.OwnerSignIn.
func (d *Desk) Desk() browserapi.SignInDesk {
	d.mu.Lock()
	defer d.mu.Unlock()
	out := browserapi.SignInDesk{Computer: computerName(), Unavailable: d.unavailable()}
	if d.last != nil {
		last := *d.last
		out.Last = &last
	}
	return out
}

// Open implements browserapi.OwnerSignIn.
func (d *Desk) Open(ctx context.Context, address, session string) (browserapi.SignInWindow, error) {
	none := browserapi.SignInWindow{}
	if why := d.unavailable(); why != "" {
		return none, errors.New(why)
	}
	if address = strings.TrimSpace(address); address == "" {
		return none, errors.New("the address of the site is missing")
	}
	if !strings.Contains(address, "://") {
		address = "https://" + address
	}
	if session = strings.TrimSpace(session); session == "" {
		session = sessionFor(address)
	}
	dir, site, err := d.tool.signInAt(ctx, address, session)
	if err != nil {
		return none, err
	}

	d.mu.Lock()
	defer d.mu.Unlock()
	if d.ctx.Err() != nil {
		return none, errors.New("AGEZT is shutting down")
	}
	if d.last != nil && d.last.Open {
		return none, fmt.Errorf("the window for %s is still open on %s; close it first", d.last.Site, computerName())
	}
	if chrome.InUse(dir) {
		return none, browserapi.ErrInUse
	}
	window := &browserapi.SignInWindow{Session: session, Site: site, OpenedMS: time.Now().UnixMilli(), Open: true}
	d.last = window
	d.done.Go(func() {
		err := d.tool.waitForSignIn(d.ctx, address, dir, site) // not ctx: that one ends with the answer
		d.mu.Lock()
		defer d.mu.Unlock()
		window.Open = false
		if err != nil {
			window.Problem = err.Error()
		}
	})
	return *window, nil
}

// sessionFor names a session after its site.
func sessionFor(address string) string {
	u, err := url.Parse(address)
	if err != nil {
		return ""
	}
	name := strings.Map(func(r rune) rune {
		if validBrowserSessionID("x" + string(r)) {
			return r
		}
		return '-'
	}, strings.ToLower(u.Hostname()))
	name = strings.Trim(name, ".-")
	return name[:min(len(name), 80)]
}

// sameSite reports whether a sign-in at one host counts at the other, as accounts.example.com
// does for mail.example.com.
func sameSite(a, b string) bool {
	host := func(s string) string {
		u, err := url.Parse("//" + s)
		if err != nil {
			return ""
		}
		name := strings.ToLower(u.Hostname())
		if own, err := publicsuffix.EffectiveTLDPlusOne(name); err == nil && strings.ContainsFunc(name, func(r rune) bool { return r >= 'a' && r <= 'z' }) {
			return own
		}
		return name
	}
	x := host(a)
	return x != "" && x == host(b)
}

func onSite(page, site string) bool {
	u, err := url.Parse(page)
	return err == nil && sameSite(u.Host, site)
}

// signedIn finds the session, used last, in which the person opened the site of one of the
// pages to sign in.
func (t *ActionTool) signedIn(pages ...string) (session, site string) {
	if t.SessionRoot == "" {
		return "", ""
	}
	entries, _ := os.ReadDir(t.SessionRoot)
	var used int64
	for _, e := range entries {
		dir, err := t.sessionDir(e.Name())
		if err != nil {
			continue
		}
		for _, in := range readSignIns(dir) {
			if in.UnixMS > used && slices.ContainsFunc(pages, func(p string) bool { return onSite(p, in.Site) }) {
				used, session, site = in.UnixMS, e.Name(), in.Site
			}
		}
	}
	return session, site
}

// tellSignedIn tells an agent that opened a page as a stranger that the person signed in
// there. Nothing else would: it cannot list the sessions. A session with a name that the
// agent made up is a stranger too, and models often start with one.
func (t *ActionTool) tellSignedIn(answer string, in actionInput, finalURL string) string {
	opened := "without a sign-in"
	switch in.Profile {
	case actionProfileIsolated:
	case actionProfileSession:
		dir, err := t.sessionDir(in.SessionID)
		if err != nil || slices.ContainsFunc(readSignIns(dir), func(s browserapi.SignIn) bool {
			return onSite(in.URL, s.Site) || onSite(finalURL, s.Site)
		}) {
			return answer
		}
		opened = "in a session in which the person did not sign in"
	default: // the person's own browser
		return answer
	}
	session, site := t.signedIn(in.URL, finalURL)
	if session == "" {
		return answer
	}
	var out map[string]any
	if json.Unmarshal([]byte(answer), &out) != nil {
		return answer
	}
	out["signed_in_session"] = "This page was opened " + opened + ". The person was in a window to sign in at " + site +
		" for agents: if the task needs their account, use profile=session and session_id=" + session + "."
	enc, err := toolapi.Indent(out)
	if err != nil {
		return answer
	}
	return string(enc)
}
