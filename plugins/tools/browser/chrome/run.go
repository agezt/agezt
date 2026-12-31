// SPDX-License-Identifier: MIT

package chrome

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/agezt/agezt/internal/atomicfile"
	"github.com/agezt/agezt/kernel/netguard"
)

// Spec is what browser.action asks for: the page, the steps on it and what to return.
type Spec struct {
	URL           string `json:"url"`
	Actions       []Step `json:"actions"`
	Screenshot    *bool  `json:"screenshot"`
	FullPage      bool   `json:"full_page"`
	Snapshot      *bool  `json:"snapshot"`
	SnapshotLimit int    `json:"snapshot_limit"`
	Events        *bool  `json:"events"`
	EventLimit    int    `json:"event_limit"`
	Downloads     *bool  `json:"downloads"`
	Cookies       bool   `json:"cookies"`
	Profile       string `json:"profile"`
	SessionID     string `json:"session_id"`
	TabID         string `json:"tab_id"`
	UserDataDir   string `json:"user_data_dir"`
	RemoteURL     string `json:"cdp_url"`
	Viewport      *struct {
		Width  int `json:"width"`
		Height int `json:"height"`
	} `json:"viewport"`
	Extract   string `json:"extract"`
	TimeoutMS int64  `json:"timeout_ms"`
}

// Step is one action on the page.
type Step struct {
	Type     string `json:"type"`
	URL      string `json:"url"`
	Selector string `json:"selector"`
	Value    string `json:"value"`
	Key      string `json:"key"`
	MS       int64  `json:"ms"`
	X        int64  `json:"x"`
	Y        int64  `json:"y"`
	DelayMS  int64  `json:"delay_ms"`
}

// Options are the owner's.
type Options struct {
	Program string                                      // the browser; "" finds one
	Guard   *netguard.Guard                             // what the browser may reach
	Allow   func(ctx context.Context, url string) error // may the page be at this address?

	window []string // more for the window of a sign-in, in tests
}

// Result is what the page showed.
type Result struct {
	OK         bool             `json:"ok"`
	URL        string           `json:"url"`
	Title      string           `json:"title"`
	Notes      []string         `json:"notes,omitempty"` // what is not as it seems
	Profile    map[string]any   `json:"profile"`
	TabID      string           `json:"tab_id,omitempty"`
	Text       string           `json:"text"`
	Screenshot string           `json:"screenshot,omitempty"`
	Snapshot   json.RawMessage  `json:"snapshot,omitempty"`
	Downloads  []SavedFile      `json:"downloads,omitempty"`
	Events     *events          `json:"events,omitempty"`
	Cookies    *json.RawMessage `json:"cookies,omitempty"`
}

// SavedFile is a file that the page gave.
type SavedFile struct {
	URL   string `json:"url"`
	Name  string `json:"suggested_filename"`
	Path  string `json:"path,omitempty"`
	Error string `json:"error,omitempty"`
}

const (
	maxText = 200000
	// stepTime is how long a step waits for its element when the caller set no time.
	stepTime = 10 * time.Second
	// answerTime is kept back to say what went wrong before the caller stops waiting.
	answerTime = 1500 * time.Millisecond
)

func on(v *bool) bool { return v == nil || *v }

func bounded(v, normal, low, high int) int {
	if v == 0 {
		v = normal
	}
	return min(max(v, low), high)
}

// folders keeps two runs out of the same browser folder: a second browser would hand its
// page to the first one and end.
var folders sync.Map // folder -> chan struct{}

func folder(dir string) chan struct{} {
	// Windows and macOS take Shop and shop for one folder, and Windows shop. as well.
	v, _ := folders.LoadOrStore(strings.TrimRight(strings.ToLower(filepath.Clean(dir)), "."), make(chan struct{}, 1))
	return v.(chan struct{})
}

// TryFolder keeps browsers out of a folder until done is called, or reports that one has it.
func TryFolder(dir string) (done func(), free bool) {
	ch := folder(dir)
	select {
	case ch <- struct{}{}:
		return func() { <-ch }, true
	default:
		return nil, false
	}
}

