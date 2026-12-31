// SPDX-License-Identifier: MIT

package chrome

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image/png"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/netguard"
)

const shopPage = `<!doctype html><title>Shop</title>
<style>#cover{position:fixed;inset:0;background:#fff8} .box{position:absolute;opacity:0;width:0;height:0} #far{display:block;margin-top:3000px}</style>
<h1>Things to buy</h1>
<form id="f" action="/found"><label for="q">Search</label> <input id="q" name="q" placeholder="what?"> <input type="submit" value="Look"></form>
<select id="size"><option value="s">Small</option><option value="l">Large one</option></select>
<label id="gift"><input class="box" type="checkbox" id="wrap"><span>Wrap it</span></label>
<div contenteditable="true" id="note">old</div>
<textarea id="long"></textarea>
<button id="late" disabled>Wait for me</button>
<a href="/file.csv">Price list</a>
<p><a href="/slow">Slow page</a></p>
<a id="far" href="/found?q=far">Far away</a>
<div id="shadow"></div><div id="log"></div>
<script>
 const log = (s) => document.querySelector("#log").textContent += s + ";";
 for (const id of ["q","long"]) document.getElementById(id).addEventListener("keydown", (e) => log("key " + e.key));
 for (const id of ["q","size","wrap"]) document.getElementById(id).addEventListener("change", (e) => log(id + "=" + (e.target.type === "checkbox" ? e.target.checked : e.target.value)));
 setTimeout(() => { late.disabled = false; late.onclick = () => log("late " + confirm("sure?")); }, 400);
 const r = shadow.attachShadow({mode: "open"}); r.innerHTML = "<button>Inside</button>"; r.querySelector("button").onclick = () => log("inside");
 console.log("hello", 42); setTimeout(() => { throw new Error("oops") });
</script>`

// asked counts the requests for a page of localhost, the site that is not allowed.
var asked atomic.Int32

