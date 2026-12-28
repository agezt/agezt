// SPDX-License-Identifier: MIT

package chrome

import (
	"os"

	"golang.org/x/sys/windows"
)

// HasScreen reports whether a window that this program opens can be seen. A service runs
// in session 0, which has no screen.
func HasScreen() bool {
	var session uint32
	return windows.ProcessIdToSessionId(uint32(os.Getpid()), &session) == nil && session != 0
}
