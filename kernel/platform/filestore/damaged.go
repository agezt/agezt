// SPDX-License-Identifier: MIT

package filestore

import (
	"fmt"
	"os"
	"time"
)

// DamagedMarker stands between a file's name and the time it was set aside.
const DamagedMarker = ".damaged-"

// DamagedError is a file that can be read but does not hold what it should: cut off,
// overwritten, or changed by hand with a mistake in it.
type DamagedError struct {
	Path string
	Err  error
}

func (e *DamagedError) Error() string { return fmt.Sprintf("parse %s: %v", e.Path, e.Err) }

func (e *DamagedError) Unwrap() error { return e.Err }

// SetAside gives the file another name beside the old one, so that AGEZT can start
// without it and nothing is lost. It returns the new path.
func SetAside(path string) (string, error) {
	first := path + DamagedMarker + time.Now().Format("20060102-150405")
	aside := first
	// A rename replaces what is there, and that is somebody's data too.
	for n := 2; ; n++ {
		if _, err := os.Lstat(aside); os.IsNotExist(err) {
			break
		} else if err != nil {
			return "", err
		}
		aside = fmt.Sprintf("%s-%d", first, n)
	}
	return aside, os.Rename(path, aside)
}
