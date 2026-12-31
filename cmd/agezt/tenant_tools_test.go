// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/cadence"
	"github.com/agezt/agezt/kernel/contract/remoteapi"
	"github.com/agezt/agezt/kernel/contract/toolforgeapi"
	"github.com/agezt/agezt/kernel/contract/toolregapi"
	"github.com/agezt/agezt/kernel/runtime"
	"github.com/agezt/agezt/kernel/standing"
	"github.com/agezt/agezt/kernel/warden"
	"github.com/agezt/agezt/plugins/providers/mock"
	"github.com/agezt/agezt/plugins/tools/browser"
)

// openOwnerAndTenant opens the owner's kernel the way the daemon does, and a tenant's
// from the same configuration.
func openOwnerAndTenant(t *testing.T, programs bool) (owner, tenant *runtime.Kernel, dir string) {
	t.Helper()
	dir = t.TempDir()
	t.Setenv("AGEZT_WORKSPACE", filepath.Join(dir, "projects")) // the owner's own choice
	// The browser tool is built when there is a program for it; it is not started here.
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("AGEZT_BROWSER_ACTIONS", "on")
	t.Setenv("AGEZT_BROWSER_PATH", self)
	ward := warden.New(nil)
	tools, set, _, _, _, err := buildTools(dir, io.Discard, ward, map[string][]string{"telegram": {"1"}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = set.Close() })
	cfg := runtime.Config{BaseDir: dir, Provider: mock.New(mock.FinalText("done")), Model: "m", Tools: tools, Warden: ward, WorkspaceRoot: workspaceRoot(dir), ResumeEnabled: true}
	if cfg.Schedules, err = cadence.OpenStore(filepath.Join(dir, "cadence")); err != nil {
		t.Fatal(err)
	}
	if cfg.Standing, err = standing.Open(filepath.Join(dir, "standing")); err != nil {
		t.Fatal(err)
	}
	applyPreOpen(set, &cfg)
	if owner, err = openAppKernel(cfg); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { owner.Close() })
	if err := set.Configure(toolKernelDeps(owner, dir, io.Discard)); err != nil {
		t.Fatal(err)
	}
	tdir := filepath.Join(dir, "tenants", "acme")
	if err := os.MkdirAll(tdir, 0o755); err != nil {
		t.Fatal(err)
	}
	if tenant, err = openTenantKernel(cfg, "acme", tdir, programs, warden.Options{}, io.Discard); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { tenant.Close() })
	return owner, tenant, dir
}

// A tool is a door to what it was built over. A tenant that gets one of the owner's
// reads the owner's files, whatever else keeps the two apart.
func TestATenantSharesNoToolWithTheOwner(t *testing.T) {
	owner, tenant, dir := openOwnerAndTenant(t, true)
	theirs, ours := tenant.Tools(), owner.Tools()
	for name, tool := range theirs {
		if mine, ok := ours[name]; ok && mine == tool {
			t.Errorf("%s is the owner's own", name)
		}
		if why, no := ownerTools[name]; no {
			t.Errorf("a tenant got %s, though %s", name, why)
		}
	}
	for name := range ours {
		if _, ok := theirs[name]; !ok && ownerTools[name] == "" {
			t.Errorf("the tenant lacks %s, and ownerTools does not say why", name)
		}
	}
	for name := range ownerTools {
		if _, ok := ours[name]; !ok {
			t.Errorf("ownerTools names %s, which the owner does not have", name)
		}
	}
	// The sessions stay where tenants have had them.
	if ba, ok := theirs["browser.action"].(*browser.ActionTool); !ok || ba.TenantsDir != filepath.Join(dir, "tenants") {
		t.Errorf("the tenant's browser sessions moved: %+v", theirs["browser.action"])
	}
	if owner.Schedules() == tenant.Schedules() || owner.Standing() == tenant.Standing() {
		t.Error("the tenant shares the owner's schedules or standing orders")
	}
}