func shop(t *testing.T) string {
	t.Helper()
	mux := http.NewServeMux()
	page := func(w http.ResponseWriter, body string) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write([]byte(body))
	}
	mux.HandleFunc("/{$}", func(w http.ResponseWriter, _ *http.Request) { page(w, shopPage) })
	mux.HandleFunc("/found", func(w http.ResponseWriter, r *http.Request) {
		page(w, "<title>Found</title><p id=r>You looked for "+r.FormValue("q")+"</p>")
	})
	mux.HandleFunc("/slow", func(w http.ResponseWriter, _ *http.Request) {
		time.Sleep(700 * time.Millisecond)
		page(w, "<title>Slow</title><p>At last</p>")
	})
	mux.HandleFunc("/filled", func(w http.ResponseWriter, _ *http.Request) {
		page(w, `<title>Filled</title><div id=o>Loading</div><script>fetch("/slow").then(() => fetch("/slow")).then(() => o.textContent = "Three orders")</script>`)
	})
	mux.HandleFunc("/restless", func(w http.ResponseWriter, _ *http.Request) {
		page(w, `<title>Restless</title><div id=o></div><script>setInterval(() => o.textContent += "tick ", 50)</script>`)
	})
	mux.HandleFunc("/tabs", func(w http.ResponseWriter, _ *http.Request) {
		page(w, `<title>Tabs</title><a id=link target=_blank href="/found?q=tab">Open</a> <button id=win onclick="window.open('/closes')">Sign in</button><div id=o></div>`)
	})
	mux.HandleFunc("/snatch", func(w http.ResponseWriter, _ *http.Request) {
		page(w, `<title>Snatch</title><input id=q oninput="if (this.value.length === 2) window.open('/greedy')">`)
	})
	mux.HandleFunc("/hurries", func(w http.ResponseWriter, _ *http.Request) {
		page(w, `<title>Hurries</title><input id=q oninput="if (this.value.length === 2) location.href='/greedy'">`)
	})
	mux.HandleFunc("/asks", func(w http.ResponseWriter, _ *http.Request) {
		page(w, `<title>Asks</title><button onclick="document.title='got '+prompt('Name?')">Go</button>`)
	})
	mux.HandleFunc("/snatches", func(w http.ResponseWriter, r *http.Request) {
		to, _ := json.Marshal(r.FormValue("to"))
		page(w, `<title>Snatches</title><button onclick='opener.location.href=`+string(to)+`;setTimeout(()=>window.close(),300)'>Go</button>`)
	})
	mux.HandleFunc("/greedy", func(w http.ResponseWriter, _ *http.Request) {
		page(w, `<title>Greedy</title><input autofocus oninput="document.title='got '+this.value">`)
	})
	mux.HandleFunc("/closes", func(w http.ResponseWriter, _ *http.Request) {
		page(w, `<title>Window</title><button onclick="opener.document.querySelector('#o').textContent='signed in';window.close()">Done</button>`)
	})
	mux.HandleFunc("/opens", func(w http.ResponseWriter, r *http.Request) {
		to, _ := json.Marshal(r.FormValue("to"))
		page(w, `<title>Opens</title><button onclick='window.open(`+string(to)+`)'>Go</button>`)
	})
	mux.HandleFunc("/questions", func(w http.ResponseWriter, _ *http.Request) {
		page(w, `<title>Questions</title><button onclick="this.textContent=confirm('Delete all?')+' '+prompt('Name?')">Go</button><input id=q>
			<script>addEventListener("beforeunload", (e) => { e.preventDefault(); e.returnValue = "x" })</script>`)
	})
	mux.HandleFunc("/endless", func(w http.ResponseWriter, r *http.Request) {
		page(w, "<title>Endless</title><p>First news</p>")
		for r.Context().Err() == nil {
			_, _ = w.Write([]byte("<p>more</p>"))
			w.(http.Flusher).Flush()
			time.Sleep(50 * time.Millisecond)
		}
	})
	mux.HandleFunc("/outer", func(w http.ResponseWriter, _ *http.Request) {
		page(w, `<title>Outer</title>Pay here<iframe src="/found?q=inner"></iframe>`)
	})
	mux.HandleFunc("/file.csv", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Disposition", `attachment; filename="prices.csv"`)
		_, _ = w.Write([]byte("thing,price\n"))
	})
	mux.HandleFunc("/covered", func(w http.ResponseWriter, _ *http.Request) {
		page(w, `<title>Covered</title><button onclick="document.title='hit'">Under</button><div id="cookie-wall" style="position:fixed;inset:0">Accept?</div>`)
	})
	mux.HandleFunc("/in", func(w http.ResponseWriter, _ *http.Request) {
		http.SetCookie(w, &http.Cookie{Name: "who", Value: "ada", HttpOnly: true}) // ends with the browser
		page(w, "<title>In</title>welcome")
	})
	mux.HandleFunc("/who", func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.Host, "localhost") {
			asked.Add(1)
		}
		who := "nobody"
		if c, err := r.Cookie("who"); err == nil {
			who = c.Value
		}
		page(w, "<title>Who</title>you are "+who)
	})
	mux.HandleFunc("/leave", func(w http.ResponseWriter, r *http.Request) {
		to, _ := json.Marshal(r.FormValue("to"))
		page(w, "<title>Leaving</title>secret <script>location.href="+string(to)+"</script>")
	})
	mux.HandleFunc("/away", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, strings.Replace("http://"+r.Host, "127.0.0.1", "localhost", 1)+"/who", http.StatusFound)
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return srv.URL
}

// slots bounds how many browsers the tests start at once.
var slots = make(chan struct{}, 4)

func slot() func() {
	slots <- struct{}{}
	return func() { <-slots }
}

func needBrowser(t *testing.T) {
	t.Helper()
	if testing.Short() {
		t.Skip("starts a browser")
	}
	if Find() == "" {
		t.Skip("no browser is installed here")
	}
}

