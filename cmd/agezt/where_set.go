// SPDX-License-Identifier: MIT

package main

import (
	"fmt"
	"io"
	"regexp"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/creds"
	"github.com/agezt/agezt/kernel/settings"
)

var settingName = regexp.MustCompile(brand.EnvPrefix + "[A-Z0-9_]+")

// sayWhereSet tells where to correct the setting that stopped the start. The console and
// `agt config set` need a running daemon, so they are no help here.
func sayWhereSet(stderr io.Writer, baseDir string, err error) {
	name := settingName.FindString(err.Error())
	if name == "" {
		return
	}
	config := settings.NewStore(baseDir)
	if config.Load() == nil {
		if _, set := config.Get(name); set {
			fmt.Fprintf(stderr, "Correct %s in %s, or delete its line there, then start again.\n", name, config.Path)
			return
		}
	}
	vault := creds.NewStore(baseDir)
	if vault.Load() == nil {
		if vault.Get(name) != "" {
			fmt.Fprintf(stderr, "Remove it with `%s provider creds rm %s`, then start again.\n", brand.CLI, name)
			return
		}
	}
	fmt.Fprintf(stderr, "Correct %s in the environment or the .env file, then start again.\n", name)
}
