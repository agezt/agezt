// SPDX-License-Identifier: MIT

package browser

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"net/url"
	"os"
	"runtime"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/plugins/tools/browser/chrome"
)

// signInTime is how long the window of a sign-in waits for the person.
const signInTime = 15 * time.Minute

// canSignIn reports whether a person can sign in here: in a browser of this computer, in a
// window that somebody can see. On a Mac a browser goes on when its last window is closed,
// and nothing would say that the person is done.
func (t *ActionTool) canSignIn() bool {
	return runtime.GOOS != "darwin" && t.DriverPath == "" && t.Program != "" && chrome.HasScreen()
}

// signInQuestion is what the person is asked before the window opens. It is asked always:
// without someone in front of that screen the window is of no use.
func signInQuestion() string {
	name, err := os.Hostname()
	if err != nil || name == "" {
		name = "the computer on which AGEZT runs"
	}
	return "A browser window will open on " + name + ". Sign in there yourself and close the browser; the agent then goes on " +
		"signed in and does not see your password. Approve this when you are at that computer, and look at the address before you type."
}

func (t *ActionTool) signIn(ctx context.Context, in actionVerbInput) toolapi.Result {
	dir, err := t.sessionDir(in.SessionID)
	if err != nil {
		return errResult(err.Error())
	}
	if err := t.validateURL(ctx, in.URL); err != nil {
		return errResult(err.Error())
	}
	open := t.openSignIn
	if open == nil {
		open = func(ctx context.Context, url, dir string) error {
			return chrome.SignIn(ctx, url, dir, chrome.Options{Program: t.Program, Guard: t.guard()})
		}
	}
	host := "the site"
	if u, err := url.Parse(in.URL); err == nil {
		host = u.Host // the rest of an address can hold a secret
	}
	wait, cancel := context.WithTimeout(ctx, cmp.Or(t.signInWait, signInTime))
	defer cancel()
	err = open(wait, in.URL, dir)
	// For the list that the owner sees, however it ended: who was signed in when the time ran
	// out is signed in.
	if nerr := noteSignIn(dir, host, time.Now()); nerr != nil && err == nil {
		return errResult("The person closed the window, but the owner's list of sign-ins could not be written: " + nerr.Error())
	}
	switch {
	case err == nil:
	case ctx.Err() == nil && errors.Is(err, context.DeadlineExceeded):
		return errResult("The person did not finish the sign-in at " + host + " in time, and the window was closed. Ask them when it suits them.")
	default:
		return errResult("sign-in at " + host + ": " + truncateActionOutput(err.Error()))
	}
	return toolapi.Result{Output: fmt.Sprintf("The person closed the window for %s. Whether they signed in shows on a page that needs it: "+
		"open one with profile=session and session_id=%s.", host, strings.TrimSpace(in.SessionID))}
}

const signInSchema = `{"type":"object","required":["url","session_id"],"properties":{
    "url":{"type":"string","description":"The page on which the person signs in."},
    "session_id":{"type":"string","description":"The browser session that is signed in afterwards; use it with profile=session."}}}`

func signInEffect() toolapi.ToolEffect {
	return toolapi.ToolEffect{
		Class: toolapi.EffectReversible,
		PredictedEffects: []string{
			"open a browser window on the computer on which AGEZT runs and wait until the person closes it",
			"keep the sign-in in the AGEZT browser session, where agents can use it",
		},
		AffectedResources: []string{"AGEZT-managed browser action session store"},
		RollbackNotes:     "Close the browser session (browser.close) to forget the sign-in, or sign out at the site.",
		Confidence:        0.8,
	}
}