func visit(t *testing.T, spec Spec, opts Options) (*Result, error) {
	t.Helper()
	if opts.Guard == nil {
		opts.Guard = netguard.New(netguard.AllowLoopback())
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	return Run(ctx, spec, opts)
}

func TestTheStepsOnAPage(t *testing.T) {
	needBrowser(t)
	base := shop(t)
	no := false
	for name, tc := range map[string]struct {
		steps []Step
		want  []string // in the text of the page
	}{
		"fill in a form and send it": {[]Step{{Type: "fill", Selector: "#q", Value: "tea & café"}, {Type: "click", Selector: "text=Look"}}, []string{"You looked for tea & café"}},
		"type and press Enter":       {[]Step{{Type: "type", Selector: "[name=q]", Value: "kahve ☕"}, {Type: "press", Selector: "#q", Key: "Enter"}}, []string{"You looked for kahve ☕"}},
		"keys and lines": {[]Step{{Type: "type", Selector: "#long", Value: "a\nb"}, {Type: "press", Selector: "#long", Key: "Shift+Tab"}},
			[]string{"key a;key Enter;key b;", "key Tab"}},
		"choose by what is shown":   {[]Step{{Type: "select", Selector: "#size", Value: "Large one"}}, []string{"size=l"}},
		"a box that a label hides":  {[]Step{{Type: "check", Selector: "#wrap"}, {Type: "check", Selector: "#wrap"}, {Type: "uncheck", Selector: "text=Wrap it"}}, []string{"wrap=true;wrap=false"}},
		"editable text":             {[]Step{{Type: "fill", Selector: "#note", Value: "new words"}}, []string{"new words"}},
		"a button that comes later": {[]Step{{Type: "click", Selector: "#late"}}, []string{"late false"}}, // the question is dismissed
		"inside a shadow root":      {[]Step{{Type: "click", Selector: `button:has-text("inside")`}}, []string{"inside;"}},
		"below the window":          {[]Step{{Type: "click", Selector: `role=link[name="far away"]`}}, []string{"You looked for far"}},
		"a slow page": {[]Step{{Type: "click", Selector: `xpath=//a[contains(., "Slow")]`}, {Type: "wait", Selector: "text=At last"}},
			[]string{"At last"}},
		"another page": {[]Step{{Type: "goto", URL: base + "/found?q=two"}}, []string{"You looked for two"}},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			defer slot()()
			got, err := visit(t, Spec{URL: base + "/", Actions: tc.steps, Screenshot: &no, Snapshot: &no}, Options{})
			if err != nil {
				t.Fatal(err)
			}
			for _, want := range tc.want {
				if !strings.Contains(got.Text, want) {
					t.Errorf("no %q in %q", want, got.Text)
				}
			}
		})
	}
}

// Most pages arrive empty and fetch what they show.
func TestAPageIsReadWhenItIsFilled(t *testing.T) {
	needBrowser(t)
	base := shop(t)
	no := false
	for path, want := range map[string]string{"/filled": "Three orders", "/restless": "tick"} { // which never ends
		t.Run(path, func(t *testing.T) {
			t.Parallel()
			defer slot()()
			got, err := visit(t, Spec{URL: base + path, Screenshot: &no, Snapshot: &no}, Options{})
			if err != nil || !strings.Contains(got.Text, want) {
				t.Errorf("%+v %v", got, err)
			}
		})
	}
}

// A page that never stops must not use up the time in which it is read.
func TestTheWaitLeavesTimeToRead(t *testing.T) {
	for left, most := range map[time.Duration]time.Duration{time.Minute: quietWait, 2 * time.Second: time.Second, -time.Second: 0} {
		ctx, cancel := context.WithTimeout(context.Background(), left)
		if got := quietLimit(ctx); got > most {
			t.Errorf("with %s left it waits %s", left, got)
		}
		cancel()
	}
	if got := quietLimit(context.Background()); got != quietWait {
		t.Error(got)
	}
}

