// SPDX-License-Identifier: MIT

package config

// Provenance: config_helpers.go: configScope + register/unregister + errf helpers
//             split off from config.go during the Day 211 god-file refactor (#134).
//             Public API unchanged.

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/settings"
)

func configScope(raw, def string) (string, error) {
	scope := strings.TrimSpace(strings.ToLower(raw))
	if scope == "" {
		return def, nil
	}
	switch scope {
	case "effective", "global", "agent":
		return scope, nil
	default:
		return "", fmt.Errorf("scope must be effective, global, or agent")
	}
}

func (t *Tool) doRegister(in input) (toolapi.Result, error) {
	if len(in.Section) == 0 {
		return errf("section required"), nil
	}
	var sec settings.Section
	if err := json.Unmarshal(in.Section, &sec); err != nil {
		return errf("decode section: %v", err), nil
	}
	for _, f := range sec.Fields {
		if !strings.HasPrefix(f.Env, ownPrefix) {
			return errf("%s", ownerSetsText(f.Env)), nil
		}
	}
	if err := t.registry().Register(sec); err != nil {
		return errf("%s", err.Error()), nil
	}
	return toolapi.Result{Output: fmt.Sprintf("registered schema section %q (restart to apply its values)", sec.ID)}, nil
}

func (t *Tool) doUnregister(in input) (toolapi.Result, error) {
	id := strings.TrimSpace(in.ID)
	if id == "" {
		return errf("id required"), nil
	}
	removed, err := t.registry().Unregister(id, in.Force)
	if err != nil {
		return errf("%s", err.Error()), nil
	}
	if removed {
		return toolapi.Result{Output: "unregistered " + id}, nil
	}
	return toolapi.Result{Output: id + " was not registered"}, nil
}

func errf(format string, a ...any) toolapi.Result {
	return toolapi.Result{Output: fmt.Sprintf(format, a...), IsError: true}
}
