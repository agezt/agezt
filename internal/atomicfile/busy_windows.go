// SPDX-License-Identifier: MIT

package atomicfile

import (
	"errors"
	"io/fs"
	"os"

	"golang.org/x/sys/windows"
)

// isBusy reports whether err says that somebody has the file open. Windows
// answers a rename over an open file with "access denied", which it also
// answers for good reasons that waiting does not change: a folder in the
// file's place is one, and is told apart here.
func isBusy(err error) bool {
	if errors.Is(err, windows.ERROR_SHARING_VIOLATION) || errors.Is(err, windows.ERROR_LOCK_VIOLATION) {
		return true
	}
	if !errors.Is(err, windows.ERROR_ACCESS_DENIED) {
		return false
	}
	target := ""
	var link *os.LinkError
	var path *fs.PathError
	switch {
	case errors.As(err, &link):
		target = link.New
	case errors.As(err, &path):
		target = path.Path
	}
	info, statErr := os.Stat(target)
	return statErr != nil || !info.IsDir()
}

// allowReplace clears the read-only mark of path. Windows refuses to replace
// a file that has it, and the caller's mode is set on the new file anyway.
func allowReplace(path string) {
	if info, err := os.Stat(path); err == nil && info.Mode().IsRegular() && info.Mode().Perm()&0o200 == 0 {
		_ = os.Chmod(path, 0o600)
	}
}