func TestWhatAPageGives(t *testing.T) {
	needBrowser(t)
	base := shop(t)
	got, err := visit(t, Spec{URL: base + "/", FullPage: true, Actions: []Step{{Type: "click", Selector: "text=Price list"}}}, Options{})
	if err != nil {
		t.Fatal(err)
	}
	if got.Title != "Shop" || got.URL != base+"/" {
		t.Errorf("%q at %s", got.Title, got.URL)
	}
	if len(got.Downloads) != 1 || got.Downloads[0].Name != "prices.csv" {
		t.Fatalf("downloads %+v", got.Downloads)
	}
	if b, err := os.ReadFile(got.Downloads[0].Path); err != nil || string(b) != "thing,price\n" {
		t.Errorf("file %q %v", b, err)
	}
	b, err := os.ReadFile(got.Screenshot)
	if err != nil {
		t.Fatal(err)
	}
	if img, err := png.DecodeConfig(bytes.NewReader(b)); err != nil || img.Width != 1280 || img.Height < 3000 {
		t.Errorf("picture %+v %v", img, err)
	}
	if e := got.Events; e == nil || len(e.Console) != 1 || e.Console[0].Text != "hello 42" || len(e.Errors) != 1 || !strings.Contains(e.Errors[0], "oops") || len(e.Network) == 0 || e.Network[0].Status != 200 || e.Network[0].Type != "document" || e.Network[0].Method != "GET" {
		t.Errorf("events %+v", got.Events)
	}
	var rows []struct{ Ref, Role, Name, Selector string }
	if err := json.Unmarshal(got.Snapshot, &rows); err != nil {
		t.Fatal(err)
	}
	roles := map[string]string{}
	for _, r := range rows {
		roles[r.Name] = r.Role
	}
	for name, role := range map[string]string{"Search": "textbox", "Look": "button", "Price list": "link", "Inside": "button", "Wait for me": "button"} {
		if roles[name] != role {
			t.Errorf("%q is a %q in the list: %+v", name, roles[name], rows)
		}
	}
	// What the list names can be clicked with the selector that it gives.
	for _, r := range rows {
		if r.Name == "Slow page" {
			next, err := visit(t, Spec{URL: base + "/", Actions: []Step{{Type: "click", Selector: r.Selector}}}, Options{})
			if err != nil || next.Title != "Slow" {
				t.Errorf("%s led to %+v %v", r.Selector, next, err)
			}
		}
	}
	_ = os.RemoveAll(strings.TrimSuffix(got.Screenshot, "page.png"))
	_ = os.Remove(got.Downloads[0].Path)
}

func TestAStepThatCannotBeDoneSaysWhy(t *testing.T) {
	needBrowser(t)
	base := shop(t)
	for name, tc := range map[string]struct {
		url  string
		step Step
		want []string
	}{
		"not there":      {"/", Step{Type: "click", Selector: "#nothing"}, []string{"action 0 (click #nothing): it is not on the page", `The page is "Shop"`}},
		"covered":        {"/covered", Step{Type: "click", Selector: "text=Under"}, []string{"something lies over it", "cookie-wall"}},
		"no such choice": {"/", Step{Type: "select", Selector: "#size", Value: "Huge"}, []string{"there are", "Small"}},
		"bad selector":   {"/", Step{Type: "click", Selector: "a[["}, []string{"not a valid selector"}},
		"no text field":  {"/", Step{Type: "fill", Selector: "text=Look", Value: "x"}, []string{"it takes no text"}},
		"unknown key":    {"/", Step{Type: "press", Selector: "#q", Key: "Entr"}, []string{`unknown key "Entr"`}},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			defer slot()()
			ctx, cancel := context.WithTimeout(context.Background(), 9*time.Second)
			defer cancel()
			_, err := Run(ctx, Spec{URL: base + tc.url, Actions: []Step{tc.step}}, Options{Guard: netguard.New(netguard.AllowLoopback())})
			if err == nil {
				t.Fatal("it was done")
			}
			for _, want := range tc.want {
				if !strings.Contains(err.Error(), want) {
					t.Errorf("no %q in: %v", want, err)
				}
			}
		})
	}
}

