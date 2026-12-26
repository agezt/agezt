// SPDX-License-Identifier: MIT

package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"

	"github.com/agezt/agezt/internal/brand"
)

// openOrSetAside opens a store of knowledge (memory, skills, world model). When its file
// is not readable as JSON, for example cut off by a full disk, the file is kept under
// another name and the store starts empty, with a warning: AGEZT can work without what it
// has learned, and the person can bring the file back.
//
// It is not for stores that hold limits or permissions. Those must stop the start: an
// empty one would allow more than the owner did.
func openOrSetAside[T any](open func(dir string) (T, error), dir, file string, warn io.Writer) (T, error) {
	store, err := open(dir)
	var syntax *json.SyntaxError
	var wrongType *json.UnmarshalTypeError
	if err == nil || !errors.As(err, &syntax) && !errors.As(err, &wrongType) {
		return store, err
	}
	path := filepath.Join(dir, file)
	aside := path + ".damaged-" + time.Now().Format("20060102-150405")
	if os.Rename(path, aside) != nil {
		return store, err
	}
	fmt.Fprintf(warn, "%s: %s is damaged and could not be read. It starts empty; the file is kept as %s. If you have a backup, %s restore brings it back\n",
		brand.Binary, path, aside, brand.CLI)
	return open(dir)
}
