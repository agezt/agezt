// SPDX-License-Identifier: MIT

package builtintools

// Provenance: tools_helpers.go: 4 netguard-capable build functions (buildHTTP,
//             buildBrowserRead, buildBrowserAction, buildWebSearch) split off from
//             tools.go during the Day 211 god-file refactor (#140). Public API
//             unchanged.

import (
	"cmp"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/internal/strutil"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/contract/toolregapi"
	"github.com/agezt/agezt/kernel/platform/netout"
	"github.com/agezt/agezt/plugins/tools/browser"
	"github.com/agezt/agezt/plugins/tools/browser/chrome"
	httptool "github.com/agezt/agezt/plugins/tools/http"
	websearch "github.com/agezt/agezt/plugins/tools/websearch"
)

func buildHTTP(d toolregapi.BuildDeps) (toolregapi.Built, error) {
	e, desc := httpEgress(d)
	ht := httptool.New()
	ht.AllowAll, ht.AllowedHosts = e.AnyHost, e.AllowedHosts
	ht.AllowLoopback, ht.AllowPrivate = e.AllowLoopback, e.AllowPrivate
	if e.AllowPrivate {
		fmt.Fprintln(d.Stderr, "WARNING: AGEZT_HTTP_ALLOW_PRIVATE=1 lets the http and fetch tools reach the private network.")
	}
	return toolregapi.Built{Tool: ht, Desc: "http(" + desc + ")"}, nil
}

// httpEgress is the egress posture of the two tools governed as the http.*
// capabilities — http and fetch — so restricting one restricts both. fetch used
// to ignore AGEZT_HTTP_ALLOWED_HOSTS, which left an unrestricted download path
// beside a restricted http tool.
//
// Default-ALLOW (M818, owner law): any PUBLIC host is reachable out of the box;
// the opt-OUT is a non-empty AGEZT_HTTP_ALLOWED_HOSTS (comma-separated), which
// RESTRICTS the tools to just those hosts. The SSRF egress guard (loopback /
// private / cloud-metadata refused) is the hard floor and stays on regardless —
// relaxed only by the explicit AGEZT_HTTP_ALLOW_* flags. AGEZT_ALLOW_ALL=1 (and
// AGEZT_HTTP_ALLOW_ALL=1 for hosts) is the master permissive switch (M611).
func httpEgress(d toolregapi.BuildDeps) (netout.Egress, string) {
	var e netout.Egress
	if hostsCSV := d.Get(brand.EnvPrefix + "HTTP_ALLOWED_HOSTS"); strings.TrimSpace(hostsCSV) != "" {
		e.AllowedHosts = splitHosts(nil, hostsCSV)
	}
	e.AnyHost = len(e.AllowedHosts) == 0 || d.AllowAll || d.Get(brand.EnvPrefix+"HTTP_ALLOW_ALL") == "1"
	e.AllowLoopback = d.AllowAll || d.Get(brand.EnvPrefix+"HTTP_ALLOW_LOOPBACK") == "1"
	e.AllowPrivate = d.AllowAll || d.Get(brand.EnvPrefix+"HTTP_ALLOW_PRIVATE") == "1"

	egress := "guarded"
	switch {
	case e.AllowLoopback && e.AllowPrivate:
		egress = "loopback+private-ok"
	case e.AllowLoopback:
		egress = "loopback-ok"
	case e.AllowPrivate:
		egress = "private-ok"
	}
	if e.AnyHost {
		return e, "any host, egress=" + egress
	}
	return e, fmt.Sprintf("hosts=%d, egress=%s", len(e.AllowedHosts), egress)
}

