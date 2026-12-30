// SPDX-License-Identifier: MIT

package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"path/filepath"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/modules/providers/catalog"
	"github.com/agezt/agezt/kernel/platform/filestore"
)

// openOrSetAside opens a store of knowledge (memory, skills, world model). When its file
// is not readable as JSON, for example cut off by a full disk, the file is kept under
// another name and the store starts empty, with a warning: AGEZT can work without what it
// has learned, and the person can bring the file back.
//
// It is not for stores that hold limits, permissions or work that is to be done. Those
// must stop the start (sayStartFailed): an empty one would allow more than the owner did,
// or leave work undone without a word.
func openOrSetAside[T any](open func(dir string) (T, error), dir string, warn io.Writer) (T, error) {
	store, err := open(dir)
	if err == nil {
		return store, nil
	}
	path, aside := setAsideDamaged(err)
	if aside == "" {
		return store, err
	}
	fmt.Fprintf(warn, "%s: %s is damaged and could not be read. It starts empty; the file is kept as %s. A backup may hold a good one: `%s restore <backup> --home <new folder>` unpacks it\n",
		brand.Binary, path, aside, brand.CLI)
	return open(dir)
}

// loadCatalog reads the model catalog. The parts that AGEZT made itself, by download or by
// looking for local models, are set aside when they are damaged: they can be made again,
// and a model without a known price is still counted against the daily limit. custom.json
// is the owner's.
func loadCatalog(store *catalog.Store, warn io.Writer) error {
	for {
		_, err := store.Load()
		var damaged *filestore.DamagedError
		if !errors.As(err, &damaged) || filepath.Base(damaged.Path) == catalog.FileCustom {
			return err
		}
		path, aside := setAsideDamaged(err)
		if aside == "" {
			return err
		}
		again := "sync"
		if filepath.Base(path) == catalog.FileLocal {
			again = "discover"
		}
		fmt.Fprintf(warn, "%s: %s is damaged and could not be read. It is kept as %s; `%s catalog %s` makes a new one\n",
			brand.Binary, path, aside, brand.CLI, again)
	}
}

// setAsideDamaged gives the damaged file that err names another name. aside is empty when
// err is about something else or the file could not be moved.
func setAsideDamaged(err error) (path, aside string) {
	var damaged *filestore.DamagedError
	if !errors.As(err, &damaged) {
		return "", ""
	}
	aside, moveErr := filestore.SetAside(damaged.Path)
	if moveErr != nil {
		return damaged.Path, ""
	}
	return damaged.Path, aside
}

// sayStartFailed tells why AGEZT does not start and, for a damaged file, how to go on.
func sayStartFailed(w io.Writer, what string, err error) {
	fmt.Fprintf(w, "%s: %s%v\n", brand.Binary, what, err)
	var damaged *filestore.DamagedError
	if !errors.As(err, &damaged) {
		return
	}
	fmt.Fprintf(w, "\nThis file is damaged: %s\nAGEZT does not start with a part of your setup missing.\n", damaged.Path)
	var syntax *json.SyntaxError
	if errors.As(err, &syntax) {
		fmt.Fprintf(w, "  - If you changed it by hand, correct it; the mistake is near character %d.\n", syntax.Offset)
		fmt.Fprintf(w, "  - Or run `%s doctor --repair`: it keeps the file under another name, and AGEZT starts without what was in it.\n", brand.CLI)
		return
	}
	fmt.Fprintf(w, "  - If you changed it by hand, correct it.\n  - Or move it to another folder: AGEZT starts without what was in it.\n")
}
