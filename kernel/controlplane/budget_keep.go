// SPDX-License-Identifier: MIT

package controlplane

import (
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/governor"
	"github.com/agezt/agezt/kernel/settings"
)

// keepDailyCeiling stores the daily limit where the next start reads it.
//
// It is no field of the Config Center, and settings keeps anyone from making it
// one: the agent's config tool can write fields, and an agent must not raise its
// own spending limit.
func (s *Server) keepDailyCeiling(microcents int64) (string, error) {
	const name = brand.EnvPrefix + "DAILY_CEILING"
	if s.configEnvPinned[name] {
		return name + " is set outside AGEZT and wins again at the next start", nil
	}
	store := settings.NewStore(s.baseDir)
	if err := store.Load(); err != nil {
		return "", err
	}
	store.Set(name, governor.FormatDailyCeiling(microcents))
	return "", store.Save()
}
