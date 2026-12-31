// SPDX-License-Identifier: MIT

package browser

// Provenance: Package browser: per-verb toolapi.Tool metadata (actionVerbDescription +
//             actionVerbEffect + actionVerbSchema + defaultBool). Each verb has a
//             description, an effect annotation, and a JSON schema — these are what
//             Definition assembles into the toolapi.ToolDef. Extracted from
//             action_verbs.go during the Day-211 god-file split. Public API
//             unchanged.

import (
	"encoding/json"

	"github.com/agezt/agezt/kernel/contract/toolapi"
)

func defaultBool(v *bool, fallback bool) *bool {
	if v != nil {
		return v
	}
	return &fallback
}

// The ten verbs go with every request next to browser.action, which describes the
// fields that they share: here a field says only what its name does not.
func actionVerbDescription(name string) string {
	switch name {
	case ActionVerbOpen:
		return "Open a page in a real browser and return its text, a snapshot of what can be clicked, and events. With profile=session, cookies stay and tab_id keeps the last URL; there is no live tab."
	case ActionVerbSnapshot:
		return "Open a page or a saved tab_id and return refs/selectors of its visible interactive elements."
	case ActionVerbClick:
		return "Open a page or a saved tab_id, run `actions` first if given, click a selector or a snapshot ref, and return the page after it."
	case ActionVerbType:
		return "Open a page or a saved tab_id, run `actions` first if given, type into a selector or a snapshot ref, submit if asked, and return the page after it."
	case ActionVerbWait:
		return "Open a page or a saved tab_id, wait for a selector, a snapshot ref or a time, and return the page after it."
	case ActionVerbScreenshot:
		return "Open a page and save a screenshot of it as an artifact."
	case ActionVerbDownloads:
		return "Open a page, click or run `actions` that start downloads, and save the files as artifacts."
	case ActionVerbCookies:
		return "Open a page or a saved tab_id and return the browser's cookies. Their values are secret."
	case ActionVerbTabs:
		return "List the tabs saved under a browser session: a tab_id and its URL each, not live tabs."
	case ActionVerbClose:
		return "Delete a browser session with its cookies, or only one saved tab when tab_id is given."
	case ActionVerbSignIn:
		return "Let the person sign in to a site themselves, in a browser window on the computer on which AGEZT runs. They are asked first, and this returns when they have closed the window (up to 15 minutes). Never ask for a password or a code; use this."
	default:
		return "Browser verb backed by browser.action."
	}
}

func actionVerbEffect(name string) toolapi.ToolEffect {
	if name == ActionVerbSignIn {
		return signInEffect()
	}
	if name == ActionVerbClose {
		return toolapi.ToolEffect{
			Class: toolapi.EffectIrreversible,
			PredictedEffects: []string{
				"delete the local AGEZT-managed browser session directory for the requested session_id",
			},
			AffectedResources: []string{"AGEZT-managed browser action session store"},
			RollbackNotes:     "Deleted browser session cookies/storage cannot be generically restored.",
			Confidence:        0.8,
		}
	}
	return toolapi.ToolEffect{
		Class: toolapi.EffectIrreversible,
		PredictedEffects: []string{
			"launch a headless browser process and navigate to an allowed HTTP(S) page",
			"perform the named browser verb over a Playwright page",
			"optionally return cookies or write screenshot/download artifacts to the local artifact store",
		},
		AffectedResources: []string{"allowed browser.action hosts", "local artifact store when available"},
		RollbackNotes:     "Local screenshot/download/session artifacts can be deleted. Remote page actions cannot be generically rolled back.",
		Confidence:        0.55,
	}
}

func actionVerbSchema(name string) json.RawMessage {
	switch name {
	case ActionVerbClose:
		return json.RawMessage(`{"type":"object","required":["session_id"],"properties":{"session_id":{"type":"string"},"tab_id":{"type":"string","description":"Close only this tab. Default: the whole session."}}}`)
	case ActionVerbSignIn:
		return json.RawMessage(signInSchema)
	case ActionVerbTabs:
		return json.RawMessage(`{"type":"object","required":["session_id"],"properties":{"session_id":{"type":"string"}}}`)
	}
	// browser.open is in front of the model always, the others only when it asks for them.
	steps := `, as in browser.open.","items":{"type":"object"}`
	if name == ActionVerbOpen {
		steps = `.","items":{"type":"object","required":["type"],"properties":{
      "type":{"type":"string","enum":["goto","click","fill","type","press","select","check","uncheck","hover","scroll","wait","dialog"]},
      "selector":{"type":"string","description":"CSS or text=..."},
      "value":{"type":"string"},
      "key":{"type":"string"},
      "url":{"type":"string"},
      "ms":{"type":"integer"}}}`
	}
	common := `"url":{"type":"string","description":"http/https URL; needed unless tab_id has one saved."},
    "actions":{"type":"array","description":"Steps to run first` + steps + `},
    "wait_selector":{"type":"string","description":"Wait for it at the end."},
    "wait_ms":{"type":"integer"},
    "screenshot":{"type":"boolean"},
    "full_page":{"type":"boolean"},
    "snapshot":{"type":"boolean"},
    "snapshot_limit":{"type":"integer"},
    "events":{"type":"boolean"},
    "event_limit":{"type":"integer"},
    "downloads":{"type":"boolean"},
    "cookies":{"type":"boolean"},
    "profile":{"type":"string","enum":["isolated","session","user-attached","remote-cdp"],"description":"Default isolated; session keeps cookies under session_id."},
    "session_id":{"type":"string"},
    "tab_id":{"type":"string","description":"profile=session: a name for the page; later calls may leave out url."},
    "extract":{"type":"string","description":"text, html, or a selector."},
    "timeout_ms":{"type":"integer"},
    "max_chars":{"type":"integer"},
    "viewport":{"type":"object","properties":{"width":{"type":"integer"},"height":{"type":"integer"}}}`
	// Only these four resolve a ref; the others refuse it.
	const ref = `,"ref":{"type":"string","description":"In place of the selector: a ref such as e1 from the last snapshot of tab_id."}`
	extra, required := "", ""
	switch name {
	case ActionVerbClick:
		extra = `,"selector":{"type":"string","description":"CSS or Playwright text selector."}` + ref
	case ActionVerbType:
		extra = `,"selector":{"type":"string","description":"CSS or Playwright text selector."},
    "value":{"type":"string","description":"The text."},
    "submit":{"type":"boolean","description":"Press key afterwards."},
    "key":{"type":"string","description":"Default Enter."},
    "delay_ms":{"type":"integer","description":"Pause between characters."}` + ref
		required = `"value"`
	case ActionVerbDownloads:
		extra = `,"selector":{"type":"string","description":"What to click to start the download."}` + ref
	case ActionVerbWait:
		// wait_selector or wait_ms is validated by browser.action.
		extra = ref
	}
	return json.RawMessage(`{"type":"object","anyOf":[{"required":["url"]},{"required":["tab_id"]}],"required":[` + required + `],"properties":{` + common + extra + `}}`)
}
