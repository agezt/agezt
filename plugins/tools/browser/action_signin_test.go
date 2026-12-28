// SPDX-License-Identifier: MIT

package browser

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/plugins/tools/browser/chrome"
)

func TestSignIn(t *testing.T) {
	const input = `{"url":"https://shop.example/login?ticket=s3cret","session_id":"shop"}`
	stopped, stop := context.WithCancel(context.Background())
	stop()
	for name, tc := range map[string]struct {
		ctx     context.Context
		input   string
		open    func(ctx context.Context, url, dir string) error
		failed  bool
		answers []string
	}{
		"done": {input: input, answers: []string{"closed the window for shop.example", "session_id=shop"}, open: func(_ context.Context, url, dir string) error {
			if url != "https://shop.example/login?ticket=s3cret" || filepath.Base(dir) != "shop" {
				t.Errorf("opened %s in %s", url, dir)
			}
			return nil
		}},
		"nobody comes": {input: input, failed: true, answers: []string{"did not finish the sign-in at shop.example in time"}, open: func(ctx context.Context, _, _ string) error {
			<-ctx.Done()
			return ctx.Err()
		}},
		"the run is stopped": {ctx: stopped, input: input, failed: true, answers: []string{"canceled"}, open: func(ctx context.Context, _, _ string) error { return ctx.Err() }},
		"no browser":         {input: input, failed: true, answers: []string{"does not start"}, open: func(context.Context, string, string) error { return errors.New("it does not start") }},
		"a site not allowed": {input: `{"url":"https://other.example/","session_id":"shop"}`, failed: true, answers: []string{"other.example"}},
		"no session":         {input: `{"url":"https://shop.example/"}`, failed: true, answers: []string{"session_id"}},
	} {
		t.Run(name, func(t *testing.T) {
			root := t.TempDir()
			makeFile(t, filepath.Join(root, "shop", "Local State"))
			base := NewChromeAction("chrome")
			base.SessionRoot, base.AllowedHosts, base.signInWait = root, []string{"shop.example"}, 30*time.Millisecond
			base.lookupIP = func(context.Context, string, string) ([]net.IP, error) {
				return []net.IP{net.ParseIP("93.184.216.34")}, nil
			}
			base.openSignIn = tc.open
			if tc.open == nil {
				base.openSignIn = func(context.Context, string, string) error { t.Error("a window was opened"); return nil }
			}
			ctx := tc.ctx
			if ctx == nil {
				ctx = context.Background()
			}
			res, err := (&ActionVerbTool{Name: ActionVerbSignIn, Base: base}).Invoke(ctx, json.RawMessage(tc.input))
			opened := false
			for _, in := range readSignIns(filepath.Join(root, "shop")) {
				opened = opened || in.Site == "shop.example"
			}
			if want := tc.open != nil; opened != want { // also when nobody finished
				t.Errorf("in the owner's list: %v", opened)
			}
			if err != nil || res.IsError != tc.failed || strings.Contains(res.Output, "s3cret") {
				t.Errorf("%+v %v", res, err)
			}
			for _, want := range tc.answers {
				if !strings.Contains(res.Output, want) {
					t.Errorf("no %q in %q", want, res.Output)
				}
			}
		})
	}
}

// Only with a browser of this computer and a screen can a person sign in. They are asked
// each time, and no other verb needs a person.
func TestSignInIsOfferedWhereAPersonCan(t *testing.T) {
	offered := func(base *ActionTool) (found bool) {
		for _, tool := range NewActionVerbTools(base) {
			def := tool.Definition()
			if is := def.Name == ActionVerbSignIn; is != (def.AsksPerson != "") {
				t.Errorf("%s asks a person: %q", def.Name, def.AsksPerson)
			} else if is {
				found = true
			}
		}
		return found
	}
	if got := offered(NewChromeAction("chrome")); got != (chrome.HasScreen() && runtime.GOOS != "darwin") {
		t.Errorf("offered %v, a screen %v", got, chrome.HasScreen())
	}
	if offered(NewAction("node", "browse.mjs")) {
		t.Error("a driver has no window")
	}
}
