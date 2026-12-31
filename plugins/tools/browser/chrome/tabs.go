// SPDX-License-Identifier: MIT

package chrome

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"time"
)

// tab is a page of the browser as DevTools knows it.
type tab struct{ session, frame string }

var (
	errCrashed = errors.New("the page crashed")
	errClosed  = errors.New("the tab has closed")
	errBusy    = errors.New("the page does not answer; a script of it may keep it busy")
)

// life is over when the page crashes or closes.
type life struct {
	ctx context.Context
	end context.CancelCauseFunc
}

// lifeOf gives the life of the page behind a session. The caller holds p.mu.
func (p *page) lifeOf(session string) *life {
	l := p.lives[session]
	if l == nil {
		l = &life{}
		l.ctx, l.end = context.WithCancelCause(context.Background())
		p.lives[session] = l
	}
	return l
}

func (p *page) endAll() {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, l := range p.lives {
		l.end(errClosed)
	}
}

// note adds something the reader of the result must know. The caller holds p.mu.
func (p *page) note(text string) {
	if len(p.notes) < 10 {
		p.notes = append(p.notes, text)
	}
}

func (p *page) say(text string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.note(text)
}

func (p *page) current() tab {
	p.mu.Lock()
	defer p.mu.Unlock()
	return tab{p.session, p.frame}
}

// followTabs makes a page that this one opens the page that the next steps are on. Without
// it a click on a link that opens a new tab seems to do nothing.
func (p *page) followTabs(ctx context.Context) error {
	return p.c.call(ctx, "", "Target.setAutoAttach", map[string]any{
		"autoAttach": true, "waitForDebuggerOnStart": true, "flatten": true, "filter": []any{map[string]any{"type": "page"}},
	}, nil)
}

// onTab hears of pages that open and close.
func (p *page) onTab(method string, params json.RawMessage) {
	var e struct {
		SessionID          string
		WaitingForDebugger bool
		TargetInfo         struct{ TargetID string }
	}
	if json.Unmarshal(params, &e) != nil {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	switch method {
	case "Target.attachedToTarget":
		if !e.WaitingForDebugger {
			return
		}
		p.opening++                                    // only the page opens tabs here, and a link does not say so
		go p.enter(e.SessionID, e.TargetInfo.TargetID) // a page and its main frame have one id
	case "Target.detachedFromTarget":
		p.lifeOf(e.SessionID).end(errClosed)
		if e.SessionID != p.session {
			for i, t := range p.behind {
				if t.session == e.SessionID {
					p.behind = append(p.behind[:i:i], p.behind[i+1:]...)
					break
				}
			}
			return
		}
		if n := len(p.behind); n > 0 { // a window for a sign-in closes itself at the end
			p.session, p.frame = p.behind[n-1].session, p.behind[n-1].frame
			p.behind = p.behind[:n-1]
			p.unasked = true // the tab may have sent it elsewhere
			p.visits++
			p.loading, p.document, p.coming = false, "", map[string]bool{}
			p.note("The new tab closed itself; this is the page that had opened it.")
		}
	}
}

// enter goes to a page that has just been opened and stands still until it may load.
func (p *page) enter(session, frame string) {
	defer func() {
		p.mu.Lock()
		p.opening--
		p.mu.Unlock()
	}()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	p.mu.Lock()
	p.behind = append(p.behind, tab{p.session, p.frame})
	p.session, p.frame, p.unasked = session, frame, true
	p.visits++
	p.loading, p.document, p.coming = false, "", map[string]bool{}
	p.note("The page opened a new tab, and this is it.")
	p.mu.Unlock()
	ready := p.prepare(ctx, session)
	start := p.c.send(ctx, session, "Runtime.runIfWaitingForDebugger", nil)
	_, _ = ready(), start(nil)
	// An empty tab stays empty; any other begins to load now.
	begun, stop := context.WithTimeout(ctx, 500*time.Millisecond)
	defer stop()
	_ = until(begun, p.isLoading)
}

// prepare tells a page what the steps need, and returns how to wait until it is done.
func (p *page) prepare(ctx context.Context, session string) (wait func() error) {
	var waits []func(any) error
	send := func(method string, params any) { waits = append(waits, p.c.send(ctx, session, method, params)) }
	if p.allow != nil { // first: the page must not load unasked
		send("Fetch.enable", map[string]any{"patterns": []any{map[string]any{"resourceType": "Document"}}})
	}
	for _, domain := range []string{"Page", "Network", "Runtime", "Inspector"} {
		send(domain+".enable", nil)
	}
	send("Emulation.setDeviceMetricsOverride", map[string]any{"width": p.width, "height": p.height, "deviceScaleFactor": 1, "mobile": false})
	return func() error {
		var first error
		for _, w := range waits {
			if err := w(nil); err != nil && first == nil {
				first = err
			}
		}
		return first
	}
}

// onDialog answers a question of the page at once: until then the page stands still. The
// caller holds p.mu.
func (p *page) onDialog(session string, params json.RawMessage) {
	var e struct{ URL, Type, Message string }
	if json.Unmarshal(params, &e) != nil {
		return
	}
	reply := map[string]any{"accept": false}
	switch p.dialog {
	case "", "dismiss":
	case "accept":
		reply["accept"] = true
	default: // a text, for the site that the caller chose and for no other
		if site(e.URL) == p.home {
			reply["accept"], reply["promptText"] = true, p.dialog
		}
	}
	if e.Type == "beforeunload" { // the caller has said where to go
		reply["accept"] = true
	}
	answer := "dismissed"
	if reply["accept"] == true {
		answer = "accepted"
	}
	add(p, &p.log.Dialogs, dialogLine{e.Type, short(e.Message, 500), answer})
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = p.c.call(ctx, session, "Page.handleJavaScriptDialog", reply, nil)
	}()
}

