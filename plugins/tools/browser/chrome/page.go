// SPDX-License-Identifier: MIT

package chrome

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"
)

//go:embed page.js
var pageScript string

// page is the tab on which the steps run.
type page struct {
	c      *conn
	target string
	width  int
	height int
	home   string // the site that the caller chose; only the steps use this and pin
	pin    string // the session that a step which enters something must stay with

	allow func(ctx context.Context, url string) error

	mu      sync.Mutex
	session string
	frame   string           // the main frame
	behind  []tab            // the pages that opened this one
	lives   map[string]*life // of each page, by its session
	unasked bool             // the page is a tab that opened by itself
	visits  int              // counts the documents and tabs that have been the page
	shown   map[string]bool  // the loads that became the page

	opening   int    // tabs that are about to become the page
	dialog    string // the answer to questions of the page
	isPDF     bool
	notes     []string
	refused   error  // the first page that allow turned down
	loading   bool   // the main frame is on its way to another page
	document  string // the request of that page
	requests  map[string]request
	coming    map[string]bool // the requests that can still change what the page says
	lastCame  time.Time       // when one of them began or ended
	log       events
	limit     int
	downloads []*download
}

// spot is where a step enters something: one document in one tab.
type spot struct {
	session string
	visits  int
}

func (p *page) spot() spot {
	p.mu.Lock()
	defer p.mu.Unlock()
	return spot{p.session, p.visits}
}

type request struct{ method, url, kind string }

type download struct {
	id, url, name string
	size          float64
	over, ok      bool
}

// events is what happened on the page, each list bounded.
type events struct {
	Dialogs  []dialogLine   `json:"dialogs,omitempty"`
	Console  []consoleLine  `json:"console"`
	Errors   []string       `json:"page_errors"`
	Network  []networkLine  `json:"network"`
	Failures []networkIssue `json:"request_failed"`
}

// dialogLine is a question or a message that stopped the page until it was answered.
type dialogLine struct {
	Type   string `json:"type"`
	Text   string `json:"text"`
	Answer string `json:"answer"`
}

type consoleLine struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

type networkLine struct {
	Method string `json:"method"`
	URL    string `json:"url"`
	Status int    `json:"status"`
	Type   string `json:"type"`
}

type networkIssue struct {
	Method string `json:"method"`
	URL    string `json:"url"`
	Type   string `json:"type"`
	Error  string `json:"error"`
}

// maxDownload is the largest file that is taken from a page.
const maxDownload = 200 << 20

func short(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return strings.ToValidUTF8(s[:max], "") + "...[truncated]"
}

func add[T any](p *page, list *[]T, v T) {
	if len(*list) < p.limit {
		*list = append(*list, v)
	}
}

