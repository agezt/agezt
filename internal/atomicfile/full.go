// SPDX-License-Identifier: MIT

package atomicfile

import (
	"errors"
	"runtime"
	"syscall"
)

// DiskFull reports whether err says that there is no room left. Windows has numbers of its
// own for that, which syscall.ENOSPC does not match.
func DiskFull(err error) bool {
	const handleDiskFull, diskFull = syscall.Errno(39), syscall.Errno(112)
	return errors.Is(err, syscall.ENOSPC) ||
		runtime.GOOS == "windows" && (errors.Is(err, handleDiskFull) || errors.Is(err, diskFull))
}
