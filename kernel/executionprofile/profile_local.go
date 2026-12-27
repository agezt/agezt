// SPDX-License-Identifier: MIT

package executionprofile

// Provenance: Execution profile local: wardenProfile + worktreeCodingProfile +
//             browserSessionProfile + dockerProfile. Code extracted from profile.go
//             during the Day-71 god-file split. Public API unchanged.

import (
	"github.com/agezt/agezt/kernel/warden"
)

func localProfile(tools map[string]bool) Profile {
	return Profile{
		ID:                 IDLocal,
		Name:               "This computer",
		Summary:            "Work runs right here. Your policy and the journal still apply, but nothing is walled off.",
		Status:             StatusSupported,
		Routed:             anyTool(tools, "file", "shell", "browser", "http", "websearch"),
		RequestedIsolation: string(warden.ProfileNone),
		EffectiveIsolation: string(warden.ProfileNone),
		Tools:              presentTools(tools, "file", "shell", "browser", "http", "websearch"),
		Backends:           []string{"host process", "workspace filesystem"},
		FileSystem:         "the workspace, and the folders each tool may use",
		Network:            "this computer's network, with addresses inside it guarded",
		Environment:        ProfileEnvironmentSummary(IDLocal, "tool-specific scrubbed environment for child processes"),
		Secrets:            ProfileSecretFileSummary(IDLocal, ProfileSecretsSummary(IDLocal, "vault secrets are not forwarded unless a tool explicitly resolves them")),
		Limits:             []string{"tool timeout", "output caps"},
		BrowserAccess:      "available when browser tools are registered",
		Cleanup:            "caller/tool-specific",
		PolicyCapability:   "tool-specific Edict capability",
	}
}

func wardenProfile(tools map[string]bool, effective func(warden.Profile) warden.Profile) Profile {
	req := warden.ProfileNamespace
	eff := effective(req)
	degraded := eff != req
	status := StatusSupported
	reason := ""
	if degraded {
		status = StatusDegraded
		reason = "this computer cannot wall work off this way, so it runs with less protection"
	}
	return Profile{
		ID:                 IDWarden,
		Name:               "Sandbox",
		Summary:            "Commands and code run walled off from the rest of this computer, as far as it can do that.",
		Status:             status,
		Routed:             anyTool(tools, "shell", "code_exec", "tool_forge"),
		RequestedIsolation: string(req),
		EffectiveIsolation: string(eff),
		Degraded:           degraded,
		DegradeReason:      reason,
		Tools:              presentTools(tools, "shell", "code_exec", "tool_forge"),
		Backends:           []string{"kernel/warden"},
		FileSystem:         "the workspace, or a folder made for the one call",
		Network:            "this computer's network, unless the tool turns it off or guards it",
		Environment:        ProfileEnvironmentSummary(IDWarden, "scrubbed child process environment"),
		Secrets:            ProfileSecretFileSummary(IDWarden, ProfileSecretsSummary(IDWarden, "daemon environment is not inherited by default")),
		Limits:             []string{"wall-clock timeout", "output cap", "best-effort CPU/memory/fd/file-size limits on linux namespace"},
		BrowserAccess:      "none",
		Cleanup:            "temporary folders are removed, project folders stay",
		PolicyCapability:   "shell / code.exec / tool-specific Edict capability",
		Notes:              []string{"warden.executed journals requested and effective profile for every run"},
	}
}

func worktreeCodingProfile(tools map[string]bool) Profile {
	routed := anyTool(tools, "coding", "acp_agent")
	status := StatusPlanned
	if routed {
		status = StatusSupported
	}
	return Profile{
		ID:                 "worktree-coding",
		Name:               "Separate copy of a project",
		Summary:            "Coding agents work in a git worktree of their own. You review and merge what they did.",
		Status:             status,
		Routed:             routed,
		RequestedIsolation: "worktree",
		EffectiveIsolation: "worktree",
		Tools:              presentTools(tools, "coding", "acp_agent"),
		Backends:           []string{"git worktree", "external coding agent"},
		FileSystem:         "a separate copy inside the workspace",
		Network:            "whatever the coding agent allows",
		Environment:        "external agent environment",
		Secrets:            "the vault is not handed over",
		Limits:             []string{"task timeout if configured", "git diff review boundary"},
		BrowserAccess:      "external agent dependent",
		Cleanup:            "the copy stays until you merge or remove it",
		PolicyCapability:   "coding / acp_agent",
	}
}