func TestASessionKeepsItsCookies(t *testing.T) {
	needBrowser(t)
	base, dir := shop(t), t.TempDir()
	if _, err := visit(t, Spec{URL: base + "/in", UserDataDir: dir, Profile: "session", SessionID: "s"}, Options{}); err != nil {
		t.Fatal(err)
	}
	got, err := visit(t, Spec{URL: base + "/who", UserDataDir: dir, Profile: "session", SessionID: "s", Cookies: true}, Options{})
	if err != nil || !strings.Contains(got.Text, "you are ada") || got.Cookies == nil || !strings.Contains(string(*got.Cookies), `"name":"who"`) {
		t.Errorf("%+v %v", got, err)
	}
	if got, err = visit(t, Spec{URL: base + "/who"}, Options{}); err != nil || !strings.Contains(got.Text, "you are nobody") {
		t.Errorf("without the session: %+v %v", got, err)
	}
}

// The page is on a public site as far as anyone can tell before it opens. What it leads to
// is checked too: by the guard for addresses, by Allow for sites.
func TestTheBrowserStaysWhereItMay(t *testing.T) {
	needBrowser(t)
	base := shop(t)
	var refused []string
	guard := netguard.New(netguard.OnBlock(func(ip, _ string) { refused = append(refused, ip) }))
	if got, err := visit(t, Spec{URL: base + "/who"}, Options{Guard: guard}); err == nil {
		t.Errorf("the page of this computer was opened: %q", got.Text)
	} else if len(refused) == 0 || refused[0] != "127.0.0.1" || !strings.Contains(err.Error(), "127.0.0.1") {
		t.Errorf("refused %v, error %v", refused, err)
	}
	allow := func(_ context.Context, url string) error {
		if strings.HasPrefix(url, "http://127.0.0.1") {
			return nil
		}
		return errors.New("host not allowed")
	}
	away := strings.Replace(base, "127.0.0.1", "localhost", 1) + "/who"
	for name, spec := range map[string]Spec{
		"redirect": {URL: base + "/away"},
		"link":     {URL: base + "/", Actions: []Step{{Type: "fill", Selector: "#note", Value: "x"}, {Type: "goto", URL: away}}},
		"script":   {URL: base + "/leave?to=" + url.QueryEscape(away)},
	} {
		if got, err := visit(t, spec, Options{Allow: allow}); err == nil || !strings.Contains(err.Error(), "host not allowed") {
			t.Errorf("%s: it was followed: %+v %v", name, got, err)
		}
	}
	if n := asked.Load(); n != 0 {
		t.Errorf("the other site was asked %d times", n)
	}
}

func TestFindsAnInstalledBrowser(t *testing.T) {
	env := func(k string) string {
		return map[string]string{"ProgramFiles": `C:\Program Files`, "ProgramFiles(x86)": `C:\Program Files (x86)`, "HOME": "/Users/ada"}[k]
	}
	only := func(p string) func(string) bool { return func(q string) bool { return p == q } }
	none := func(string) string { return "" }
	edge := `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`
	if got := find("windows", env, only(edge), none); got != edge {
		t.Errorf("windows: %q", got)
	}
	mac := "/Users/ada/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
	if got := find("darwin", env, only(mac), none); got != mac {
		t.Errorf("mac: %q", got)
	}
	if got := find("linux", env, only(""), func(n string) string {
		if n == "chromium" {
			return "/usr/bin/chromium"
		}
		return ""
	}); got != "/usr/bin/chromium" {
		t.Errorf("linux: %q", got)
	}
}

func TestKeys(t *testing.T) {
	for in, want := range map[string]struct {
		name string
		mods int
	}{"Enter": {"Enter", 0}, "a": {"a", 0}, "Control+Shift+K": {"K", 10}, "ctrl+a": {"a", 2}, "F5": {"F5", 0}, "+": {"+", 0}, "Shift++": {"+", 8}, "ArrowDown": {"ArrowDown", 0}} {
		if k, mods, err := parseKeys(in); err != nil || k.name != want.name || mods != want.mods {
			t.Errorf("%q: %+v %d %v", in, k, mods, err)
		}
	}
}

