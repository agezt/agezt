// SPDX-License-Identifier: MIT

package sandbox

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

// The helper is a program that starts another one, which writes until it is ended.
func TestHelperTree(t *testing.T) {
	file := os.Getenv("TREE_FILE")
	switch os.Getenv("TREE_ROLE") {
	case "parent":
		child := Command(os.Args[0], "-test.run=TestHelperTree")
		child.Env = append(os.Environ(), "TREE_ROLE=child")
		if err := child.Start(); err != nil {
			t.Fatal(err)
		}
		_ = child.Wait()
	case "child":
		for range 1000 {
			f, err := os.OpenFile(file, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
			if err == nil {
				_, _ = f.WriteString("x")
				_ = f.Close()
			}
			time.Sleep(20 * time.Millisecond)
		}
	case "killed":
		cmd := Command(os.Args[0], "-test.run=TestHelperTree")
		cmd.Env = append(os.Environ(), "TREE_ROLE=child")
		if _, err := StartTied(cmd); err != nil {
			t.Fatal(err)
		}
		time.Sleep(20 * time.Second)
	default:
		t.Skip("only as a child process")
	}
}

// beats starts the helper in role with start, waits for its second program, ends it with
// stop, and reports whether the second program goes on.
func beats(t *testing.T, role string, start func(*exec.Cmd) error, stop func(*exec.Cmd)) bool {
	t.Helper()
	file := filepath.Join(t.TempDir(), "beat")
	size := func() int64 {
		info, err := os.Stat(file)
		if err != nil {
			return 0
		}
		return info.Size()
	}
	cmd := Command(os.Args[0], "-test.run=TestHelperTree")
	cmd.Env = append(os.Environ(), "TREE_ROLE="+role, "TREE_FILE="+file)
	if err := start(cmd); err != nil {
		t.Fatal(err)
	}
	for start := time.Now(); size() == 0; time.Sleep(20 * time.Millisecond) {
		if time.Since(start) > 20*time.Second {
			KillTree(cmd)
			t.Fatal("the second program did not start")
		}
	}
	stop(cmd)
	time.Sleep(100 * time.Millisecond)
	before := size()
	time.Sleep(300 * time.Millisecond)
	return size() != before
}

func TestKillTreeEndsWhatTheProgramStarted(t *testing.T) {
	start := func(cmd *exec.Cmd) error { OwnTree(cmd); return cmd.Start() }
	if beats(t, "parent", start, func(cmd *exec.Cmd) { KillTree(cmd); _ = cmd.Wait() }) {
		t.Error("the second program goes on")
	}
}

func TestATiedProgramLeavesNothingRunning(t *testing.T) {
	var end func()
	start := func(cmd *exec.Cmd) (err error) { end, err = StartTied(cmd); return err }
	// Only the program itself is killed, as when it crashes.
	if beats(t, "parent", start, func(cmd *exec.Cmd) { _ = cmd.Process.Kill(); _ = cmd.Wait(); end() }) {
		t.Error("the second program goes on")
	}
	if _, err := StartTied(Command("no-such-program-xyz")); err == nil {
		t.Error("a program that does not exist was started")
	}
}

// The program that started it is killed, and cannot end anything itself.
func TestATiedProgramEndsWithTheOneThatStartedIt(t *testing.T) {
	if runtime.GOOS != "windows" && runtime.GOOS != "linux" {
		t.Skip("only there")
	}
	if beats(t, "killed", (*exec.Cmd).Start, func(cmd *exec.Cmd) { _ = cmd.Process.Kill(); _ = cmd.Wait() }) {
		t.Error("it goes on")
	}
}
