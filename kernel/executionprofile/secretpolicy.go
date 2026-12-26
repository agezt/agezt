// SPDX-License-Identifier: MIT

package executionprofile

import (
	"os"
	"strings"
)

const RemoteSecretPolicyEnv = "AGEZT_EXEC_REMOTE_SECRET_POLICY"

type SecretPolicy struct {
	Mode              string `json:"mode"`
	Scope             string `json:"scope"`
	ValuesForwarded   bool   `json:"values_forwarded"`
	MetadataForwarded bool   `json:"metadata_forwarded"`
	Valid             bool   `json:"valid"`
	Detail            string `json:"detail"`
}

func RemoteSecretPolicyFromEnv() SecretPolicy {
	return ParseRemoteSecretPolicy(os.Getenv(RemoteSecretPolicyEnv))
}

func ParseRemoteSecretPolicy(raw string) SecretPolicy {
	mode := strings.ToLower(strings.TrimSpace(raw))
	switch mode {
	case "", "off", "none", "deny":
		return SecretPolicy{
			Mode:   "deny",
			Scope:  "remote/cloud",
			Valid:  true,
			Detail: "Work that runs elsewhere gets none of your secrets, not even their names.",
		}
	case "metadata", "metadata-only", "names", "names-only":
		return SecretPolicy{
			Mode:              "metadata",
			Scope:             "remote/cloud",
			MetadataForwarded: true,
			Valid:             true,
			Detail:            "Work that runs elsewhere may see the names of your secrets, never the secrets themselves.",
		}
	default:
		return SecretPolicy{
			Mode:   "deny",
			Scope:  "remote/cloud",
			Valid:  false,
			Detail: RemoteSecretPolicyEnv + " has an invalid value, so work that runs elsewhere gets none of your secrets.",
		}
	}
}

func RemoteSecretPolicySummary(base string) string {
	p := RemoteSecretPolicyFromEnv()
	if strings.TrimSpace(base) == "" {
		base = "the secrets kept there"
	}
	return base + ". " + p.Detail
}
