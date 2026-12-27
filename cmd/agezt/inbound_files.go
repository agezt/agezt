// SPDX-License-Identifier: MIT

package main

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"strings"
	"unicode"
)

// inboxDir is where files that people send in a chat are kept in the workspace.
const inboxDir = "inbox"

// inboundFiles returns the function that keeps such a file. The name comes from outside, so
// it is reduced to a plain one, and nothing that is there is overwritten. os.Root keeps the
// write inside the workspace even where an agent put a link in the way.
func inboundFiles(workspace string) func(name string, data []byte) (string, error) {
	return func(name string, data []byte) (string, error) {
		root, err := os.OpenRoot(workspace)
		if err != nil {
			return "", err
		}
		defer root.Close()
		if err := root.Mkdir(inboxDir, 0o755); err != nil && !errors.Is(err, fs.ErrExist) {
			return "", err
		}
		name = plainFileName(name)
		ext := path.Ext(name)
		for n := 1; n < 1000; n++ {
			at := path.Join(inboxDir, name)
			if n > 1 {
				at = path.Join(inboxDir, fmt.Sprintf("%s-%d%s", strings.TrimSuffix(name, ext), n, ext))
			}
			f, err := root.OpenFile(at, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
			if errors.Is(err, fs.ErrExist) {
				continue
			}
			if err != nil {
				return "", err
			}
			_, err = f.Write(data)
			if err = errors.Join(err, f.Close()); err != nil {
				_ = root.Remove(at)
				return "", err
			}
			return at, nil
		}
		return "", fmt.Errorf("too many files are named %s", name)
	}
}

// plainFileName keeps letters, digits, dots, dashes and underscores. It starts with a letter
// or digit and is never a device name of Windows, such as con.txt.
func plainFileName(name string) string {
	name = name[strings.LastIndexAny(name, `/\`)+1:]
	name = strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) || strings.ContainsRune("._-", r) {
			return r
		}
		return '-'
	}, name)
	name = strings.Trim(name, "._-")
	if ext := path.Ext(name); len([]rune(name)) > 80 && len(ext) <= 10 {
		name = string([]rune(name)[:80-len(ext)]) + ext
	} else if len([]rune(name)) > 80 {
		name = string([]rune(name)[:80])
	}
	stem, _, _ := strings.Cut(strings.ToUpper(name), ".")
	switch {
	case name == "":
		return "file"
	case stem == "CON", stem == "PRN", stem == "AUX", stem == "NUL",
		len([]rune(stem)) == 4 && (strings.HasPrefix(stem, "COM") || strings.HasPrefix(stem, "LPT")):
		return "file-" + name
	}
	return name
}