// buildBrowserRead — same allowlist pattern as http (uses AGEZT_BROWSER_* env
// vars; deliberately separate from http's allowlist so operators can grant
// browser-read access to a wider domain set than POSTs). Same default-ALLOW
// posture as http (M818): any public host out of the box; a non-empty
// AGEZT_BROWSER_ALLOWED_HOSTS is the opt-OUT that restricts it.
func buildBrowserRead(d toolregapi.BuildDeps) (toolregapi.Built, error) {
	br := browser.New()
	browserRestricted := false
	if hostsCSV := d.Get(brand.EnvPrefix + "BROWSER_ALLOWED_HOSTS"); strings.TrimSpace(hostsCSV) != "" {
		br.AllowedHosts = splitHosts(br.AllowedHosts, hostsCSV)
		browserRestricted = len(br.AllowedHosts) > 0
	}
	if !browserRestricted {
		br.AllowAll = true // default-allow
	}
	if d.AllowAll || d.Get(brand.EnvPrefix+"BROWSER_ALLOW_ALL") == "1" {
		br.AllowAll = true
		browserRestricted = false
	}
	// Egress guard (M16): browser.read refuses internal/metadata addresses by
	// default, even for allowlisted/AllowAll hosts. Relax per range for local use.
	if d.AllowAll || d.Get(brand.EnvPrefix+"BROWSER_ALLOW_LOOPBACK") == "1" {
		br.AllowLoopback = true
	}
	if d.AllowAll || d.Get(brand.EnvPrefix+"BROWSER_ALLOW_PRIVATE") == "1" {
		br.AllowPrivate = true
		fmt.Fprintln(d.Stderr, "WARNING: AGEZT_BROWSER_ALLOW_PRIVATE=1 lets browser.read reach the private network.")
	}
	desc := "browser.read(any host)"
	if browserRestricted {
		desc = fmt.Sprintf("browser.read(hosts=%d)", len(br.AllowedHosts))
	}
	// Session cookie jar (M1.mm), opt-in. A refactor once replaced this with a
	// comment pointing at browser.cookies — a different tool, gated by
	// AGEZT_BROWSER_ACTIONS — so the documented setting silently did nothing.
	if d.Get(brand.EnvPrefix+"BROWSER_COOKIES") == "1" {
		if err := br.EnableCookies(); err != nil {
			return toolregapi.Built{}, fmt.Errorf("%sBROWSER_COOKIES: %w", brand.EnvPrefix, err)
		}
		desc += "+cookies"
	}
	return toolregapi.Built{Tool: br, Desc: desc}, nil
}

// BrowserSessions are the browser sessions of this install, for the tool and for the owner's
// list of them.
func BrowserSessions(get func(string) string, baseDir string) browser.Sessions {
	return browser.Sessions{Root: cmp.Or(strings.TrimSpace(get(brand.EnvPrefix+"BROWSER_ACTION_SESSION_DIR")), filepath.Join(baseDir, "browser-sessions"))}
}

// BrowserSignIn is where the owner signs in for the agents, in the browser that they use.
func BrowserSignIn(tools map[string]toolapi.Tool) *browser.Desk {
	tool, _ := tools["browser.action"].(*browser.ActionTool)
	return browser.NewDesk(tool)
}

