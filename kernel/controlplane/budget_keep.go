// SPDX-License-Identifier: MIT

package controlplane

import (
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/governor"
	"github.com/agezt/agezt/kernel/settings"
)

// keepDailyCeiling stores the daily limit where the next start reads it.
//
// It is deliberately no field of the Config Center: the agent's config tool can
// write those, and an agent should not raise its own spending limit.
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