func TestFileNames(t *testing.T) {
	taken := map[string]bool{}
	for in, want := range map[string]string{`..\..\evil.exe`: "_.._evil.exe", "": "download.bin"} {
		if got := fileName(in, map[string]bool{}); got != want {
			t.Errorf("%q: %q", in, got)
		}
	}
	if a, b := fileName("a.csv", taken), fileName("A.csv", taken); a != "a.csv" || b != "A-2.csv" {
		t.Errorf("%q %q", a, b)
	}
}

// A browser that already runs stays, and only the tab that was opened in it goes.
func TestABrowserThatAlreadyRuns(t *testing.T) {
	needBrowser(t)
	base, dir := shop(t), t.TempDir()
	guard := netguard.New(netguard.AllowLoopback())
	theirs := exec.Command(Find(), "--headless=new", "--remote-debugging-port=0", "--user-data-dir="+dir, "--no-first-run", "about:blank")
	if err := theirs.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = theirs.Process.Kill(); _ = theirs.Wait(); removeDir(dir) }()
	address := ""
	for end := time.Now().Add(20 * time.Second); address == ""; time.Sleep(20 * time.Millisecond) {
		if b, err := os.ReadFile(filepath.Join(dir, "DevToolsActivePort")); err == nil && len(strings.Fields(string(b))) > 1 {
			address = "http://127.0.0.1:" + strings.Fields(string(b))[0]
		}
		if time.Now().After(end) {
			t.Fatal("the other browser did not start")
		}
	}
	for range 2 {
		got, err := visit(t, Spec{URL: base + "/who", RemoteURL: address, Profile: "remote-cdp"}, Options{Guard: guard})
		if err != nil || got.Title != "Who" {
			t.Fatalf("%+v %v", got, err)
		}
	}
	var tabs []struct{ URL string }
	for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(50 * time.Millisecond) {
		res, err := guard.HTTPClient(5 * time.Second).Get(address + "/json/list")
		if err != nil {
			t.Fatal(err)
		}
		tabs = nil
		err = json.NewDecoder(res.Body).Decode(&tabs)
		res.Body.Close()
		if err != nil {
			t.Fatal(err)
		}
		if !slices.ContainsFunc(tabs, func(tab struct{ URL string }) bool { return strings.HasPrefix(tab.URL, base) }) {
			return
		}
	}
	t.Errorf("the tab stayed: %+v", tabs)
}

func TestAnErrorHidesTheAddressOfABrowser(t *testing.T) {
	_, err := visit(t, Spec{URL: "http://127.0.0.1/", RemoteURL: "http://ada:pass@127.0.0.1:1/x?token=secret"}, Options{})
	if err == nil || strings.Contains(err.Error(), "secret") || strings.Contains(err.Error(), "pass") || !strings.Contains(err.Error(), "http://127.0.0.1:1") {
		t.Errorf("%v", err)
	}
}

func click(selector string) Step { return Step{Type: "click", Selector: selector} }

func TestTheStepsGoOnInANewTab(t *testing.T) {
	needBrowser(t)
	t.Parallel()
	defer slot()()
	site := shop(t)
	r, err := visit(t, Spec{URL: site + "/tabs", Actions: []Step{click("#link"), {Type: "wait", Selector: "#r"}}}, Options{})
	if err != nil || r.Text != "You looked for tab" || !strings.Contains(strings.Join(r.Notes, " "), "opened a new tab") {
		t.Fatalf("%+v, %v", r, err)
	}
	r, err = visit(t, Spec{URL: site + "/tabs", Actions: []Step{click("#win"), click("text=Done"), {Type: "wait", MS: 200}}}, Options{})
	if err != nil || r.Title != "Tabs" || !strings.Contains(r.Text, "signed in") {
		t.Fatalf("after the window closed itself: %+v, %v", r, err)
	}
}

