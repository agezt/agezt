// SPDX-License-Identifier: MIT

package browser

import (
	"context"
	"encoding/json"
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/tenantctx"
)

// An agent of a tenant neither learns of the owner's sessions, nor opens or ends one.
func TestATenantHasItsOwnSessions(t *testing.T) {
	base := t.TempDir()
	tool := NewChromeAction("chrome")
	tool.SessionRoot, tool.TenantsDir, tool.AllowAll = filepath.Join(base, "browser-sessions"), filepath.Join(base, "tenants"), true
	tool.lookupIP = func(context.Context, string, string) ([]net.IP, error) {
		return []net.IP{net.ParseIP("93.184.216.34")}, nil
	}
	tool.openSignIn = func(context.Context, string, string) error { t.Error("a window was opened"); return nil }
	var used actionInput
	tool.run = func(_ context.Context, run actionRunSpec) (actionRunOutput, error) {
		used = actionInput{}
		return actionRunOutput{Stdout: `{"ok":true,"url":"https://shop.example/","text":"x"}`}, json.Unmarshal(run.Spec, &used)
	}
	owners := filepath.Join(tool.SessionRoot, "shop")
	makeFile(t, filepath.Join(owners, "Local State"))
	if err := noteSignIn(owners, "shop.example", time.Now()); err != nil {
		t.Fatal(err)
	}
	if err := tool.saveTabState("shop", "main", "https://shop.example/secret", nil); err != nil {
		t.Fatal(err)
	}
	owner, tenant := context.Background(), tenantctx.WithTenant(context.Background(), "acme")
	call := func(ctx context.Context, verb, input string) (string, bool) {
		t.Helper()
		res, err := (&ActionVerbTool{Name: verb, Base: tool}).Invoke(ctx, json.RawMessage(input))
		if err != nil {
			t.Fatal(err)
		}
		return res.Output, !res.IsError
	}

	const page, session = `{"url":"https://shop.example/"}`, `{"url":"https://shop.example/","profile":"session","session_id":"shop"}`
	if out, ok := call(owner, ActionVerbOpen, page); !ok || !strings.Contains(out, "session_id=shop") {
		t.Errorf("the owner's agent is not told: %s", out)
	}
	if out, ok := call(tenant, ActionVerbOpen, page); !ok || strings.Contains(out, "session_id") {
		t.Errorf("a tenant is told: %s", out)
	}
	if _, ok := call(owner, ActionVerbOpen, session); !ok || used.UserDataDir != owners {
		t.Errorf("the owner's agent used %q", used.UserDataDir)
	}
	if _, ok := call(tenant, ActionVerbOpen, session); !ok || used.UserDataDir != filepath.Join(base, "tenants", "acme", "browser-sessions", "shop") {
		t.Errorf("the tenant used %q", used.UserDataDir)
	}
	if out, _ := call(tenant, ActionVerbTabs, `{"session_id":"shop"}`); strings.Contains(out, "secret") {
		t.Errorf("a tenant sees tabs: %s", out)
	}
	call(tenant, ActionVerbClose, `{"session_id":"shop"}`)
	if _, err := os.Stat(filepath.Join(owners, "Local State")); err != nil {
		t.Errorf("a tenant ended the owner's session: %v", err)
	}
	if out, ok := call(tenant, ActionVerbSignIn, session); ok {
		t.Errorf("a tenant opened a window: %s", out)
	}
	tool.TenantsDir = ""
	if out, ok := call(tenant, ActionVerbOpen, session); ok {
		t.Errorf("without a folder of its own a tenant opened %s", out)
	}
}

// The operator can lend agents a browser in which the owner is signed in. It is lent to the
// owner's agents only, whatever is switched on.
func TestATenantDoesNotUseTheOwnersBrowser(t *testing.T) {
	tool := NewChromeAction("chrome")
	tool.AllowAll, tool.AllowUserProfile, tool.UserDataDir = true, true, t.TempDir()
	tool.AllowRemoteCDP, tool.RemoteCDPURL = true, "http://93.184.216.34:9222"
	tool.lookupIP = func(context.Context, string, string) ([]net.IP, error) {
		return []net.IP{net.ParseIP("93.184.216.34")}, nil
	}
	runs := 0
	tool.run = func(context.Context, actionRunSpec) (actionRunOutput, error) {
		runs++
		return actionRunOutput{Stdout: `{"ok":true,"url":"https://shop.example/","text":"x"}`}, nil
	}
	for _, profile := range []string{"user-attached", " Remote-CDP "} {
		input, _ := json.Marshal(map[string]string{"url": "https://shop.example/", "profile": profile})
		for _, tl := range []toolapi.Tool{tool, &ActionVerbTool{Name: ActionVerbOpen, Base: tool}} {
			runs = 0
			res, err := tl.Invoke(tenantctx.WithTenant(context.Background(), "acme"), input)
			if err != nil || !res.IsError || runs != 0 || !strings.Contains(res.Output, "owner's own browser") {
				t.Errorf("a tenant with %q: %d runs, %+v %v", profile, runs, res, err)
			}
			if res, err := tl.Invoke(context.Background(), input); err != nil || res.IsError || runs != 1 {
				t.Errorf("the owner with %q: %d runs, %+v %v", profile, runs, res, err)
			}
		}
	}
}
