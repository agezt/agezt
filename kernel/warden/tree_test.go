// SPDX-License-Identifier: MIT

package warden

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func shellSpec(windows, unix string) Spec {
	if runtime.GOOS == "windows" {
		return Spec{Argv: []string{"cmd", "/C", windows}, Env: os.Environ()}
	}
	return Spec{Argv: []string{"sh", "-c", unix}, Env: os.Environ()}
}

// A command that is out of time takes the programs it started with it.
func TestATimeoutEndsTheProgramsOfTheCommand(t *testing.T) {
	log := filepath.Join(t.TempDir(), "beat")
	spec := shellSpec(
		`cmd /C "for /L %i in (1,0,2) do @(echo x>>"`+log+`" & ping -n 1 127.0.0.1 >nul)"`,
		`(while :; do echo x >> '`+log+`'; sleep 0.05; done) & wait`)
	spec.Limits.Timeout = 1500 * time.Millisecond
	res, err := New(nil).Run(context.Background(), spec)
	if err != nil || !res.TimedOut {
		t.Fatalf("%+v %v", res, err)
	}
	size := func() int64 {
		info, err := os.Stat(log)
		if err != nil {
			t.Fatalf("the inner program did not start: %v", err)
		}
		return info.Size()
	}
	time.Sleep(200 * time.Millisecond)
	before := size()
	time.Sleep(700 * time.Millisecond)
	if after := size(); after != before {
		t.Errorf("the inner program goes on: %d bytes, then %d", before, after)
	}
}

// A command may leave a program in the background. That is no failure.
func TestABackgroundProgramIsNoFailure(t *testing.T) {
	spec := shellSpec(`start /b ping -n 4 127.0.0.1 & echo started`, `sleep 3 & echo started`)
	spec.Limits.Timeout = 20 * time.Second
	spec.Limits.WaitDelay = 300 * time.Millisecond
	res, err := New(nil).Run(context.Background(), spec)
	if err != nil {
		t.Fatal(err)
	}
	if !res.LeftRunning || res.TimedOut || res.ExitCode != 0 || !strings.Contains(string(res.Stdout), "started") {
		t.Errorf("%+v %s", res, res.Stdout)
	}
}