// InUse reports whether a browser of this program has the folder open.
func InUse(dir string) bool { return len(folder(dir)) > 0 }

func lockFolder(ctx context.Context, dir string) (func(), error) {
	ch := folder(dir)
	select {
	case ch <- struct{}{}:
		return func() { <-ch }, nil
	case <-ctx.Done():
		return nil, errors.New("another run uses this browser session")
	}
}

// Run opens the page, does the steps and returns what it shows then. The pictures and files
// it returns lie in folders of the temporary directory whose names begin with "browseruse-".
func Run(ctx context.Context, spec Spec, opts Options) (*Result, error) {
	if spec.URL == "" {
		return nil, errors.New("url is missing")
	}
	if deadline, ok := ctx.Deadline(); ok {
		if left := time.Until(deadline); left > 2*answerTime {
			var cancel context.CancelFunc
			ctx, cancel = context.WithDeadline(ctx, deadline.Add(-answerTime))
			defer cancel()
		}
	}
	width, height := 1280, 720
	if v := spec.Viewport; v != nil {
		width, height = bounded(v.Width, 1280, 320, 3840), bounded(v.Height, 720, 240, 2160)
	}

	p := &page{shown: map[string]bool{}, requests: map[string]request{}, coming: map[string]bool{}, allow: opts.Allow, width: width, height: height, limit: bounded(spec.EventLimit, 50, 1, 200)}
	p.log = events{nil, []consoleLine{}, []string{}, []networkLine{}, []networkIssue{}}
	p.lives = map[string]*life{}
	defer p.endAll()
	var px *proxy
	var err error
	if spec.RemoteURL != "" {
		address, err := remoteURL(ctx, opts.Guard, spec.RemoteURL)
		if err != nil {
			return nil, err
		}
		if p.c, err = dialBrowser(ctx, address, p.onEvent); err != nil {
			return nil, fmt.Errorf("the browser at %s does not answer", place(spec.RemoteURL))
		}
		defer p.c.close()
	} else {
		program := opts.Program
		if program == "" {
			if program = Find(); program == "" {
				return nil, errors.New("no Chrome, Edge or Chromium was found on this computer")
			}
		}
		if px, err = startProxy(opts.Guard); err != nil {
			return nil, err
		}
		defer px.close()
		dir := spec.UserDataDir
		if dir == "" {
			if dir, err = os.MkdirTemp("", "browseruse-profile-"); err != nil {
				return nil, err
			}
			defer removeDir(dir)
		} else {
			unlock, err := lockFolder(ctx, dir)
			if err != nil {
				return nil, err
			}
			defer unlock()
		}
		proc, err := launch(ctx, program, dir, px.addr, width, height)
		if err != nil {
			return nil, err
		}
		defer func() {
			if spec.UserDataDir != "" {
				proc.stop(p.c) // it writes its cookies first
				return
			}
			proc.kill() // nothing of it is kept
			if p.c != nil {
				p.c.close()
			}
		}()
		p.c = newConn(proc.line, p.onEvent)
		if err := proc.ready(ctx, p.c); err != nil {
			return nil, err
		}
	}

	files := ""
	if on(spec.Downloads) {
		if files, err = os.MkdirTemp("", "browseruse-downloads-"); err != nil {
			return nil, err
		}
		defer func() { _ = os.Remove(files) }() // goes only when nothing was saved
	}
	if err := p.attach(ctx, files, spec.RemoteURL != ""); err != nil {
		return nil, err
	}
	if spec.RemoteURL != "" { // the browser is not ours, the tab is
		defer func() {
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			defer cancel()
			_ = p.c.call(ctx, "", "Target.closeTarget", map[string]any{"targetId": p.target}, nil)
		}()
	}

	if spec.Profile == "session" {
		defer p.keepSignIns()
	}

	steps := append([]Step{{Type: "goto", URL: spec.URL}}, spec.Actions...)
	allowed := map[string]bool{}
	for i, s := range steps {
		err := p.step(ctx, s, spec.TimeoutMS > 0)
		if err == nil {
			err = p.stayed(ctx, px, opts.Allow, allowed)
		}
		if err == nil {
			continue
		}
		if i == 0 {
			return nil, fmt.Errorf("open %s: %w", spec.URL, err)
		}
		return nil, p.explain(ctx, i-1, s, err)
	}
	out, err := p.result(ctx, spec, files)
	if err != nil {
		return nil, err
	}
	// What was read must be of a page that is allowed, also when a script left it meanwhile.
	if err := p.stayed(ctx, px, opts.Allow, allowed); err != nil {
		return nil, err
	}
	return out, nil
}

