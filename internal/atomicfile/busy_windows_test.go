// SPDX-License-Identifier: MIT

package atomicfile

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

// openFor keeps path open for a while, sharing it as told: what a reader, an
// antivirus scanner or an indexer does.
func openFor(t *testing.T, path string, share uint32, d time.Duration) {
	t.Helper()
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		t.Fatal(err)
	}
	h, err := windows.CreateFile(name, windows.GENERIC_READ, share, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	closed := make(chan struct{})
	go func() {
		defer close(closed)
		time.Sleep(d)
		_ = windows.CloseHandle(h)
	}()
	t.Cleanup(func() { <-closed })
}

func seed(t *testing.T, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "store.json")
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestAWriteWaitsForAReader(t *testing.T) {
	const reading = windows.FILE_SHARE_READ | windows.FILE_SHARE_WRITE
	writers := map[string]func(string) error{
		"WriteFile":   func(p string) error { return WriteFile(p, []byte("new"), 0o600) },
		"WriteStream": func(p string) error { return WriteStream(p, 0o600, writeNew) },
	}
	for name, write := range writers {
		t.Run(name, func(t *testing.T) {
			path := seed(t, "old")
			openFor(t, path, reading, 200*time.Millisecond)
			if err := write(path); err != nil {
				t.Fatalf("the write was lost because somebody was reading: %v", err)
			}
			if got, err := os.ReadFile(path); err != nil || string(got) != "new" {
				t.Errorf("content = %q, %v, want new", got, err)
			}
		})
	}
}

func TestAReadWaitsForTheReplacement(t *testing.T) {
	path := seed(t, "kept")
	openFor(t, path, 0, 200*time.Millisecond)
	if got, err := ReadFile(path); err != nil || string(got) != "kept" {
		t.Errorf("ReadFile = %q, %v, want kept", got, err)
	}
}

func TestARemovalWaitsForAReader(t *testing.T) {
	path := seed(t, "old")
	openFor(t, path, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, 200*time.Millisecond)
	if err := Remove(path); err != nil {
		t.Error(err)
	}
	if _, err := os.Stat(path); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("it is still there: %v", err)
	}
}

func TestARefusalThatStaysIsReported(t *testing.T) {
	path := seed(t, "old")
	openFor(t, path, windows.FILE_SHARE_READ, busyFor+500*time.Millisecond)
	if err := WriteFile(path, []byte("new"), 0o600); err == nil {
		t.Error("a write over a file that stays open must fail")
	}
	if got, err := os.ReadFile(path); err != nil || string(got) != "old" {
		t.Errorf("content = %q, %v, want old", got, err)
	}
}

// These do not get better by waiting, so nobody waits for them.
func TestWhatIsNotBusyAnswersAtOnce(t *testing.T) {
	folder := t.TempDir()
	readOnly := seed(t, "old")
	if err := os.Chmod(readOnly, 0o400); err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	if _, err := ReadFile(filepath.Join(folder, "none")); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("a missing file: %v", err)
	}
	if _, err := ReadFile(folder); err == nil {
		t.Error("a folder was read as a file")
	}
	if err := os.WriteFile(filepath.Join(folder, "inside"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := WriteFile(folder, []byte("new"), 0o600); err == nil {
		t.Error("a folder was replaced by a file")
	}
	if err := WriteFile(readOnly, []byte("new"), 0o600); err != nil {
		t.Errorf("a read-only file: %v", err)
	}
	if took := time.Since(start); took > busyFor/2 {
		t.Errorf("took %s", took)
	}
}
