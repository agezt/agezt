// SPDX-License-Identifier: MIT

package config

import (
	"fmt"
	"strings"

	"github.com/agezt/agezt/internal/brand"
)

// ownPrefix is where the settings of skills and tools live. The daemon reads none of them.
const (
	ownNamespace = "X_"
	ownPrefix    = brand.EnvPrefix + ownNamespace
)

// agentSettings are the daemon's settings that an agent may change: which model works,
// and how. All others are the owner's, a new one too until it is listed here: they decide
// who may talk to the agent, what it may do and which programs and addresses it uses, and
// a page or a mail that an agent reads could talk it into changing them.
var agentSettings = map[string]bool{
	brand.EnvPrefix + "MODEL":                         true,
	brand.EnvPrefix + "PROVIDER":                      true,
	brand.EnvPrefix + "ANTHROPIC_THINKING_BUDGET":     true,
	brand.EnvPrefix + "GOOGLE_THINKING_BUDGET":        true,
	brand.EnvPrefix + "GOOGLE_VERTEX_THINKING_BUDGET": true,
	brand.EnvPrefix + "CONTEXT_BUDGET":                true,
	brand.EnvPrefix + "LLM_CACHE_TTL":                 true,
	brand.EnvPrefix + "OBSERVATION_DELTAS":            true,
	brand.EnvPrefix + "PARALLEL_TOOLS":                true,
	brand.EnvPrefix + "TOOL_DISCOVERY_MAX":            true,
	brand.EnvPrefix + "EMBED_MODEL":                   true,
	brand.EnvPrefix + "STT_MODEL":                     true,
	brand.EnvPrefix + "TTS_MODEL":                     true,
	brand.EnvPrefix + "TTS_VOICE":                     true,
}

func agentMaySet(name string) bool {
	return agentSettings[name] || strings.HasPrefix(name, ownPrefix)
}

func ownerSetsText(name string) string {
	return fmt.Sprintf("%s is for the owner to change: in the console under Settings, or with `%s config set`. Ask them if the task needs it. Settings of your own begin with %s.", name, brand.CLI, ownPrefix)
}