// onEvent keeps what the steps and the answer need. It runs on the reader of the
// connection, so what asks the browser something runs beside it.
func (p *page) onEvent(session, method string, params json.RawMessage) {
	if strings.HasPrefix(method, "Browser.download") {
		p.onDownload(method, params)
		return
	}
	if strings.HasPrefix(method, "Target.") {
		p.onTab(method, params)
		return
	}
	var e struct {
		RequestID string `json:"requestId"`
		FrameID   string `json:"frameId"`
		Type      string `json:"type"`
		ErrorText string `json:"errorText"`
		Request   struct{ Method, URL string }
		Response  struct {
			URL      string
			Status   int
			MimeType string
		}
		Args []struct {
			Value       json.RawMessage
			Description string
		}
		ExceptionDetails struct {
			Text      string
			Exception struct{ Description string }
		}
	}
	if json.Unmarshal(params, &e) != nil {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	switch method { // these stop the page, and also one behind this
	case "Page.javascriptDialogOpening":
		p.onDialog(session, params)
		return
	case "Inspector.targetCrashed":
		p.lifeOf(session).end(errCrashed)
		p.loading = p.loading && session != p.session
		return
	case "Fetch.requestPaused":
		main := e.FrameID == p.frame
		for _, t := range p.behind {
			main = main || e.FrameID == t.frame
		}
		go p.judge(session, e.RequestID, main, e.Request.URL)
		return
	}
	if session == "" || session != p.session {
		return
	}
	switch method {
	case "Page.frameStartedLoading":
		if e.FrameID == p.frame {
			p.loading = true
		}
	case "Page.frameNavigated":
		var f struct {
			Frame struct{ ID, LoaderID string }
		}
		if json.Unmarshal(params, &f) == nil && f.Frame.ID == p.frame {
			p.visits++
			p.shown[f.Frame.LoaderID] = true
		}
	case "Page.domContentEventFired":
		p.loading, p.document = false, ""
	case "Page.frameStoppedLoading":
		if e.FrameID == p.frame && p.document == "" {
			p.loading = false
		}
	case "Network.requestWillBeSent":
		p.requests[e.RequestID] = request{e.Request.Method, e.Request.URL, strings.ToLower(e.Type)}
		switch e.Type {
		case "Document":
			if e.FrameID == p.frame {
				p.loading, p.document, p.isPDF = true, e.RequestID, false
				p.coming = map[string]bool{} // of the page before
			}
		case "XHR", "Fetch", "Script":
			p.coming[e.RequestID], p.lastCame = true, time.Now()
		}
	case "Network.loadingFinished":
		p.came(e.RequestID)
	case "Network.responseReceived":
		if e.Type == "Document" && e.FrameID == p.frame {
			p.isPDF = e.Response.MimeType == "application/pdf"
		}
		add(p, &p.log.Network, networkLine{p.requests[e.RequestID].method, short(e.Response.URL, 500), e.Response.Status, strings.ToLower(e.Type)})
	case "Network.loadingFailed":
		p.came(e.RequestID)
		r := p.requests[e.RequestID]
		add(p, &p.log.Failures, networkIssue{r.method, short(r.url, 500), r.kind, short(e.ErrorText, 300)})
		if e.RequestID == p.document {
			p.loading, p.document = false, ""
		}
	case "Runtime.consoleAPICalled":
		var words []string
		for _, a := range e.Args {
			var s string
			switch {
			case json.Unmarshal(a.Value, &s) == nil && a.Value != nil:
				words = append(words, s)
			case a.Description != "":
				words = append(words, a.Description)
			default:
				words = append(words, string(a.Value))
			}
		}
		add(p, &p.log.Console, consoleLine{e.Type, short(strings.Join(words, " "), 500)})
	case "Runtime.exceptionThrown":
		what := e.ExceptionDetails.Exception.Description
		if what == "" {
			what = e.ExceptionDetails.Text
		}
		add(p, &p.log.Errors, short(what, 500))
	}
}

func (p *page) came(id string) {
	if p.coming[id] {
		delete(p.coming, id)
		p.lastCame = time.Now()
	}
}

// judge lets the page go to another address, or not, before anything is sent there.
func (p *page) judge(session, id string, main bool, url string) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if main { // what a page embeds is not where the page is
		if err := p.allow(ctx, url); err != nil {
			p.mu.Lock()
			if p.refused == nil {
				p.refused = fmt.Errorf("the page went to %s: %w", short(url, 200), err)
			}
			p.mu.Unlock()
			_ = p.c.call(ctx, session, "Fetch.failRequest", map[string]any{"requestId": id, "errorReason": "BlockedByClient"}, nil)
			return
		}
	}
	_ = p.c.call(ctx, session, "Fetch.continueRequest", map[string]any{"requestId": id}, nil)
}

func (p *page) onDownload(method string, params json.RawMessage) {
	var e struct {
		GUID              string  `json:"guid"`
		URL               string  `json:"url"`
		SuggestedFilename string  `json:"suggestedFilename"`
		State             string  `json:"state"`
		ReceivedBytes     float64 `json:"receivedBytes"`
	}
	if json.Unmarshal(params, &e) != nil {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if method == "Browser.downloadWillBegin" {
		p.downloads = append(p.downloads, &download{id: e.GUID, url: e.URL, name: e.SuggestedFilename})
		p.loading, p.document = false, "" // the page stays
		return
	}
	for _, d := range p.downloads {
		if d.id != e.GUID {
			continue
		}
		d.size = e.ReceivedBytes
		d.over, d.ok = e.State != "inProgress", e.State == "completed"
		if !d.over && d.size > maxDownload {
			go func() {
				_ = p.c.call(context.Background(), "", "Browser.cancelDownload", map[string]any{"guid": e.GUID}, nil)
			}()
		}
	}
}

func (p *page) call(ctx context.Context, method string, params, out any) error {
	return p.callAt(ctx, p.current().session, method, params, out)
}

// callAt ends at once when the page has crashed or closed: it will not answer any more.
func (p *page) callAt(ctx context.Context, session, method string, params, out any) error {
	alive, cancel := context.WithCancel(ctx)
	defer cancel()
	p.mu.Lock()
	life := p.lifeOf(session)
	p.mu.Unlock()
	defer context.AfterFunc(life.ctx, cancel)()
	err := p.c.call(alive, session, method, params, out)
	if err != nil && life.ctx.Err() != nil {
		return context.Cause(life.ctx)
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return errBusy
	}
	return err
}

// until waits for ok, looking every few milliseconds.
func until(ctx context.Context, ok func() bool) error {
	for !ok() {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(15 * time.Millisecond):
		}
	}
	return nil
}