// loaded waits for the page. One that never ends, because a part of it does not arrive, is
// taken as it is when two thirds of the time are over.
func (p *page) loaded(ctx context.Context) error {
	wait, cancel := ctx, func() {}
	if deadline, ok := ctx.Deadline(); ok {
		wait, cancel = context.WithDeadline(ctx, deadline.Add(-time.Until(deadline)/3))
	}
	defer cancel()
	if until(wait, func() bool { return !p.isComing() }) == nil {
		return nil
	}
	var read struct{ Text string }
	if err := p.ask(ctx, "read", map[string]any{"extract": "body", "max": 1000}, &read); errors.Is(err, errCrashed) {
		return err
	} else if err != nil || read.Text == "" {
		return errors.New("the page did not load in time")
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	p.loading, p.document = false, ""
	p.note("The page was still loading, so parts of it may be missing.")
	return nil
}

// mayEnter keeps what the caller types away from a tab of another site that opened by
// itself: it was meant for the page that the caller chose, and may be a password.
func (p *page) mayEnter(ctx context.Context, arg map[string]any) error {
	p.mu.Lock()
	unasked := p.unasked
	p.mu.Unlock()
	if !unasked {
		return nil
	}
	arg["site"] = p.home // page.js looks again when it acts
	var at struct{ URL string }
	if err := p.ask(ctx, "read", map[string]any{"extract": "text", "max": 0}, &at); err != nil {
		return err
	}
	if site(at.URL) == p.home {
		return nil
	}
	return fmt.Errorf("a tab that opened by itself led to another site, %s, and nothing is entered there. If you mean that page, open it with goto first", short(site(at.URL), 200))
}

// isHome takes the site of a page as the one that the caller chose, unless a tab led here
// that nobody asked for. It reports false when the page has changed since before.
func (p *page) isHome(before spot, address string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	if before != (spot{p.session, p.visits}) {
		return false
	}
	if !p.unasked {
		p.home = site(address)
	}
	return true
}

// site is the part of an address that says who gets what is entered.
func site(address string) string {
	u, err := url.Parse(address)
	if err != nil {
		return address
	}
	return u.Scheme + "://" + u.Host
}

func inside(pages []string) string {
	return fmt.Sprintf("The page shows other pages inside it, whose text is not here. To read or use one, open it with goto: %q", pages)
}