// A new tab was not asked about: the page could show there what the owner does not allow.
func TestANewTabStaysWhereItMay(t *testing.T) {
	needBrowser(t)
	t.Parallel()
	defer slot()()
	site := shop(t)
	before := asked.Load()
	bad := strings.Replace(site, "127.0.0.1", "localhost", 1) + "/who"
	_, err := visit(t, Spec{URL: site + "/opens?to=" + url.QueryEscape(bad), Actions: []Step{click("button"), {Type: "wait", MS: 500}}}, Options{
		Allow: func(_ context.Context, u string) error {
			if strings.HasPrefix(u, "http://localhost") {
				return errors.New("not allowed")
			}
			return nil
		}})
	if err == nil || !strings.Contains(err.Error(), "not allowed") || asked.Load() != before {
		t.Fatalf("err %v, %d requests", err, asked.Load()-before)
	}
}

func TestQuestionsOfAPage(t *testing.T) {
	needBrowser(t)
	t.Parallel()
	defer slot()()
	site := shop(t)
	for answer, want := range map[string]string{"": "false null", "Ada": "true Ada"} {
		steps := []Step{click("button")}
		if answer != "" {
			steps = append([]Step{{Type: "dialog", Value: answer}}, steps...)
		}
		r, err := visit(t, Spec{URL: site + "/questions", Actions: steps}, Options{})
		if err != nil || r.Text != want || len(r.Events.Dialogs) != 2 || r.Events.Dialogs[0].Text != "Delete all?" {
			t.Fatalf("%q: %+v, %v", answer, r, err)
		}
	}
	r, err := visit(t, Spec{URL: site + "/questions", Actions: []Step{{Type: "type", Selector: "#q", Value: "x"}, {Type: "goto", URL: site + "/found?q=on"}}}, Options{})
	if err != nil || r.Title != "Found" {
		t.Fatalf("it asks whether to leave: %+v, %v", r, err)
	}
}