// isComing reports whether the page is not there yet, or another is about to take its place.
func (p *page) isComing() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.loading || p.opening > 0
}

func (p *page) isLoading() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.loading
}

// settle gives a step the time to have its effect: a page that it opened is there before
// the next step looks for something.
func (p *page) settle(ctx context.Context) error {
	select {
	case <-time.After(120 * time.Millisecond):
	case <-ctx.Done():
		return ctx.Err()
	}
	return p.loaded(ctx)
}

const (
	quietTime = 300 * time.Millisecond // without news, a page has said what it has to say
	quietWait = 3 * time.Second        // some pages never stop
)

// quietLimit leaves at least half of the time that is left for reading the page.
func quietLimit(ctx context.Context) time.Duration {
	if deadline, ok := ctx.Deadline(); ok {
		return min(quietWait, time.Until(deadline)/2)
	}
	return quietWait
}

// quiet waits until the page has fetched and written what it shows. Many a page arrives
// empty and is filled by its scripts, and who reads it at once reads "Loading".
func (p *page) quiet(ctx context.Context) {
	ctx, cancel := context.WithTimeout(ctx, quietLimit(ctx))
	defer cancel()
	var before int
	since := time.Now()
	for ctx.Err() == nil {
		var now struct{ Amount int }
		if p.ask(ctx, "amount", nil, &now) != nil {
			return // reading the page tells why
		}
		if now.Amount != before {
			before, since = now.Amount, time.Now()
		}
		p.mu.Lock()
		busy := p.loading || len(p.coming) > 0 || time.Since(p.lastCame) < quietTime
		p.mu.Unlock()
		if !busy && time.Since(since) >= quietTime {
			return
		}
		select {
		case <-ctx.Done():
		case <-time.After(50 * time.Millisecond):
		}
	}
}

// ask runs an operation of page.js and reads what it returns.
func (p *page) ask(ctx context.Context, op string, arg, out any) error {
	argJSON, err := json.Marshal(arg)
	if err != nil {
		return err
	}
	opJSON, _ := json.Marshal(op)
	for try := 0; ; try++ {
		var world struct{ ExecutionContextID int }
		at := p.current()
		if p.pin != "" && p.pin != at.session {
			return errMoved
		}
		err := p.callAt(ctx, at.session, "Page.createIsolatedWorld", map[string]any{"frameId": at.frame, "worldName": "agezt"}, &world)
		var res struct {
			Result struct {
				Value json.RawMessage `json:"value"`
			} `json:"result"`
			ExceptionDetails *struct {
				Text      string
				Exception struct{ Description string }
			} `json:"exceptionDetails"`
		}
		if err == nil {
			err = p.callAt(ctx, at.session, "Runtime.evaluate", map[string]any{
				"expression": "(" + pageScript + ")(" + string(opJSON) + "," + string(argJSON) + ")",
				"contextId":  world.ExecutionContextID, "returnByValue": true,
			}, &res)
		}
		var refused *protocolError
		if (errors.As(err, &refused) || errors.Is(err, errClosed)) && try < 20 { // the page was just replaced
			select {
			case <-time.After(50 * time.Millisecond):
				continue
			case <-ctx.Done():
				return ctx.Err()
			}
		}
		if err != nil {
			return err
		}
		if x := res.ExceptionDetails; x != nil {
			what, _, _ := strings.Cut(x.Exception.Description, "\n    at ")
			if what == "" {
				what = x.Text
			}
			return &fatalError{what}
		}
		return json.Unmarshal(res.Result.Value, out)
	}
}

// fatalError is a failure that waiting does not mend.
type fatalError struct{ what string }

func (e *fatalError) Error() string { return e.what }

type answer struct {
	OK      bool
	Why     string
	Fatal   string
	X, Y    float64
	Checked bool
	Found   bool
	Visible bool
}

// try repeats an operation until the page is ready for it, and says at the end what was
// in the way.
func (p *page) try(ctx context.Context, op string, arg any) (answer, error) {
	why := "the page does not answer"
	for {
		var a answer
		if err := p.ask(ctx, op, arg, &a); err != nil {
			if ctx.Err() != nil {
				return a, errors.New(why)
			}
			return a, err
		}
		if a.Fatal != "" {
			return a, &fatalError{a.Fatal}
		}
		if a.OK {
			return a, nil
		}
		why = a.Why
		select {
		case <-ctx.Done():
			return a, errors.New(why)
		case <-time.After(60 * time.Millisecond):
		}
	}
}

