package browser

// Provenance: SPDX-License-Identifier: MIT browser.action tool: ActionTool struct +
//             actionArtifactIndexer + actionRunSpec + actionRunOutput types +
//             NewAction + setter methods + Definition (the JSON schema the model
//             sees). The Default*/Max*/actionProfile* constants live here because
//             every other file in the package references them. Split from action.go
//             during Day 211 god-file refactor (#38). Public API unchanged.

import (
	"context"
	"encoding/json"
	"net"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/contract/remoteapi"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/edict"
)

const (
	// DefaultActionTimeout caps one browser action run.
	DefaultActionTimeout = 30 * time.Second
	// MaxActionTimeout is the hard ceiling for a model-requested run.
	MaxActionTimeout = 120 * time.Second
	// DefaultActionMaxTextChars caps extracted text returned to the model.
	DefaultActionMaxTextChars = 64 * 1024
	// MaxActionDriverOutputBytes caps stdout/stderr captured from the driver.
	MaxActionDriverOutputBytes = 512 * 1024

	actionProfileIsolated     = "isolated"
	actionProfileSession      = "session"
	actionProfileUserAttached = "user-attached"
	actionProfileRemoteCDP    = "remote-cdp"
)

// ActionTool is the governed, first-party browser action wrapper. Each call opens the
// browser that is installed on this computer (package chrome), or runs a Playwright driver
// if the owner names one, performs the requested action list, extracts
// text/html/selector text, optionally writes a screenshot, and exits. By default every call is isolated; profile=session can carry browser
// state through an AGEZT-managed persistent context directory.
type ActionTool struct {
	// Program is the browser to start when there is no driver.
	Program string
	// NodePath is the node executable. Empty defaults to "node".
	NodePath string
	// DriverPath is the path to browse.mjs (usually the materialized
	// browser-use bundle's scripts/browse.mjs).
	DriverPath string
	// DriverDir is the working directory for node. Empty uses DriverPath's dir.
	DriverDir string

	AllowedHosts  []string
	AllowAll      bool
	AllowLoopback bool
	AllowPrivate  bool

	// OnBlock, if set, is called (resolved IP, reason) when the egress guard
	// refuses a dial, so the host can journal it as a netguard.blocked event.
	OnBlock func(ip, reason string)

	AllowUserProfile bool
	UserDataDir      string
	AllowRemoteCDP   bool
	RemoteCDPURL     string
	SessionRoot      string
	TenantsDir       string // holds a folder for each tenant; empty: a tenant has no sessions

	Timeout      time.Duration
	MaxTextChars int
	Now          func() int64

	lookupIP func(context.Context, string, string) ([]net.IP, error)
	run      func(context.Context, actionRunSpec) (actionRunOutput, error)
	index    actionArtifactIndexer

	openSignIn func(ctx context.Context, url, dir string) error // nil: chrome.SignIn
	canSee     func() bool                                      // nil: whether this computer shows a window to somebody
	signInWait time.Duration                                    // 0: signInTime
}

type actionArtifactIndexer interface {
	PutEntry(meta remoteapi.Artifact, data []byte, createdMs int64) (remoteapi.Artifact, error)
}

type actionRunSpec struct {
	Dir        string
	NodePath   string
	DriverPath string
	Spec       []byte
}

type actionRunOutput struct {
	Stdout string
	Stderr string
}

// NewAction returns a governed browser action tool. A blank driver path keeps
// the tool unavailable so daemon registration can stay opt-in.
func NewAction(nodePath, driverPath string) *ActionTool {
	if strings.TrimSpace(driverPath) == "" {
		return nil
	}
	if strings.TrimSpace(nodePath) == "" {
		nodePath = "node"
	}
	return &ActionTool{
		NodePath:     nodePath,
		DriverPath:   driverPath,
		MaxTextChars: DefaultActionMaxTextChars,
		Now:          func() int64 { return time.Now().UnixMilli() },
		lookupIP:     net.DefaultResolver.LookupIP,
		run:          runActionDriver,
	}
}

// NewChromeAction returns a governed browser action tool that drives an installed browser,
// or nil without one.
func NewChromeAction(program string) *ActionTool {
	if strings.TrimSpace(program) == "" {
		return nil
	}
	t := &ActionTool{
		Program:      program,
		MaxTextChars: DefaultActionMaxTextChars,
		Now:          func() int64 { return time.Now().UnixMilli() },
		lookupIP:     net.DefaultResolver.LookupIP,
	}
	t.run = t.runChrome
	return t
}

