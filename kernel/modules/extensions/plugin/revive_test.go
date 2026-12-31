// SPDX-License-Identifier: MIT

package plugin

import (
	"context"
	"encoding/json"
	"errors"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

// One crash must not take a plugin's tools away until the daemon restarts, and a plugin
// that always crashes must not be started in a loop.
func TestAPluginThatEndedStartsAgain(t *testing.T) {
	bin := filepath.Join(t.TempDir(), "echo.exe")
	build := exec.Command("go", "build", "-o", bin, ".")
	build.Dir = "testdata/echoplugin"
	if out, err := build.CombinedOutput(); err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
	p, err := Spawn(context.Background(), Config{Path: bin})
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	tool := p.Tools("")["echo"]
	crash := func() {
		t.Helper()
		if err := p.cmd.Process.Kill(); err != nil {
			t.Fatal(err)
		}
		for end := time.Now().Add(20 * time.Second); p.IsAlive(); time.Sleep(10 * time.Millisecond) {
			if time.Now().After(end) {
				t.Fatal("it does not see the end of the process")
			}
		}
	}
	call := func() error {
		res, err := tool.Invoke(context.Background(), json.RawMessage(`{"text":"hi"}`))
		if res.IsError {
			return errors.New(res.Output)
		}
		return err
	}
	crash()
	if err := call(); err != nil {
		t.Fatalf("after a crash: %v", err)
	}
	crash()
	if err := call(); err == nil {
		t.Fatal("it was started again at once after a second crash")
	}
	p.revived = time.Now().Add(-time.Minute)
	if err := call(); err != nil {
		t.Fatalf("later: %v", err)
	}
	if err := p.Close(); err != nil {
		t.Fatal(err)
	}
	p.revived = time.Time{}
	if err := call(); err == nil {
		t.Fatal("a closed plugin was started again")
	}
}
