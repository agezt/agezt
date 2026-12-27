// SPDX-License-Identifier: MIT

package executionprofile

// Provenance: Execution profile remote: sshProfile + remoteAgeztProfile +
//             modalProfile + daytonaProfile + k8sProfile. Code extracted from
//             profile.go during the Day-71 god-file split. Public API unchanged.

func sshProfile(tools map[string]bool, cfg SSHConfig) Profile {
	routed := cfg.Active() && anyTool(tools, "shell", "code_exec")
	status := StatusPlanned
	degraded := true
	reason := "it is not turned on, or no computer is named"
	effectiveIsolation := "not_routed"
	profileTools := []string(nil)
	policyCapability := "future execution.profile.ssh"
	notes := []string{"set AGEZT_EXEC_SSH=1 and AGEZT_EXEC_SSH_TARGET=user@host to opt into SSH shell/code_exec routing"}
	if routed {
		status = StatusPartial
		degraded = false
		reason = ""
		effectiveIsolation = "remote-host"
		profileTools = presentTools(tools, "shell", "code_exec")
		policyCapability = "shell / code.exec"
		notes = []string{"shell routes through ssh; code_exec syncs its workspace with scp before running on the remote host"}
	}
	return Profile{
		ID:                 IDSSH,
		Experimental:       true,
		Name:               "Another computer over SSH",
		Summary:            "Commands and code run on a computer you reach with ssh.",
		Status:             status,
		Routed:             routed,
		RequestedIsolation: "remote-host",
		EffectiveIsolation: effectiveIsolation,
		Degraded:           degraded,
		DegradeReason:      reason,
		Tools:              profileTools,
		Backends:           []string{"ssh"},
		FileSystem:         "the folder set for it on that computer, or the one a sign-in starts in",
		Network:            "that computer's network",
		Environment:        "no daemon env forwarding; remote shell environment only",
		Secrets:            "your own ssh key opens the connection; no secrets of AGEZT are sent",
		Limits:             []string{"local ssh process timeout", "output cap"},
		BrowserAccess:      "up to that computer",
		Cleanup:            "up to that computer",
		PolicyCapability:   policyCapability,
		Notes:              notes,
	}
}

func remoteAgeztProfile(tools map[string]bool) Profile {
	routed := anyTool(tools, "remote_run", "peer")
	status := StatusPlanned
	if routed {
		status = StatusSupported
	}
	secretPolicy := RemoteSecretPolicyFromEnv()
	return Profile{
		ID:                 IDRemoteAgezt,
		Name:               "Another AGEZT",
		Summary:            "A whole piece of work is handed to another AGEZT, which follows its own policy.",
		Status:             status,
		Routed:             routed,
		RequestedIsolation: "remote-agezt",
		EffectiveIsolation: "remote-agezt",
		Tools:              presentTools(tools, "remote_run", "peer"),
		Backends:           []string{"AGEZT peer mesh"},
		FileSystem:         "the workspace of the other AGEZT",
		Network:            "as the other AGEZT allows",
		Environment:        "remote daemon configuration",
		Secrets:            RemoteSecretPolicySummary("the vault of the other AGEZT"),
		SecretPolicy:       &secretPolicy,
		Limits:             []string{"peer timeout", "remote daemon policy"},
		BrowserAccess:      "up to the other AGEZT",
		Cleanup:            "up to the other AGEZT",
		PolicyCapability:   "remote_run",
		Notes:              []string{"the delegating node policy-gates remote_run; the peer enforces its own run policy and journal"},
	}
}

func modalProfile(tools map[string]bool, cfg ModalConfig) Profile {
	secretPolicy := RemoteSecretPolicyFromEnv()
	routed := cfg.Active() && anyTool(tools, "shell", "code_exec")
	status := StatusPlanned
	degraded := true
	reason := "it is not turned on"
	effectiveIsolation := "not_routed"
	profileTools := []string(nil)
	policyCapability := "future execution.profile.modal"
	notes := []string{"set AGEZT_EXEC_MODAL=1 to opt into modal shell/code_exec routing; optional REF/IMAGE/ENVIRONMENT select the Modal runtime"}
	if routed {
		status = StatusPartial
		degraded = false
		reason = ""
		effectiveIsolation = "modal-shell"
		profileTools = presentTools(tools, "shell", "code_exec")
		policyCapability = "shell / code.exec"
		notes = []string{"shell routes through `modal shell --cmd`; code_exec mounts its generated workspace with `modal shell --add-local` and copies back .agezt-artifacts through a bounded archive"}
	}
	return Profile{
		ID:                 IDModal,
		Experimental:       true,
		Name:               "Modal cloud",
		Summary:            "Commands and code run in your Modal account, through its modal program.",
		Status:             status,
		Routed:             routed,
		RequestedIsolation: "modal",
		EffectiveIsolation: effectiveIsolation,
		Degraded:           degraded,
		DegradeReason:      reason,
		Tools:              profileTools,
		Backends:           []string{"modal"},
		FileSystem:         "the files of the Modal container; the work's own folder is sent there, and what it saves comes back",
		Network:            "as Modal allows",
		Environment:        "local daemon env is not forwarded; modal CLI uses local profile/config",
		Secrets:            RemoteSecretPolicySummary("the secrets kept at Modal"),
		SecretPolicy:       &secretPolicy,
		Limits:             []string{"local modal process timeout", "output cap", "bounded artifact archive cap", "Modal runtime quotas"},
		BrowserAccess:      "adapter dependent",
		Cleanup:            "Modal ends the container",
		PolicyCapability:   policyCapability,
		Notes:              notes,
	}
}