// engine names what opens the pages, for the record of what a call touches.
func (t *ActionTool) engine() string {
	if t.DriverPath != "" {
		return "driver: " + t.DriverPath
	}
	return "browser: " + t.Program
}

// SetIndex injects the artifact index after the kernel opens. When set,
// screenshot/download files that the browser produced are copied into
// the Files view as durable artifacts.
func (t *ActionTool) SetIndex(idx actionArtifactIndexer) { t.index = idx }

// SetOnBlock installs the egress-guard audit callback (toolreg.NetguardAware).
func (t *ActionTool) SetOnBlock(fn func(ip, reason string)) { t.OnBlock = fn }

func (t *ActionTool) Definition() toolapi.ToolDef {
	hosts := strings.Join(t.AllowedHosts, ", ")
	if t.AllowAll {
		hosts = "all hosts allowed by tool config"
	} else if hosts == "" {
		hosts = "none configured"
	}
	return toolapi.ToolDef{
		Name:  "browser.action",
		Brief: "several steps on a page in one call: click, fill in, choose, wait, download, screenshot",
		Description: "Open a page in a real headless browser, run a list of steps on it, and return its text (or html, or what a " +
			"selector matches), a snapshot of what can be clicked, and events; also screenshots, downloads, and cookies " +
			"when asked. Use it when a page needs JavaScript or interaction; to only read a page use browser.read. With " +
			"profile=session, cookies stay and tab_id keeps the last URL; there is no live tab.",
		InputSchema: json.RawMessage(`{
  "type": "object",
  "anyOf": [{"required":["url"]}, {"required":["tab_id"]}],
  "properties": {
    "url": {"type":"string", "description":"http/https URL; needed unless tab_id has one saved."},
    "actions": {"type":"array", "items":{"type":"object", "required":["type"], "properties":{
      "type": {"type":"string", "enum":["goto","click","fill","type","press","select","check","uncheck","hover","scroll","wait","dialog"]},
      "url": {"type":"string", "description":"For goto: absolute http/https URL."},
      "selector": {"type":"string", "description":"CSS or Playwright text selector. Every step needs it but goto, wait and scroll."},
      "value": {"type":"string", "description":"fill/type/select. dialog: accept, dismiss or a text, for later questions of the page (else dismissed)."},
      "key": {"type":"string", "description":"press: default Enter."},
      "ms": {"type":"integer", "description":"wait: how long, without a selector."},
      "x": {"type":"integer"},
      "y": {"type":"integer"},
      "delay_ms": {"type":"integer", "description":"type: pause between characters."}
    }}},
    "screenshot": {"type":"boolean", "description":"Default true."},
    "full_page": {"type":"boolean", "description":"Default false."},
    "snapshot": {"type":"boolean", "description":"Refs/selectors of the visible interactive elements. Default true."},
    "snapshot_limit": {"type":"integer", "description":"Default 60, max 200."},
    "events": {"type":"boolean", "description":"Console, page and network events. Default true."},
    "event_limit": {"type":"integer", "description":"Of each kind; default 50, max 200."},
    "downloads": {"type":"boolean", "description":"Save what the page downloads. Default true."},
    "cookies": {"type":"boolean", "description":"Return them; their values are secret. Default false."},
    "profile": {"type":"string", "enum":["isolated","session","user-attached","remote-cdp"], "description":"Default isolated. session keeps cookies under session_id; the other two need the owner's permission."},
    "session_id": {"type":"string"},
    "tab_id": {"type":"string", "description":"profile=session: a name for the page; later calls may leave out url."},
    "viewport": {"type":"object", "properties":{
      "width": {"type":"integer", "description":"Default 1280."},
      "height": {"type":"integer", "description":"Default 720."}
    }},
    "extract": {"type":"string", "description":"text, html, or a selector."},
    "timeout_ms": {"type":"integer", "description":"Default 30000, max 120000."},
    "max_chars": {"type":"integer", "description":"Default 65536."}
  }
}`),
		Capability: toolapi.ToolCapability{Name: string(edict.CapBrowserAction)},
		Effect: toolapi.ToolEffect{
			Class: toolapi.EffectIrreversible,
			PredictedEffects: []string{
				"launch a headless browser process and navigate to an allowed HTTP(S) page",
				"perform user-like page actions that may trigger remote-side effects",
				"optionally write local screenshot and download files from the page state",
			},
			AffectedResources: []string{"allowed browser.action hosts: " + hosts, t.engine(), "local artifact store when available"},
			RollbackNotes:     "Local screenshots/download artifacts can be deleted. Remote browser actions cannot be generically rolled back; compensate in the target service when possible.",
			Confidence:        0.55,
		},
	}
}
