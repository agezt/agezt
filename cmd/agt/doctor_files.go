// SPDX-License-Identifier: MIT

package main

import (
	"encoding/json"
	"fmt"
	"path/filepath"

	"github.com/agezt/agezt/internal/atomicfile"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/app/health"
	"github.com/agezt/agezt/kernel/controlplane"
	"github.com/agezt/agezt/kernel/platform/filestore"
	"github.com/agezt/agezt/kernel/settings"
)

// setupFiles are the files without which AGEZT does not start, and what is missing once
// one of them was set aside.
var setupFiles = []struct{ path, holds string }{
	{"config.json", "your settings and the daily limit"},
	{"creds.json", "your provider and channel keys"},
	{"roster/roster.json", "your agents, with their limits"},
	{"cadence/schedules.json", "your schedules"},
	{"standing/standing.json", "your standing orders"},
	{"workflows/workflows.json", "your workflows"},
	{"workboard/workboard.json", "the task board"},
	{"okr/okr.json", "your goals"},
	{"mcp/servers.json", "your MCP servers"},
	{"toolforge/scripttools.json", "the tools that agents wrote"},
	{"board/board.json", "the messages between agents"},
	{"seats/seats.json", "your own seats"},
	{"taste/taste.json", "your examples of good work"},
	{"catalog/custom.json", "your own providers and models"},
	{"state/*.json", "what AGEZT noted for itself"},
}

// checkSetupFiles looks for damaged setup files. Only a problem is shown. With repair, and
// while no daemon runs that could write the file, a damaged one is set aside.
func checkSetupFiles(base string, repair bool) []health.Check {
	var out []health.Check
	for _, f := range setupFiles {
		paths, _ := filepath.Glob(filepath.Join(base, filepath.FromSlash(f.path)))
		tenants, _ := filepath.Glob(filepath.Join(base, "tenants", "*", filepath.FromSlash(f.path)))
		paths = append(paths, tenants...)
		for _, path := range paths {
			damage := damageOf(path)
			if damage == nil {
				continue
			}
			rel, _ := filepath.Rel(base, path)
			name := filepath.ToSlash(rel)
			if !repair {
				out = append(out, health.Fail(name, "is damaged: "+damage.Error(),
					fmt.Sprintf("if you changed it by hand, correct it. Or run `%s doctor --repair`: it keeps the file under another name, and AGEZT starts without %s", brand.CLI, f.holds)))
				continue
			}
			out = append(out, setAside(base, path, name, f.holds))
		}
	}
	return out
}

func setAside(base, path, name, holds string) health.Check {
	if addr, alive := controlplane.ProbeExisting(base); alive {
		return health.Fail(name, "is damaged; it was not touched, because AGEZT runs at "+addr,
			fmt.Sprintf("run `%s shutdown`, then `%s doctor --repair` again", brand.CLI, brand.CLI))
	}
	aside, err := filestore.SetAside(path)
	if err != nil {
		return health.Fail(name, "is damaged and could not be moved: "+err.Error(), "allow your user to read and write AGEZT's folder")
	}
	detail := fmt.Sprintf("was damaged; it is kept as %s, and AGEZT starts without %s", filepath.Base(aside), holds)
	if name == settings.FileName {
		// Nobody can tell what the lost file allowed, so the new one asks.
		store := settings.NewStore(base)
		store.Set(brand.EnvPrefix+"POLICY_PROFILE", "guarded")
		if err := store.Save(); err != nil {
			return health.Fail(name, "was damaged and is kept as "+filepath.Base(aside)+", but no new one could be made: "+err.Error(), "allow your user to write to AGEZT's folder")
		}
		detail += ". It asks before risky actions now, and the daily limit is the usual one"
	}
	return health.Warn(name, detail, "look at them before you go on; a backup may hold a good copy")
}

// damageOf says why the file cannot be read as JSON. An empty file is a first start.
func damageOf(path string) error {
	raw, err := atomicfile.ReadFile(path)
	if err != nil {
		return nil // not there, or not ours to read: the daemon says so itself
	}
	raw = filestore.Trim(raw)
	if len(raw) == 0 {
		return nil
	}
	var whole json.RawMessage
	return json.Unmarshal(raw, &whole)
}
