// SPDX-License-Identifier: MIT

//go:build !windows

package chrome

import (
	"os"
	"runtime"
)

// HasScreen reports whether a window that this program opens can be seen.
func HasScreen() bool {
	return runtime.GOOS == "darwin" || os.Getenv("DISPLAY") != "" || os.Getenv("WAYLAND_DISPLAY") != ""
}