func (p *page) attach(ctx context.Context, files string, remote bool) error {
	var made struct{ TargetID string }
	if err := p.c.call(ctx, "", "Target.createTarget", map[string]any{"url": "about:blank"}, &made); err != nil {
		return fmt.Errorf("the browser opens no page: %w", err)
	}
	p.target = made.TargetID
	var at struct{ SessionID string }
	if err := p.c.call(ctx, "", "Target.attachToTarget", map[string]any{"targetId": p.target, "flatten": true}, &at); err != nil {
		return err
	}
	if err := p.prepare(ctx, at.SessionID)(); err != nil {
		return err
	}
	p.mu.Lock()
	p.session, p.frame = at.SessionID, p.target
	p.mu.Unlock()
	if !remote { // in a browser of the owner, tabs open that are not from here
		if err := p.followTabs(ctx); err != nil {
			return err
		}
	}
	saving := map[string]any{"behavior": "deny"}
	if files != "" {
		saving = map[string]any{"behavior": "allowAndName", "downloadPath": files, "eventsEnabled": true}
	}
	if err := p.c.call(ctx, "", "Browser.setDownloadBehavior", saving, nil); err != nil && !remote {
		return err
	}
	return nil
}

// step does one action. patient lets it wait as long as the caller allowed.
func (p *page) step(ctx context.Context, s Step, patient bool) error {
	arg := map[string]any{"selector": s.Selector, "value": s.Value, "x": s.X, "y": s.Y}
	kind := strings.ToLower(strings.TrimSpace(s.Type))
	whole := ctx
	if kind != "goto" && kind != "wait" && !patient {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, stepTime)
		defer cancel()
	}
	at := p.current().session
	switch kind {
	case "fill", "select", "type", "press":
		p.pin = at
		defer func() { p.pin = "" }()
		if err := p.mayEnter(ctx, arg); err != nil {
			return err
		}
	}
	var err error
	switch kind {
	case "goto":
		loader, err := p.open(ctx, at, s.URL)
		p.mu.Lock()
		defer p.mu.Unlock()
		if err == nil && p.session == at && p.shown[loader] { // else it was a file, or another tab came
			p.unasked = false
		}
		return err
	case "wait":
		if s.Selector == "" {
			pause := time.Duration(s.MS) * time.Millisecond
			if pause <= 0 {
				pause = time.Second
			}
			select {
			case <-time.After(pause):
				return nil
			case <-ctx.Done():
				return errors.New("there is no time left to wait")
			}
		}
		for {
			var a answer
			if err := p.ask(ctx, "find", arg, &a); err != nil && ctx.Err() == nil {
				return err
			}
			if a.Visible {
				return nil
			}
			select {
			case <-ctx.Done():
				if a.Found {
					return errors.New("it is on the page but did not become visible")
				}
				return errors.New("it did not appear")
			case <-time.After(60 * time.Millisecond):
			}
		}
	case "dialog":
		p.mu.Lock()
		p.dialog = s.Value
		p.mu.Unlock()
		return nil
	case "click":
		err = p.click(ctx, s.Selector)
	case "fill", "select", "scroll":
		_, err = p.try(ctx, kind, arg)
	case "type":
		var where spot
		if where, err = p.focus(ctx, arg); err == nil {
			err = p.write(whole, where, s.Value, time.Duration(min(s.DelayMS, 1000))*time.Millisecond)
		}
	case "press":
		name := s.Key
		if name == "" {
			name = "Enter"
		}
		k, mods, kerr := parseKeys(name)
		if kerr != nil {
			return kerr
		}
		var where spot
		if where, err = p.focus(ctx, arg); err == nil {
			err = p.press(ctx, where.session, k, mods)
		}
		if errors.Is(err, errClosed) { // by this key
			err = nil
		}
	case "check", "uncheck":
		err = p.setChecked(ctx, s.Selector, kind == "check")
	case "hover":
		var x, y float64
		if x, y, err = p.point(ctx, s.Selector); err == nil {
			err = p.mouse(ctx, "mouseMoved", x, y)
		}
	default:
		return fmt.Errorf("unknown action type: %s", s.Type)
	}
	if err != nil {
		return err
	}
	p.pin = "" // what comes now is the effect of the step
	return p.settle(whole)
}