// Programs run as the daemon's user, so a tenant that may start one of its choice has
// the owner's home after all.
func TestATenantStartsProgramsOnlyWhenAllowed(t *testing.T) {
	_, tenant, _ := openOwnerAndTenant(t, false)
	for name, why := range programTools {
		if !slices.Contains(toolregapi.Names(), name) {
			t.Errorf("programTools names %s, which no tool is called", name)
		}
		if _, ok := tenant.Tools()[name]; ok {
			t.Errorf("a tenant got %s, though %s", name, why)
		}
	}
	if _, ok := tenant.Tools()["file"]; !ok {
		t.Error("the tenant lost more than the programs")
	}
	// The same programs behind other doors: a script tool kept from before, and what
	// workflows and the conductor call by name.
	st, err := tenant.ForgeRunner().DraftScriptTool("c", toolforgeapi.ScriptTool{Name: "old", Description: "x", Language: "python", Code: "print(1)"})
	if err != nil {
		t.Fatal(err)
	}
	if _, out, err := tenant.ForgeRunner().TestScriptTool(context.Background(), "c", st.ID, "{}"); err == nil {
		t.Errorf("a script ran without the sandbox tool: %s", out)
	}
	if res, err := tenant.RunTool(context.Background(), "c", "call", "code_exec", json.RawMessage(`{"language":"python","code":"print(1)"}`)); err == nil && !res.IsError {
		t.Errorf("code ran by name: %s", res.Output)
	}
}

func TestATenantsToolsWorkOnItsOwnHome(t *testing.T) {
	owner, tenant, dir := openOwnerAndTenant(t, true)
	call := func(k *runtime.Kernel, tool string, in map[string]any) string {
		t.Helper()
		raw, _ := json.Marshal(in)
		res, err := k.RunTool(context.Background(), k.NewCorrelation(), "call", tool, raw)
		if err != nil {
			return "error: " + err.Error()
		}
		return res.Output
	}
	// The owner leaves a file, an artifact, a run and a schedule.
	call(owner, "file", map[string]any{"op": "write", "path": "owner.txt", "content": "owner-secret"})
	if _, err := owner.ArtifactIndex().PutEntry(remoteapi.Artifact{Kind: "text", Name: "owner-artifact.txt"}, []byte("owner-secret"), 1); err != nil {
		t.Fatal(err)
	}
	if _, err := owner.Schedules().Add("owner-schedule", time.Hour, "", "operator", time.Now()); err != nil {
		t.Fatal(err)
	}
	if got := call(owner, "file", map[string]any{"op": "read", "path": "owner.txt"}); !strings.Contains(got, "owner-secret") {
		t.Fatalf("the owner's own file: %s", got)
	}
	if got := call(owner, "artifacts", map[string]any{"op": "list"}); !strings.Contains(got, "owner-artifact") {
		t.Fatalf("the owner's own artifact: %s", got)
	}

	for tool, in := range map[string]map[string]any{
		"file":       {"op": "read", "path": "owner.txt"},
		"artifacts":  {"op": "list"},
		"introspect": {"op": "schedules"},
		"overseer":   {"op": "agents"},
		"runs":       {"op": "recent"},
	} {
		if got := call(tenant, tool, in); strings.Contains(got, "owner-") {
			t.Errorf("%s shows the tenant what is the owner's: %s", tool, got)
		}
	}
	call(tenant, "file", map[string]any{"op": "write", "path": "theirs.txt", "content": "x"})
	if _, err := os.Stat(filepath.Join(dir, "tenants", "acme", "workspace", "theirs.txt")); err != nil {
		t.Errorf("the tenant's file is not in its own workspace: %v", err)
	}
	if _, err := os.Stat(filepath.Join(workspaceRoot(dir), "theirs.txt")); err == nil {
		t.Error("the tenant wrote into the owner's workspace")
	}
	// What the tenant's shell does is in the tenant's journal.
	head, _ := owner.Journal().Head()
	call(tenant, "shell", map[string]any{"command": "echo hi"})
	if now, _ := owner.Journal().Head(); now != head {
		t.Error("a command of the tenant is in the owner's journal")
	}
}

// What was built for a tenant alone, such as the processes of its plugins, ends with it.
func TestClosingAKernelReleasesWhatWasBuiltForIt(t *testing.T) {
	closed := 0
	k, err := openAppKernel(runtime.Config{BaseDir: t.TempDir(), Provider: mock.New(), Model: "m", OnClose: func() error { closed++; return nil }})
	if err != nil {
		t.Fatal(err)
	}
	if err := k.Close(); err != nil || closed != 1 {
		t.Errorf("closed %d times: %v", closed, err)
	}
}
