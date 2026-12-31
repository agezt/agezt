// SPDX-License-Identifier: MIT

package sandbox

import (
	"os"
	"path/filepath"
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
	default:
		t.Skip("only as a child process")
	}
}

func TestKillTreeEndsWhatTheProgramStarted(t *testing.T) {
	file := filepath.Join(t.TempDir(), "beat")
	size := func() int64 {
		info, err := os.Stat(file)
		if err != nil {
			return 0
		}
		return info.Size()
	}
	cmd := Command(os.Args[0], "-test.run=TestHelperTree")
	cmd.Env = append(os.Environ(), "TREE_ROLE=parent", "TREE_FILE="+file)
	OwnTree(cmd)
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	for start := time.Now(); size() == 0; time.Sleep(20 * time.Millisecond) {
		if time.Since(start) > 20*time.Second {
			KillTree(cmd)
			t.Fatal("the second program did not start")
		}
	}
	KillTree(cmd)
	_ = cmd.Wait()
	time.Sleep(100 * time.Millisecond)
	before := size()
	time.Sleep(300 * time.Millisecond)
	if after := size(); after != before {
		t.Errorf("the second program goes on: %d, then %d bytes", before, after)
	}
}
