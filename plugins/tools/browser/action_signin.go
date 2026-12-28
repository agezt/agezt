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
	"github.com/agezt/agezt/kernel/tenantctx"
	"github.com/agezt/agezt/plugins/tools/browser/chrome"
)

// signInTime is how long the window of a sign-in waits for the person.
const signInTime = 15 * time.Minute

// canSignIn reports whether a person can sign in here: in a browser of this computer, in a
// window that somebody can see. On a Mac a browser goes on when its last window is closed,
// and nothing would say that the person is done.
func (t *ActionTool) canSignIn() bool {
	return t.DriverPath == "" && t.Program != "" && t.screen()
}

func (t *ActionTool) screen() bool {
	if t.canSee != nil {
		return t.canSee()
	}
	return runtime.GOOS != "darwin" && chrome.HasScreen()
}

func computerName() string {
	name, err := os.Hostname()
	if err != nil || name == "" {
		return "the computer on which AGEZT runs"
	}
	return name
}

// signInQuestion is what the person is asked before the window opens. It is asked always:
// without someone in front of that screen the window is of no use.
func signInQuestion() string {
	return "A browser window will open on " + computerName() + ". Sign in there yourself and close the browser; the agent then goes on " +
		"signed in and does not see your password. Approve this when you are at that computer, and look at the address before you type."
}

// signInAt checks a sign-in and returns the folder of the session and the site. The rest of
// an address can hold a secret.
func (t *ActionTool) signInAt(ctx context.Context, address, session string) (dir, site string, err error) {
	if dir, err = t.sessionDir(session); err != nil {
		return "", "", err
	}
	u, err := url.Parse(strings.TrimSpace(address))
	if err != nil { // which repeats the address
		return "", "", errors.New("this is no address of a page")
	}
	if err = t.validateURL(ctx, address); err != nil {
		return "", "", err
	}
	return dir, strings.ToLower(u.Host), nil
}

// waitForSignIn opens the window and returns when the person has closed it. The error is for
// the person or the agent, and names the site only.
func (t *ActionTool) waitForSignIn(ctx context.Context, address, dir, site string) error {
	open := t.openSignIn
	if open == nil {
		open = func(ctx context.Context, url, dir string) error {
			return chrome.SignIn(ctx, url, dir, chrome.Options{Program: t.Program, Guard: t.guard()})
		}
	}
	wait, cancel := context.WithTimeout(ctx, cmp.Or(t.signInWait, signInTime))
	defer cancel()
	err := open(wait, strings.TrimSpace(address), dir)
	// For the list that the owner sees, however it ended: who was signed in when the time ran
	// out is signed in.
	if nerr := noteSignIn(dir, site, time.Now()); nerr != nil && err == nil {
		return fmt.Errorf("the window for %s was closed, but the owner's list of sign-ins could not be written: %w", site, nerr)
	}
	switch {
	case err == nil:
		return nil
	case ctx.Err() == nil && errors.Is(err, context.DeadlineExceeded):
		return fmt.Errorf("%w at %s in time, and the window was closed", errNotFinished, site)
	default:
		return errors.New("sign-in at " + site + ": " + truncateActionOutput(err.Error()))
	}
}

var errNotFinished = errors.New("the person did not finish the sign-in")

func (t *ActionTool) signIn(ctx context.Context, in actionVerbInput) toolapi.Result {
	if tenantctx.Tenant(ctx) != "" {
		return errResult("a tenant's agent cannot open a window here: it would open on the owner's screen")
	}
	dir, site, err := t.signInAt(ctx, in.URL, in.SessionID)
	if err != nil {
		return errResult(err.Error())
	}
	if err := t.waitForSignIn(ctx, in.URL, dir, site); errors.Is(err, errNotFinished) {
		return errResult(err.Error() + ". Ask them when it suits them.")
	} else if err != nil {
		return errResult(err.Error())
	}
	return toolapi.Result{Output: fmt.Sprintf("The person closed the window for %s. Whether they signed in shows on a page that needs it: "+
		"open one with profile=session and session_id=%s.", site, strings.TrimSpace(in.SessionID))}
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