func browserSessionProfile(tools map[string]bool) Profile {
	routed := anyTool(tools, "browser")
	status := StatusPlanned
	if routed {
		status = StatusSupported
	}
	return Profile{
		ID:                 "browser-session",
		Name:               "Browser",
		Summary:            "Agents use a browser with a profile of its own. Screenshots and downloads are kept.",
		Status:             status,
		Routed:             routed,
		RequestedIsolation: "browser-profile",
		EffectiveIsolation: "browser-profile",
		Tools:              presentTools(tools, "browser"),
		Backends:           []string{"installed Chrome, Edge or Chromium", "Playwright driver when named"},
		FileSystem:         "the browser's own folder, and the saved files",
		Network:            "the web, as the browser's policy allows",
		Environment:        "browser process environment",
		Secrets:            "cookies and sign-ins stay in the chosen browser profile",
		Limits:             []string{"action timeout", "artifact capture bounds"},
		BrowserAccess:      "isolated/session/user-attached/remote-cdp profile policy",
		Cleanup:            "depends on the browser profile",
		PolicyCapability:   "browser.read / browser.action",
	}
}

func dockerProfile(tools map[string]bool, effective func(warden.Profile) warden.Profile) Profile {
	eff := effective(warden.ProfileContainer)
	routed := eff == warden.ProfileContainer && anyTool(tools, "shell", "code_exec", "tool_forge")
	status := StatusPlanned
	degraded := true
	reason := "it is not turned on"
	effectiveIsolation := "not_routed"
	profileTools := []string(nil)
	policyCapability := "future execution.profile.docker"
	notes := []string{"set AGEZT_WARDEN_DOCKER=1 to opt into the Docker/Podman warden backend"}
	if routed {
		status = StatusSupported
		degraded = false
		reason = ""
		effectiveIsolation = string(warden.ProfileContainer)
		profileTools = presentTools(tools, "shell", "code_exec", "tool_forge")
		policyCapability = "shell / code.exec / tool-specific Edict capability"
		notes = []string{"default image is python:3.12-slim; set AGEZT_WARDEN_DOCKER_IMAGE for Node/Deno/custom runtimes"}
	} else if eff != "not_routed" && eff != warden.ProfileContainer {
		effectiveIsolation = string(eff)
		reason = "it is not turned on, so work that asks for a container would run with less protection"
	}
	return Profile{
		ID:                 "docker",
		Name:               "Docker or Podman container",
		Summary:            "Commands and code run in a container on this computer.",
		Status:             status,
		Routed:             routed,
		RequestedIsolation: string(warden.ProfileContainer),
		EffectiveIsolation: effectiveIsolation,
		Degraded:           degraded,
		DegradeReason:      reason,
		Tools:              profileTools,
		Backends:           []string{"Docker or Podman"},
		FileSystem:         "only the folder being worked in, seen as /workspace",
		Network:            "none, unless AGEZT_WARDEN_DOCKER_NETWORK says otherwise",
		Environment:        ProfileEnvironmentSummary("docker", "declared env passthrough only"),
		Secrets:            ProfileSecretFileSummary("docker", ProfileSecretsSummary("docker", "declared secret env passthrough only")),
		Limits:             []string{"warden wall-clock timeout", "output cap", "optional Docker --memory from address-space limit"},
		BrowserAccess:      "optional browser sidecar",
		Cleanup:            "the container is removed",
		PolicyCapability:   policyCapability,
		Notes:              notes,
	}
}