// specBrowserAction wraps buildBrowserAction with the post-Open Configure hook:
// the artifact index is injected so screenshots/downloads become durable
// Files-view artifacts instead of temp-file-only paths. The hook closes over
// the concrete *browser.ActionTool its own Build produced — no string-keyed
// downcast, and nil when the spec gated itself off.
func buildBrowserAction(d toolregapi.BuildDeps) (toolregapi.Built, *browser.ActionTool, error) {
	if !strutil.IsOn(d.Get(brand.EnvPrefix + "BROWSER_ACTIONS")) {
		return toolregapi.Built{}, nil, nil
	}
	// The installed browser, unless the owner names a Playwright driver.
	ba := browser.NewAction(d.Get(brand.EnvPrefix+"BROWSER_ACTION_NODE"), d.Get(brand.EnvPrefix+"BROWSER_ACTION_DRIVER"))
	if ba == nil {
		program := strings.TrimSpace(d.Get(brand.EnvPrefix + "BROWSER_PATH"))
		if program == "" {
			program = chrome.Find()
		} else if st, err := os.Stat(program); err != nil || st.IsDir() {
			fmt.Fprintf(d.Stderr, "WARNING: agents have no browser: %sBROWSER_PATH is no program: %s\n", brand.EnvPrefix, program)
			return toolregapi.Built{}, nil, nil
		}
		if ba = browser.NewChromeAction(program); ba == nil {
			fmt.Fprintf(d.Stderr, "WARNING: agents have no browser: no Chrome, Edge or Chromium was found. Install one, or set %sBROWSER_PATH.\n", brand.EnvPrefix)
			return toolregapi.Built{}, nil, nil
		}
	}
	actionRestricted := false
	if hostsCSV := d.Get(brand.EnvPrefix + "BROWSER_ACTION_ALLOWED_HOSTS"); strings.TrimSpace(hostsCSV) != "" {
		ba.AllowedHosts = splitHosts(ba.AllowedHosts, hostsCSV)
		actionRestricted = len(ba.AllowedHosts) > 0
	}
	if !actionRestricted {
		ba.AllowAll = true
	}
	if d.AllowAll || strutil.IsOn(d.Get(brand.EnvPrefix+"BROWSER_ACTION_ALLOW_ALL")) {
		ba.AllowAll = true
		actionRestricted = false
	}
	if d.AllowAll || strutil.IsOn(d.Get(brand.EnvPrefix+"BROWSER_ACTION_ALLOW_LOOPBACK")) {
		ba.AllowLoopback = true
	}
	if d.AllowAll || strutil.IsOn(d.Get(brand.EnvPrefix+"BROWSER_ACTION_ALLOW_PRIVATE")) {
		ba.AllowPrivate = true
		fmt.Fprintln(d.Stderr, "WARNING: AGEZT_BROWSER_ACTION_ALLOW_PRIVATE=1 lets browser.action reach private-network pages.")
	}
	if strutil.IsOn(d.Get(brand.EnvPrefix + "BROWSER_ACTION_ALLOW_USER_PROFILE")) {
		if dir := strings.TrimSpace(d.Get(brand.EnvPrefix + "BROWSER_ACTION_USER_DATA_DIR")); dir != "" {
			ba.AllowUserProfile = true
			ba.UserDataDir = dir
			fmt.Fprintln(d.Stderr, "WARNING: AGEZT_BROWSER_ACTION_ALLOW_USER_PROFILE=1 lets browser.action run with an operator-configured persistent browser profile.")
		} else {
			fmt.Fprintln(d.Stderr, "WARNING: AGEZT_BROWSER_ACTION_ALLOW_USER_PROFILE=1 ignored because AGEZT_BROWSER_ACTION_USER_DATA_DIR is empty.")
		}
	}
	if strutil.IsOn(d.Get(brand.EnvPrefix + "BROWSER_ACTION_ALLOW_REMOTE_CDP")) {
		if cdpURL := strings.TrimSpace(d.Get(brand.EnvPrefix + "BROWSER_ACTION_REMOTE_CDP_URL")); cdpURL != "" {
			ba.AllowRemoteCDP = true
			ba.RemoteCDPURL = cdpURL
			fmt.Fprintln(d.Stderr, "WARNING: AGEZT_BROWSER_ACTION_ALLOW_REMOTE_CDP=1 lets browser.action attach to an operator-configured remote Chrome DevTools endpoint.")
		} else {
			fmt.Fprintln(d.Stderr, "WARNING: AGEZT_BROWSER_ACTION_ALLOW_REMOTE_CDP=1 ignored because AGEZT_BROWSER_ACTION_REMOTE_CDP_URL is empty.")
		}
	}
	ba.SessionRoot = BrowserSessions(d.Get, d.BaseDir).Root
	if ba.TenantsDir = d.TenantsDir; ba.TenantsDir == "" {
		ba.TenantsDir = filepath.Join(d.BaseDir, "tenants")
	}
	extra := map[string]toolapi.Tool{}
	for _, tool := range browser.NewActionVerbTools(ba) {
		extra[tool.Definition().Name] = tool
	}
	desc := "browser.action+verbs(any public host)"
	if actionRestricted {
		desc = fmt.Sprintf("browser.action+verbs(hosts=%d)", len(ba.AllowedHosts))
	}
	return toolregapi.Built{Tool: ba, Extra: extra, Desc: desc}, ba, nil
}

// buildWebSearch — keyword search against a public engine, returning result
// titles/URLs/snippets. The capability that lets the agent DISCOVER a URL
// (then fetch it with http/browser.read), not just fetch one it was handed.
// The engine host is fixed, so there's no host allowlist; the egress guard
// still refuses internal/metadata addresses (relaxed under ALLOW_ALL for
// parity with the other network tools). Always registered — no secret needed.
func buildWebSearch(d toolregapi.BuildDeps) (toolregapi.Built, error) {
	ws := websearch.New()
	if d.AllowAll {
		ws.AllowLoopback = true
		ws.AllowPrivate = true
	}
	return toolregapi.Built{Tool: ws, Desc: "web_search(duckduckgo)"}, nil
}