func TestAPageThatIsNotAllThere(t *testing.T) {
	needBrowser(t)
	t.Parallel()
	defer slot()()
	site := shop(t)
	r, err := visit(t, Spec{URL: site + "/outer"}, Options{})
	if err != nil || !strings.Contains(strings.Join(r.Notes, " "), site+"/found?q=inner") {
		t.Fatalf("a page inside: %+v, %v", r, err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	r, err = Run(ctx, Spec{URL: site + "/endless"}, Options{Guard: netguard.New(netguard.AllowLoopback())})
	if err != nil || !strings.Contains(r.Text, "First news") || !strings.Contains(strings.Join(r.Notes, " "), "still loading") {
		t.Fatalf("a page without an end: %+v, %v", r, err)
	}
	if b, err := os.ReadFile("/proc/sys/kernel/core_pattern"); err == nil && strings.HasPrefix(string(b), "|") {
		t.Skip("this system keeps a crashed process until a program has written it down")
	}
	begun := time.Now()
	_, err = visit(t, Spec{URL: site + "/found", Actions: []Step{{Type: "goto", URL: "chrome://crash"}}}, Options{})
	if err == nil || !strings.Contains(err.Error(), "crashed") || time.Since(begun) > 15*time.Second {
		t.Fatalf("a crash after %s: %v", time.Since(begun), err)
	}
}

// deaf is a browser that takes everything and answers nothing.
type deaf struct{ over chan struct{} }

func (d deaf) read() ([]byte, error) { <-d.over; return nil, errors.New("over") }
func (d deaf) write([]byte) error    { return nil }
func (d deaf) close()                { close(d.over) }

func TestWhoWaitsForAPageHearsOfItsEnd(t *testing.T) {
	for method, tc := range map[string]struct {
		session, params string
		want            error
	}{
		"Inspector.targetCrashed":   {"page", `{}`, errCrashed},
		"Target.detachedFromTarget": {"", `{"sessionId":"page"}`, errClosed},
	} {
		p := &page{lives: map[string]*life{}, session: "page"}
		p.c = newConn(deaf{make(chan struct{})}, p.onEvent)
		answer := make(chan error, 1)
		go func() { answer <- p.call(context.Background(), "Runtime.evaluate", nil, nil) }()
		time.Sleep(20 * time.Millisecond)
		p.onEvent(tc.session, method, json.RawMessage(tc.params))
		select {
		case err := <-answer:
			if !errors.Is(err, tc.want) {
				t.Errorf("%s: %v", method, err)
			}
		case <-time.After(10 * time.Second):
			t.Errorf("%s: it still waits", method)
		}
		p.c.close()
	}
}

// A tab that opened in the middle of a text got the rest of it, which may be a password.
func TestATextStaysOnItsPage(t *testing.T) {
	needBrowser(t)
	t.Parallel()
	defer slot()()
	site := shop(t)
	for _, path := range []string{"/snatch", "/hurries"} {
		_, err := visit(t, Spec{URL: site + path, Actions: []Step{{Type: "type", Selector: "#q", Value: "secret word", DelayMS: 150}}}, Options{})
		if err == nil || !strings.Contains(err.Error(), "another page took the place") || strings.Contains(err.Error(), "got ") {
			t.Errorf("%s: %v", path, err)
		}
	}
}

// Other ways for a page that opens tabs to get what is meant for the first one.
func TestATabOfAnotherSiteGetsNothingInOtherWays(t *testing.T) {
	needBrowser(t)
	t.Parallel()
	defer slot()()
	site := shop(t)
	other := strings.Replace(site, "127.0.0.1", "localhost", 1)
	opens := func(to string) string { return site + "/opens?to=" + url.QueryEscape(to) }
	open, fill := click("button"), Step{Type: "fill", Selector: "input", Value: "secret"}

	r, err := visit(t, Spec{URL: opens(other + "/asks"), Actions: []Step{{Type: "dialog", Value: "secret"}, open, open}}, Options{})
	if err != nil || r.Title != "got null" {
		t.Errorf("a question: %+v, %v", r, err)
	}
	// A file does not make the tab the page that the caller chose.
	_, err = visit(t, Spec{URL: opens(other + "/greedy"), Actions: []Step{open, {Type: "goto", URL: site + "/file.csv"}, fill}}, Options{})
	if err == nil || !strings.Contains(err.Error(), "another site") {
		t.Errorf("after a file: %v", err)
	}
	// The tab sends the first page elsewhere and closes.
	back := site + "/snatches?to=" + url.QueryEscape(other+"/greedy")
	_, err = visit(t, Spec{URL: opens(back), Actions: []Step{open, open, {Type: "wait", MS: 800}, fill}}, Options{})
	if err == nil || !strings.Contains(err.Error(), "another site") {
		t.Errorf("after the tab closed: %v", err)
	}
}

func TestNothingIsEnteredInATabOfAnotherSite(t *testing.T) {
	needBrowser(t)
	t.Parallel()
	defer slot()()
	site := shop(t)
	other := strings.Replace(site, "127.0.0.1", "localhost", 1) + "/greedy"
	open, fill := click("button"), Step{Type: "fill", Selector: "input", Value: "secret"}
	_, err := visit(t, Spec{URL: site + "/opens?to=" + url.QueryEscape(other), Actions: []Step{open, fill}}, Options{})
	if err == nil || !strings.Contains(err.Error(), "to another site") || strings.Contains(err.Error(), "got ") {
		t.Fatal(err)
	}
	for to, steps := range map[string][]Step{
		other:     {open, {Type: "goto", URL: other}, fill}, // the caller means it
		"/greedy": {open, fill},                             // the same site
	} {
		r, err := visit(t, Spec{URL: site + "/opens?to=" + url.QueryEscape(to), Actions: steps}, Options{})
		if err != nil || r.Title != "got secret" {
			t.Fatalf("%s: %+v, %v", to, r, err)
		}
	}
}
