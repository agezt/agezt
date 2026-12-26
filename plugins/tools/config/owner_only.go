// SPDX-License-Identifier: MIT

package config

import (
	"fmt"
	"strings"

	"github.com/agezt/agezt/internal/brand"
)

// ownerOnly reports whether a setting decides what agents may do: which policy holds,
// who says yes, which addresses are open, how much may be spent. An agent that reads a
// page or a mail could be talked into changing it, so the tool leaves it to the owner.
func ownerOnly(name string) bool {
	key, ok := strings.CutPrefix(strings.ToUpper(strings.TrimSpace(name)), brand.EnvPrefix)
	if !ok {
		return false
	}
	key, _, _ = strings.Cut(key, "#") // a second account of a channel
	switch key {
	case "ALLOW_ALL", "POLICY_PROFILE", "APPROVAL_MODE", "AUTO_APPROVE_CAPS", "PROMPT_INJECTION_GUARD",
		"AWS_CREDENTIAL_PROCESS_ALLOWED", "EMAIL_INBOX_VERIFY", "EXEC_PROFILE_ALLOW", "EXEC_PROFILE_DENY":
		return true
	}
	for _, prefix := range []string{"EDICT_", "EXEC_SECRET_", "EXEC_REMOTE_SECRET_"} {
		if strings.HasPrefix(key, prefix) {
			return true
		}
	}
	for _, part := range []string{"_ALLOW_", "_ALLOWLIST", "_ALLOWED_", "_APPROVERS", "_CEILING"} {
		if strings.Contains(key, part) {
			return true
		}
	}
	return false
}

func ownerOnlyText(name string) string {
	return fmt.Sprintf("%s decides what agents may do, so only the owner changes it: in the console under Settings, or with `%s config set`. Ask them if the task needs it.", name, brand.CLI)
}
