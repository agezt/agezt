// SPDX-License-Identifier: MIT

package browser

// Provenance: Package browser: ActionVerbTool + ActionVerb* consts +
//             NewActionVerbTools + Definition + Invoke + actionVerbInput struct (the
//             contract surface for the small first-class browser.* verbs). The
//             per-verb → action.Input conversion moved to action_verbs_convert.go;
//             the per-verb toolapi.Tool metadata (description / effect / schema) moved
//             to action_verbs_meta.go. Day-211 god-file split. Public API unchanged.

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/edict"
)

const (
	ActionVerbOpen       = "browser.open"
	ActionVerbSnapshot   = "browser.snapshot"
	ActionVerbClick      = "browser.click"
	ActionVerbType       = "browser.type"
	ActionVerbWait       = "browser.wait"
	ActionVerbScreenshot = "browser.screenshot"
	ActionVerbDownloads  = "browser.downloads"
	ActionVerbCookies    = "browser.cookies"
	ActionVerbTabs       = "browser.tabs"
	ActionVerbClose      = "browser.close"
	ActionVerbSignIn     = "browser.sign_in"
)

// ActionVerbTool exposes small first-class browser.* verbs over the same
// Playwright engine as browser.action. By default each call is isolated; when
// profile=session is requested, calls share an AGEZT-managed persistent browser
// context directory until browser.close removes it.
type ActionVerbTool struct {
	Name string
	Base *ActionTool
}

// NewActionVerbTools returns the visible browser.* family backed by base.
func NewActionVerbTools(base *ActionTool) []toolapi.Tool {
	if base == nil {
		return nil
	}
	names := []string{
		ActionVerbOpen,
		ActionVerbSnapshot,
		ActionVerbClick,
		ActionVerbType,
		ActionVerbWait,
		ActionVerbScreenshot,
		ActionVerbDownloads,
		ActionVerbCookies,
		ActionVerbTabs,
		ActionVerbClose,
	}
	if base.canSignIn() {
		names = append(names, ActionVerbSignIn)
	}
	out := make([]toolapi.Tool, 0, len(names))
	for _, name := range names {
		out = append(out, &ActionVerbTool{Name: name, Base: base})
	}
	return out
}

func (t *ActionVerbTool) Definition() toolapi.ToolDef {
	question := ""
	if t.Name == ActionVerbSignIn {
		question = signInQuestion()
	}
	return toolapi.ToolDef{
		Name:        t.Name,
		Brief:       actionVerbBriefs[t.Name],
		Description: actionVerbDescription(t.Name),
		InputSchema: actionVerbSchema(t.Name),
		// Every verb drives the same Playwright engine as browser.action, so
		// it is gated on the same axis.
		Capability: toolapi.ToolCapability{Name: string(edict.CapBrowserAction)},
		Effect:     actionVerbEffect(t.Name),
		AsksPerson: question,
	}
}

func (t *ActionVerbTool) Invoke(ctx context.Context, raw json.RawMessage) (toolapi.Result, error) {
	if t == nil || t.Base == nil {
		return errResult("browser action driver not configured"), nil
	}
	t = &ActionVerbTool{Name: t.Name, Base: t.Base.forTenant(ctx)}
	var in actionVerbInput
	if err := json.Unmarshal(raw, &in); err != nil {
		return toolapi.Result{}, fmt.Errorf("%s: parse input: %w", t.Name, err)
	}
	if t.Name == ActionVerbClose {
		var out string
		var err error
		if strings.TrimSpace(in.TabID) != "" {
			out, err = t.Base.CloseTab(in.SessionID, in.TabID)
		} else {
			out, err = t.Base.CloseSession(in.SessionID)
		}
		if err != nil {
			return errResult(err.Error()), nil
		}
		return toolapi.Result{Output: out}, nil
	}
	if t.Name == ActionVerbSignIn {
		return t.Base.signIn(ctx, in), nil
	}
	if t.Name == ActionVerbTabs {
		out, err := t.Base.ListTabs(in.SessionID)
		if err != nil {
			return errResult(err.Error()), nil
		}
		return toolapi.Result{Output: out}, nil
	}
	if err := t.resolveRef(&in); err != nil {
		return errResult(err.Error()), nil
	}
	converted, err := actionVerbToActionInput(t.Name, in)
	if err != nil {
		return errResult(err.Error()), nil
	}
	spec, err := json.Marshal(converted)
	if err != nil {
		return toolapi.Result{}, fmt.Errorf("%s: marshal action input: %w", t.Name, err)
	}
	return t.Base.Invoke(ctx, spec)
}

type actionVerbInput struct {
	URL           string           `json:"url"`
	Actions       []browserStep    `json:"actions,omitempty"`
	Ref           string           `json:"ref,omitempty"`
	Selector      string           `json:"selector,omitempty"`
	Value         string           `json:"value,omitempty"`
	Key           string           `json:"key,omitempty"`
	Submit        bool             `json:"submit,omitempty"`
	DelayMS       int64            `json:"delay_ms,omitempty"`
	WaitSelector  string           `json:"wait_selector,omitempty"`
	WaitMS        int64            `json:"wait_ms,omitempty"`
	Screenshot    *bool            `json:"screenshot,omitempty"`
	FullPage      bool             `json:"full_page,omitempty"`
	Snapshot      *bool            `json:"snapshot,omitempty"`
	SnapshotLimit int              `json:"snapshot_limit,omitempty"`
	Events        *bool            `json:"events,omitempty"`
	EventLimit    int              `json:"event_limit,omitempty"`
	Downloads     *bool            `json:"downloads,omitempty"`
	Cookies       bool             `json:"cookies,omitempty"`
	Profile       string           `json:"profile,omitempty"`
	SessionID     string           `json:"session_id,omitempty"`
	TabID         string           `json:"tab_id,omitempty"`
	Viewport      *browserViewport `json:"viewport,omitempty"`
	Extract       string           `json:"extract,omitempty"`
	TimeoutMS     int64            `json:"timeout_ms,omitempty"`
	MaxChars      int              `json:"max_chars,omitempty"`
}

// actionVerbBriefs has no line for browser.open: it is where work with a browser begins.
var actionVerbBriefs = map[string]string{
	"browser.click":      "click on an open page",
	"browser.type":       "type into a field of a page",
	"browser.wait":       "wait for something on a page",
	"browser.snapshot":   "what can be clicked on a page now",
	"browser.screenshot": "save a picture of a page",
	"browser.downloads":  "save the files behind a click on a page",
	"browser.cookies":    "the cookies of a page",
	"browser.tabs":       "the tabs saved in a browser session",
	"browser.close":      "end a browser session",
	"browser.sign_in":    "the person signs in to a site in a window; use it whenever a site wants a password or a code, never ask for one",
}
