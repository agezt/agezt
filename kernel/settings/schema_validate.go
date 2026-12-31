// SPDX-License-Identifier: MIT

package settings

// Provenance: Settings validation: Validate. Code extracted from schema.go during
//             the Day-62 god-file split. Public API unchanged.

import (
	"encoding/json"
	"fmt"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Validate checks a value against its field's type. Empty is always allowed
// (clearing a field). Returns nil for unknown fields the caller already rejected.
func Validate(f Field, value string) error {
	v := strings.TrimSpace(value)
	if v == "" {
		return nil
	}
	switch f.Type {
	case TypeNumber:
		if _, err := strconv.Atoi(v); err != nil {
			return fmt.Errorf("%s must be a whole number", f.Label)
		}
	case TypeBool:
		switch strings.ToLower(v) {
		case "1", "0", "true", "false", "on", "off", "yes", "no":
		default:
			return fmt.Errorf("%s must be a boolean (on/off, true/false, 1/0)", f.Label)
		}
	case TypeSelect:
		if !slices.Contains(f.Options, v) {
			return fmt.Errorf("%s must be one of: %s", f.Label, strings.Join(f.Options, ", "))
		}
	}
	return stopsTheStart(f, v)
}

// stopsTheStart refuses what the daemon does not start with: saved once, such a value could
// only be taken back in the file by hand.
func stopsTheStart(f Field, v string) error {
	least := func(low int) error {
		if n, err := strconv.Atoi(v); err != nil || n < low {
			return fmt.Errorf("%s must be a whole number from %d on", f.Label, low)
		}
		return nil
	}
	switch f.Env {
	case "AGEZT_RATE_PER_MIN", "AGEZT_TOOL_DISCOVERY_MAX":
		return least(0)
	case "AGEZT_MAX_ITER", "AGEZT_PARALLEL_TOOLS":
		return least(1)
	case "AGEZT_LLM_CACHE_TTL":
		if d, err := time.ParseDuration(v); err != nil || d < 0 {
			return fmt.Errorf("%s must be a time such as 5m or 90s", f.Label)
		}
	case "AGEZT_PEERS":
		return checkPeers(f.Label, v)
	case "AGEZT_TENANT_PEERS":
		var lists map[string]string
		if json.Unmarshal([]byte(v), &lists) != nil {
			return fmt.Errorf("%s must be JSON such as {\"workspace\":\"name=https://other.example|token\"}", f.Label)
		}
		for workspace, list := range lists {
			if strings.TrimSpace(workspace) == "" {
				return fmt.Errorf("%s: a workspace has no name", f.Label)
			}
			if err := checkPeers(f.Label+", "+workspace, list); err != nil {
				return err
			}
		}
	}
	return nil
}

// checkPeers reads a list the way the peer tool does. It repeats no entry: each may hold a token.
func checkPeers(label, list string) error {
	names := map[string]bool{}
	for i, entry := range strings.Split(list, ",") {
		if strings.TrimSpace(entry) == "" {
			continue
		}
		name, rest, _ := strings.Cut(entry, "=")
		name = strings.TrimSpace(name)
		address, _, _ := strings.Cut(rest, "|")
		u, err := url.Parse(strings.TrimSpace(address))
		if name == "" || err != nil || u.Scheme != "http" && u.Scheme != "https" || u.Host == "" {
			return fmt.Errorf("%s: entry %d must read name=https://other.example|token", label, i+1)
		}
		if names[name] {
			return fmt.Errorf("%s: %q is there twice", label, name)
		}
		names[name] = true
	}
	return nil
}
