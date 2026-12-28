// SPDX-License-Identifier: MIT

package chrome

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/platform/sandbox"
)

// nowhere is a proxy that does not answer: a browser with it reaches no site.
const nowhere = "127.0.0.1:9"

// SignIn opens a window in which the person signs in to a site, and returns once they have
// closed it. The sign-in is then in the browser folder dir, where later runs find it.
//
// Nothing is connected to the window: what the person types there is between them and the
// site. That takes two more starts of the browser, without a window and without a way to
// any site. One prepares the folder, the other keeps the cookies that end with a browser.
func SignIn(ctx context.Context, url, dir string, opts Options) (err error) {
	program := opts.Program
	if program == "" {
		if program = Find(); program == "" {
			return errors.New("no Chrome, Edge or Chromium was found on this computer")
		}
	}
	unlock, err := lockFolder(ctx, dir)
	if err != nil {
		return err
	}
	defer unlock()
	px, err := startProxy(opts.Guard)
	if err != nil {
		return err
	}
	defer px.close()

	if err := inFolder(ctx, program, dir, prepare); err != nil {
		return fmt.Errorf("the browser could not be prepared (is the window of an earlier sign-in still open?): %w", err)
	}
	forgetTabs(dir)
	defer func() {
		// Also when the caller waits no longer: the folder must not stay prepared.
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
		defer cancel()
		forgetTabs(dir)
		if ferr := inFolder(ctx, program, dir, func(ctx context.Context, c *conn) error { return settleIn(ctx, c, program, dir) }); ferr != nil && err == nil {
			err = fmt.Errorf("the sign-in could not be kept: %w", ferr)
		}
	}()
	window, err := startWindow(program, dir, px.addr, url, opts.window)
	if err != nil {
		return err
	}
	select {
	case <-window.done:
		if window.cmd.ProcessState.ExitCode() != 0 {
			return fmt.Errorf("the browser %s ended with an error: %s", program, window.said)
		}
		if !px.asked.Load() {
			// It handed the page to a browser that has this folder open already.
			return errors.New("the window opened no page. Close all browser windows that AGEZT opened before, and try again")
		}
		return nil
	case <-ctx.Done():
		window.kill()
		return ctx.Err()
	}
}

func startWindow(program, dir, proxyAddr, url string, more []string) (*process, error) {
	args := append(sharedArgs(dir, proxyAddr), "--new-window",
		// Edge signs in by itself with the account of the computer's user. An agent must
		// not get that one.
		"--allow-browser-signin=false")
	p := &process{done: make(chan struct{}), said: &tail{}}
	p.cmd = sandbox.Command(program)
	p.cmd.Env = sandbox.IsolatedEnv("DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR")
	p.cmd.Args = append(append(append(p.cmd.Args, args...), more...), url)
	p.cmd.Stderr = p.said
	if err := p.cmd.Start(); err != nil {
		return nil, fmt.Errorf("the browser %s does not start: %w", program, err)
	}
	go func() { _ = p.cmd.Wait(); close(p.done) }()
	return p, nil
}

// inFolder starts the browser without a window and without a way to any site, does do and
// ends it.
func inFolder(ctx context.Context, program, dir string, do func(context.Context, *conn) error) error {
	p, err := launch(ctx, program, dir, nowhere, 1280, 720)
	if err != nil {
		return err
	}
	c := newConn(p.line, func(string, string, json.RawMessage) {})
	defer p.stop(c)
	if err := p.ready(ctx, c); err != nil {
		return err
	}
	return do(ctx, c)
}

// How a browser begins. Only one that goes on where it left off keeps the cookies that end
// with it.
const (
	beginNew  = 5
	beginLast = 1
)

func prepare(ctx context.Context, c *conn) error {
	return setPrefs(ctx, c, beginLast)
}

func settleIn(ctx context.Context, c *conn, program, dir string) error {
	if account, err := ownAccount(program, dir); err != nil || account {
		_ = c.call(ctx, "", "Storage.clearCookies", nil, nil)
		_ = setPrefs(ctx, c, beginNew)
		if err != nil {
			return err
		}
		return errors.New("the browser signed in by itself with the account of this computer, so all sign-ins of this session were removed")
	}
	(&page{c: c}).keepSignIns()
	return setPrefs(ctx, c, beginNew)
}

// setPrefs changes the settings on the settings page of the browser. In its files they are
// protected against a change from outside.
func setPrefs(ctx context.Context, c *conn, begin int) error {
	var made struct{ TargetID string }
	if err := c.call(ctx, "", "Target.createTarget", map[string]any{"url": "chrome://settings/"}, &made); err != nil {
		return err
	}
	var at struct{ SessionID string }
	if err := c.call(ctx, "", "Target.attachToTarget", map[string]any{"targetId": made.TargetID, "flatten": true}, &at); err != nil {
		return err
	}
	// It must not save a password: an agent could have it filled in later.
	expression := fmt.Sprintf(`(async () => {
		if (document.readyState !== "complete" || !globalThis.chrome?.settingsPrivate) return "wait";
		const get = async (k) => { try { return (await chrome.settingsPrivate.getPref(k)).value } catch { return null } };
		const set = async (k, v) => { try { await chrome.settingsPrivate.setPref(k, v) } catch {} };
		await set("signin.allowed_on_next_startup", false);
		await set("credentials_enable_service", false);
		await set("session.restore_on_startup", %d);
		return (await get("session.restore_on_startup")) === %d && (await get("credentials_enable_service")) === false ? "done" : "refused";
	})()`, begin, begin)
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	for {
		var res struct{ Result struct{ Value string } }
		err := c.call(ctx, at.SessionID, "Runtime.evaluate", map[string]any{"expression": expression, "awaitPromise": true, "returnByValue": true}, &res)
		switch {
		case ctx.Err() != nil || errors.Is(err, errGone):
			return errors.New("the settings of the browser do not open")
		case err == nil && res.Result.Value == "done":
			return c.call(ctx, "", "Target.closeTarget", map[string]any{"targetId": made.TargetID}, nil)
		case err == nil && res.Result.Value == "refused":
			return errors.New("the browser does not take the settings that a sign-in needs")
		}
		select {
		case <-ctx.Done():
		case <-time.After(100 * time.Millisecond):
		}
	}
}

// ownAccount reports whether the browser itself, not a site in it, is signed in. Only Edge
// does that without being asked.
func ownAccount(program, dir string) (bool, error) {
	if !strings.Contains(strings.ToLower(filepath.Base(program)), "edge") {
		return false, nil
	}
	b, err := os.ReadFile(filepath.Join(dir, "Default", "Preferences"))
	if err != nil {
		return false, err
	}
	var prefs struct {
		Accounts []json.RawMessage `json:"account_info"`
	}
	if err := json.Unmarshal(b, &prefs); err != nil {
		return false, err
	}
	return len(prefs.Accounts) > 0, nil
}

// forgetTabs removes what the browser would open again.
func forgetTabs(dir string) { removeDir(filepath.Join(dir, "Default", "Sessions")) }
