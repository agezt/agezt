// SPDX-License-Identifier: MIT

package atomicfile

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"runtime"
	"syscall"
	"testing"
)

func TestDiskFull(t *testing.T) {
	full := syscall.ENOSPC
	if runtime.GOOS == "windows" {
		full = syscall.Errno(112)
	}
	if err := fmt.Errorf("journal: %w", &fs.PathError{Op: "write", Path: "x", Err: full}); !DiskFull(err) {
		t.Errorf("%v is a full disk", err)
	}
	for _, err := range []error{nil, os.ErrPermission, errors.New("no")} {
		if DiskFull(err) {
			t.Errorf("%v is no full disk", err)
		}
	}
}