func (p *page) turnedDown() error {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.refused
}

// open leads the tab of a session to an address and says which load that was.
func (p *page) open(ctx context.Context, at, url string) (loader string, err error) {
	p.mu.Lock()
	begun := len(p.downloads)
	p.loading = true
	p.mu.Unlock()
	var res struct{ ErrorText, LoaderID string }
	if err := p.callAt(ctx, at, "Page.navigate", map[string]any{"url": url}, &res); err != nil {
		if ctx.Err() != nil {
			return "", errors.New("the page did not answer in time")
		}
		return "", err
	}
	if res.ErrorText != "" {
		p.mu.Lock()
		p.loading = false
		isFile := len(p.downloads) > begun
		p.mu.Unlock()
		if p.turnedDown() != nil {
			return "", p.turnedDown()
		}
		if isFile || res.ErrorText == "net::ERR_ABORTED" { // the address of a file, or an empty answer
			return "", nil
		}
		return "", errors.New(res.ErrorText)
	}
	return res.LoaderID, p.loaded(ctx)
}

// point finds the place of an element once it stands still.
func (p *page) point(ctx context.Context, selector string) (x, y float64, err error) {
	last := answer{X: -1}
	for {
		a, err := p.try(ctx, "point", map[string]any{"selector": selector})
		if err != nil {
			return 0, 0, err
		}
		if a.X == last.X && a.Y == last.Y {
			return a.X, a.Y, nil
		}
		last = a
		select {
		case <-ctx.Done():
			return 0, 0, errors.New("it does not stand still")
		case <-time.After(40 * time.Millisecond):
		}
	}
}

func (p *page) mouse(ctx context.Context, kind string, x, y float64) error {
	return p.call(ctx, "Input.dispatchMouseEvent", map[string]any{"type": kind, "x": x, "y": y}, nil)
}

func (p *page) click(ctx context.Context, selector string) error {
	at := p.current().session
	x, y, err := p.point(ctx, selector)
	if err == nil {
		err = p.stillAt(at)
	}
	if err != nil {
		return err
	}
	for _, kind := range []string{"mouseMoved", "mousePressed", "mouseReleased"} {
		params := map[string]any{"type": kind, "x": x, "y": y}
		if kind != "mouseMoved" {
			params["button"], params["clickCount"] = "left", 1
		}
		err := p.callAt(ctx, at, "Input.dispatchMouseEvent", params, nil)
		if errors.Is(err, errClosed) { // by this click
			return nil
		}
		if err != nil {
			return err
		}
	}
	return nil
}

// errMoved ends a step that began on one page when another has taken its place. What it
// types or clicks was meant for the first one, and may be a password.
var errMoved = errors.New("another page took the place of this one before the step was over")

func (p *page) stillAt(session string) error {
	if p.current().session != session {
		return errMoved
	}
	return nil
}

func (p *page) press(ctx context.Context, at string, k key, mods int) error {
	down := map[string]any{"type": "keyDown", "key": k.name, "code": k.code, "windowsVirtualKeyCode": k.num, "modifiers": mods}
	if k.text != "" && mods&^8 == 0 {
		down["text"] = k.text
	} else {
		down["type"] = "rawKeyDown"
	}
	err := p.callAt(ctx, at, "Input.dispatchKeyEvent", down, nil)
	if err == nil {
		err = p.callAt(ctx, at, "Input.dispatchKeyEvent", map[string]any{"type": "keyUp", "key": k.name, "code": k.code, "windowsVirtualKeyCode": k.num, "modifiers": mods}, nil)
	}
	return err
}

func (p *page) write(ctx context.Context, at spot, text string, pause time.Duration) error {
	for _, r := range text {
		if p.spot() != at {
			return errMoved
		}
		var err error
		if r > 127 { // no key of a keyboard that the page could expect
			err = p.callAt(ctx, at.session, "Input.insertText", map[string]any{"text": string(r)}, nil)
		} else {
			err = p.press(ctx, at.session, charKey(r), 0)
		}
		if err != nil {
			return err
		}
		if pause > 0 {
			select {
			case <-time.After(pause):
			case <-ctx.Done():
				return ctx.Err()
			}
		}
	}
	return nil
}

func (p *page) setChecked(ctx context.Context, selector string, want bool) error {
	arg := map[string]any{"selector": selector}
	a, err := p.try(ctx, "checked", arg)
	if err != nil || a.Checked == want {
		return err
	}
	if err := p.click(ctx, selector); err != nil {
		return err
	}
	if a, err = p.try(ctx, "checked", arg); err == nil && a.Checked != want {
		return fmt.Errorf("it was clicked and did not change")
	}
	return err
}