// focus puts the cursor in an element and says on which document that was.
func (p *page) focus(ctx context.Context, arg any) (spot, error) {
	for {
		at := p.spot()
		if _, err := p.try(ctx, "focus", arg); err != nil {
			return at, err
		}
		if p.spot() == at {
			return at, nil
		}
	}
}

// stayed checks where the page is now: a link or a script may have led it to a site that
// the owner does not allow.
func (p *page) stayed(ctx context.Context, px *proxy, allow func(context.Context, string) error, known map[string]bool) error {
	var at struct{ URL string }
	for try := 0; ; try++ {
		before := p.spot()
		if err := p.ask(ctx, "read", map[string]any{"extract": "text", "max": 0}, &at); err != nil {
			return err
		}
		if p.isHome(before, at.URL) || try == 5 { // else what was read is of a page that is gone
			break
		}
	}
	host := ""
	if u, err := url.Parse(at.URL); err == nil {
		host = u.Scheme + "://" + u.Host
		if why := px.refusal(u); why != "" {
			return errors.New("AGEZT does not open " + u.Host + ": it is " + why)
		}
	}
	if err := p.turnedDown(); err != nil {
		return err
	}
	if allow == nil || known[host] || at.URL == "about:blank" || strings.HasPrefix(at.URL, "chrome-error:") {
		return nil
	}
	if err := allow(ctx, at.URL); err != nil {
		return fmt.Errorf("the page went to %s: %w", short(at.URL, 200), err)
	}
	known[host] = true
	return nil
}

// explain tells an agent what it needs to try again: the step, the reason and the page.
func (p *page) explain(_ context.Context, i int, s Step, cause error) error {
	what := s.Type
	if s.Selector != "" {
		what += " " + s.Selector
	}
	msg := fmt.Sprintf("action %d (%s): %s", i, short(what, 200), cause)
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	var at struct{ URL, Title string }
	if p.ask(ctx, "read", map[string]any{"extract": "text", "max": 0}, &at) == nil && at.URL != "" {
		msg += fmt.Sprintf(". The page is %q at %s", short(at.Title, 100), short(at.URL, 200))
	}
	return errors.New(msg)
}

func (p *page) result(ctx context.Context, spec Spec, files string) (*Result, error) {
	extract := spec.Extract
	if extract == "" {
		extract = "text"
	}
	p.quiet(ctx)
	var read struct {
		Text, Title, URL string
		Inside           []string
	}
	if err := p.ask(ctx, "read", map[string]any{"extract": extract, "max": maxText}, &read); err != nil {
		return nil, fmt.Errorf("read the page: %w", err)
	}
	out := &Result{OK: true, URL: read.URL, Title: read.Title, Text: read.Text, TabID: spec.TabID, Profile: map[string]any{"mode": "isolated"}}
	if spec.Profile != "" {
		out.Profile["mode"] = spec.Profile
	}
	if spec.SessionID != "" {
		out.Profile["session_id"] = spec.SessionID
	}
	if spec.TabID != "" {
		out.Profile["tab_id"] = spec.TabID
	}
	if on(spec.Screenshot) {
		shot, err := p.picture(ctx, spec.FullPage)
		if errors.Is(err, errCrashed) || errors.Is(err, errGone) {
			return nil, fmt.Errorf("take a picture of the page: %w", err)
		}
		if err != nil { // its text is here all the same
			p.say("No picture of the page could be taken: " + err.Error())
		}
		out.Screenshot = shot
	}
	if on(spec.Snapshot) {
		if err := p.ask(ctx, "snapshot", map[string]any{"max": bounded(spec.SnapshotLimit, 60, 1, 200)}, &out.Snapshot); err != nil {
			return nil, fmt.Errorf("list what can be clicked: %w", err)
		}
	}
	if spec.Cookies {
		var jar struct{ Cookies json.RawMessage }
		if err := p.call(ctx, "Network.getCookies", map[string]any{"urls": []string{read.URL}}, &jar); err != nil {
			return nil, fmt.Errorf("read the cookies: %w", err)
		}
		out.Cookies = &jar.Cookies
	}
	if files != "" {
		out.Downloads = p.files(ctx, files)
	}
	if len(read.Inside) > 0 && extract == "text" {
		p.say(inside(read.Inside))
	}
	p.mu.Lock()
	log := p.log
	if p.isPDF {
		p.note("This is a PDF file. The browser shows it but gives no text of it.")
	}
	out.Notes = p.notes
	p.mu.Unlock()
	if on(spec.Events) {
		out.Events = &log
	}
	return out, nil
}