func daytonaProfile(tools map[string]bool, cfg DaytonaConfig) Profile {
	secretPolicy := RemoteSecretPolicyFromEnv()
	routed := cfg.Active() && anyTool(tools, "shell", "code_exec")
	status := StatusPlanned
	degraded := true
	reason := "it is not turned on, or no sandbox is named"
	effectiveIsolation := "not_routed"
	profileTools := []string(nil)
	policyCapability := "future execution.profile.daytona"
	notes := []string{"set AGEZT_EXEC_DAYTONA=1 and AGEZT_EXEC_DAYTONA_SANDBOX=<id-or-name> to opt into Daytona exec shell/code_exec routing"}
	if routed {
		status = StatusPartial
		degraded = false
		reason = ""
		effectiveIsolation = "daytona-sandbox"
		profileTools = presentTools(tools, "shell", "code_exec")
		policyCapability = "shell / code.exec"
		notes = []string{"shell routes through `daytona exec`; code_exec materializes its workspace through bounded `daytona exec` writes and copies back .agezt-artifacts through a bounded archive"}
	}
	return Profile{
		ID:                 IDDaytona,
		Experimental:       true,
		Name:               "Daytona sandbox",
		Summary:            "Commands and code run in a Daytona sandbox, through its daytona program.",
		Status:             status,
		Routed:             routed,
		RequestedIsolation: "daytona",
		EffectiveIsolation: effectiveIsolation,
		Degraded:           degraded,
		DegradeReason:      reason,
		Tools:              profileTools,
		Backends:           []string{"daytona"},
		FileSystem:         "the files of that sandbox",
		Network:            "as the sandbox allows",
		Environment:        "local daemon env is not forwarded; daytona CLI uses local login/config",
		Secrets:            RemoteSecretPolicySummary("the secrets kept at Daytona"),
		SecretPolicy:       &secretPolicy,
		Limits:             []string{"local daytona process timeout", "output cap", "Daytona sandbox quotas"},
		BrowserAccess:      "adapter dependent",
		Cleanup:            "the sandbox stays; you remove it yourself",
		PolicyCapability:   policyCapability,
		Notes:              notes,
	}
}

func k8sProfile(tools map[string]bool, cfg K8sConfig) Profile {
	secretPolicy := RemoteSecretPolicyFromEnv()
	routed := cfg.Active() && anyTool(tools, "shell", "code_exec")
	status := StatusPlanned
	degraded := true
	reason := "it is not turned on, or no pod is named"
	effectiveIsolation := "not_routed"
	profileTools := []string(nil)
	policyCapability := "future execution.profile.k8s"
	notes := []string{"set AGEZT_EXEC_K8S=1 and AGEZT_EXEC_K8S_POD=<pod> to opt into kubectl exec shell/code_exec routing"}
	if routed {
		status = StatusPartial
		degraded = false
		reason = ""
		effectiveIsolation = "kubernetes-pod"
		profileTools = presentTools(tools, "shell", "code_exec")
		policyCapability = "shell / code.exec"
		notes = []string{"shell routes through kubectl exec; code_exec copies its workspace into an existing pod before running there and copies back .agezt-artifacts; job lifecycle is still planned"}
	}
	return Profile{
		ID:                 IDK8s,
		Experimental:       true,
		Name:               "Kubernetes pod",
		Summary:            "Commands and code run in a pod you already have, through kubectl.",
		Status:             status,
		Routed:             routed,
		RequestedIsolation: "k8s",
		EffectiveIsolation: effectiveIsolation,
		Degraded:           degraded,
		DegradeReason:      reason,
		Tools:              profileTools,
		Backends:           []string{"kubectl", "Kubernetes"},
		FileSystem:         "the files of that pod",
		Network:            "as the pod's network rules allow",
		Environment:        "local daemon env is not forwarded; kubectl uses local kubeconfig/context only",
		Secrets:            RemoteSecretPolicySummary("the secrets of the cluster"),
		SecretPolicy:       &secretPolicy,
		Limits:             []string{"local kubectl process timeout", "output cap", "cluster pod quotas"},
		BrowserAccess:      "pod/cluster dependent",
		Cleanup:            "the pod stays; you remove it yourself",
		PolicyCapability:   policyCapability,
		Notes:              notes,
	}
}