// maxPicture is the longest page that the browser can draw at once.
const maxPicture = 16000

func (p *page) picture(ctx context.Context, whole bool) (string, error) {
	if deadline, ok := ctx.Deadline(); ok { // the rest needs time as well
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, time.Until(deadline)*2/3)
		defer cancel()
	}
	params := map[string]any{"format": "png"}
	if whole {
		var size struct{ Width, Height float64 }
		if err := p.ask(ctx, "size", map[string]any{}, &size); err != nil {
			return "", err
		}
		params["captureBeyondViewport"] = true
		params["clip"] = map[string]any{"x": 0, "y": 0, "width": math.Min(size.Width, maxPicture), "height": math.Min(size.Height, maxPicture), "scale": 1}
	}
	var shot struct{ Data string }
	if err := p.call(ctx, "Page.captureScreenshot", params, &shot); err != nil {
		return "", err
	}
	data, err := base64.StdEncoding.DecodeString(shot.Data)
	if err != nil {
		return "", err
	}
	dir, err := os.MkdirTemp("", "browseruse-")
	if err != nil {
		return "", err
	}
	path := filepath.Join(dir, "page.png")
	return path, atomicfile.WriteFile(path, data, 0o600)
}

// files waits for the downloads that have begun and gives them their names.
func (p *page) files(ctx context.Context, dir string) []SavedFile {
	_ = until(ctx, func() bool {
		p.mu.Lock()
		defer p.mu.Unlock()
		for _, d := range p.downloads {
			if !d.over {
				return false
			}
		}
		return true
	})
	p.mu.Lock()
	defer p.mu.Unlock()
	var out []SavedFile
	taken := map[string]bool{}
	for _, d := range p.downloads {
		f := SavedFile{URL: short(d.url, 500), Name: fileName(d.name, taken)}
		switch {
		case d.ok:
			f.Path = filepath.Join(dir, f.Name)
			if err := os.Rename(filepath.Join(dir, d.id), f.Path); err != nil {
				f.Path, f.Error = "", err.Error()
			}
		case d.size > maxDownload:
			f.Error = "it is larger than 200 MB"
		case !d.over:
			f.Error = "it did not arrive in time"
		default:
			f.Error = "the download was broken off"
		}
		out = append(out, f)
	}
	return out
}

func fileName(name string, taken map[string]bool) string {
	name = strings.TrimSpace(strings.Map(func(r rune) rune {
		if r < 32 || strings.ContainsRune(`\/:*?"<>|`, r) {
			return '_'
		}
		return r
	}, name))
	name = strings.Trim(name, ".")
	if name == "" {
		name = "download.bin"
	}
	base, ext := strings.TrimSuffix(name, filepath.Ext(name)), filepath.Ext(name)
	for i := 2; taken[strings.ToLower(name)]; i++ {
		name = fmt.Sprintf("%s-%d%s", base, i, ext)
	}
	taken[strings.ToLower(name)] = true
	return name
}
