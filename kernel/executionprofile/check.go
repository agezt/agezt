package executionprofile

import (
	"errors"
	"os"
	"os/exec"
	"strings"
)

const RemoteArtifactBytesEnv = "AGEZT_REMOTE_ARTIFACT_BYTES"

type CheckStatus string

const (
	CheckOK      CheckStatus = "ok"
	CheckWarning CheckStatus = "warning"
	CheckFail    CheckStatus = "fail"
)

// HealthCheck is one health check of the inventory. Every field is always
// present, so the check is published as it is.
type HealthCheck struct {
	ID               string      `json:"id"`
	ProfileID        string      `json:"profile_id"`
	Status           CheckStatus `json:"status"`
	Title            string      `json:"title"`
	Detail           string      `json:"detail"`
	Next             string      `json:"next"`
	Routed           bool        `json:"routed"`
	Degraded         bool        `json:"degraded"`
	BackendAvailable bool        `json:"backend_available"`
	Backend          string      `json:"backend"`
}

type HealthReport struct {
	HostOS              string        `json:"host_os"`
	HostArch            string        `json:"host_arch"`
	Checks              []HealthCheck `json:"checks"`
	Count               int           `json:"count"`
	OKCount             int           `json:"ok_count"`
	WarningCount        int           `json:"warning_count"`
	FailCount           int           `json:"fail_count"`
	RoutableRunProfiles []string      `json:"routable_run_profiles"`
}

type HealthOptions struct {
	LookPath           func(string) (string, error)
	Policy             ProfilePolicy
	RemoteSecretPolicy SecretPolicy
}

func Diagnose(inv Inventory, opts HealthOptions) HealthReport {
	lookPath := opts.LookPath
	if lookPath == nil {
		lookPath = exec.LookPath
	}
	report := HealthReport{
		HostOS:              inv.HostOS,
		HostArch:            inv.HostArch,
		RoutableRunProfiles: RoutableRunProfileIDsForPolicy(inv, opts.Policy),
	}
	profiles := map[string]Profile{}
	for _, p := range inv.Profiles {
		profiles[p.ID] = p
	}

	report.add(applyPolicyCheck(profileCheck(profiles, IDLocal, "Work can run on this computer.", "Turn on one of the tools that work here: files, commands, browser, web requests or web search."), opts.Policy))
	report.add(applyPolicyCheck(profileCheck(profiles, IDWarden, "Commands and code can run in it.", "Turn on the tools that run commands or code."), opts.Policy))
	report.add(profileCheck(profiles, "worktree-coding", "Coding agents can work in a copy of their own.", "Turn on the coding tool, or connect a coding agent."))
	report.add(profileCheck(profiles, "browser-session", "Agents can use a browser.", "Turn on the browser tool."))
	report.add(applyPolicyCheck(commandProfileCheck(profiles, "docker", []string{"docker", "podman"}, "Turn it on with Set up on the Execution Profiles page (AGEZT_WARDEN_DOCKER=1), then restart AGEZT.", lookPath), opts.Policy))
	report.add(applyPolicyCheck(commandProfileCheck(profiles, IDSSH, []string{"ssh"}, "Turn it on with Set up on the Execution Profiles page (AGEZT_EXEC_SSH=1) and name the computer (AGEZT_EXEC_SSH_TARGET).", lookPath), opts.Policy))
	report.add(profileCheck(profiles, IDRemoteAgezt, "Work can be handed to another AGEZT. That one follows its own policy and keeps its own journal.", "Connect another AGEZT first."))
	report.add(remoteSecretPolicyCheck(remoteSecretPolicyForHealth(opts)))
	report.add(remoteArtifactBytesPolicyCheck(os.Getenv(RemoteArtifactBytesEnv)))
	report.add(commandProfileCheck(profiles, IDModal, []string{"modal"}, "Turn it on with Set up on the Execution Profiles page (AGEZT_EXEC_MODAL=1).", lookPath))
	report.add(commandProfileCheck(profiles, IDDaytona, []string{"daytona"}, "Turn it on with Set up on the Execution Profiles page (AGEZT_EXEC_DAYTONA=1) and name the sandbox (AGEZT_EXEC_DAYTONA_SANDBOX).", lookPath))
	report.add(commandProfileCheck(profiles, IDK8s, []string{"kubectl"}, "Turn it on with Set up on the Execution Profiles page (AGEZT_EXEC_K8S=1) and name the pod (AGEZT_EXEC_K8S_POD).", lookPath))
	return report
}

func remoteSecretPolicyForHealth(opts HealthOptions) SecretPolicy {
	if opts.RemoteSecretPolicy.Mode != "" || opts.RemoteSecretPolicy.Detail != "" || opts.RemoteSecretPolicy.Valid {
		return opts.RemoteSecretPolicy
	}
	return RemoteSecretPolicyFromEnv()
}

func applyPolicyCheck(c HealthCheck, policy ProfilePolicy) HealthCheck {
	if policy.Empty() || c.ProfileID == "" {
		return c
	}
	if ok, reason := policy.Allows(c.ProfileID); !ok {
		c.Status = CheckWarning
		c.Detail = "A run may not use it: " + reason + "."
		c.Next = "Change the run policy, or choose another place to work."
	}
	return c
}

func (r *HealthReport) add(c HealthCheck) {
	r.Checks = append(r.Checks, c)
	r.Count++
	switch c.Status {
	case CheckOK:
		r.OKCount++
	case CheckFail:
		r.FailCount++
	default:
		r.WarningCount++
	}
}

func profileCheck(profiles map[string]Profile, id, okDetail, notRoutedNext string) HealthCheck {
	p, ok := profiles[id]
	if !ok {
		return missingProfileCheck(id)
	}
	c := HealthCheck{
		ID:        id + ".profile",
		ProfileID: id,
		Title:     p.Name,
		Routed:    p.Routed,
		Degraded:  p.Degraded,
	}
	switch {
	case !p.Routed:
		c.Status = CheckWarning
		c.Detail = "No tool that is turned on works here."
		c.Next = notRoutedNext
	case p.Degraded:
		c.Status = CheckWarning
		c.Detail = "Work runs here with less protection than asked for."
		if p.DegradeReason != "" {
			c.Detail = strings.ToUpper(p.DegradeReason[:1]) + p.DegradeReason[1:] + "."
		}
		c.Next = "Use a container for risky work, or leave it as it is for work you trust."
	default:
		c.Status = CheckOK
		c.Detail = okDetail
	}
	return c
}

func missingProfileCheck(id string) HealthCheck {
	return HealthCheck{
		ID:        id + ".missing",
		ProfileID: id,
		Status:    CheckFail,
		Title:     id,
		Detail:    "This AGEZT does not know it.",
		Next:      "Install the newest version.",
	}
}

func remoteSecretPolicyCheck(policy SecretPolicy) HealthCheck {
	c := HealthCheck{
		ID:        "remote-cloud.secret_policy",
		ProfileID: "remote-cloud-secrets",
		Title:     "Secrets and other computers",
		Status:    CheckOK,
		Detail:    policy.Detail,
	}
	if policy.Mode == "" {
		policy = ParseRemoteSecretPolicy("")
		c.Detail = policy.Detail
	}
	if !policy.Valid {
		c.Status = CheckWarning
		c.Detail = policy.Detail
		c.Next = "Set " + RemoteSecretPolicyEnv + " to deny or metadata."
	}
	return c
}

func remoteArtifactBytesPolicyCheck(raw string) HealthCheck {
	mode := strings.ToLower(strings.TrimSpace(raw))
	c := HealthCheck{
		ID:        "remote-cloud.artifact_bytes",
		ProfileID: "remote-artifacts",
		Title:     "Saved files and other computers",
		Status:    CheckOK,
	}
	switch mode {
	case "", "off", "deny":
		c.Detail = "Another AGEZT can see the names of the files saved here. Fetching them is disabled."
	case "allow", "1", "true", "yes", "on":
		c.Detail = "Fetching the files saved here is enabled for whoever has a key, up to the size limit."
	default:
		c.Status = CheckWarning
		c.Detail = RemoteArtifactBytesEnv + " has an invalid value, so nobody can fetch the files saved here."
		c.Next = "Set " + RemoteArtifactBytesEnv + " to off or allow."
	}
	return c
}

func commandProfileCheck(profiles map[string]Profile, id string, commands []string, turnOn string, lookPath func(string) (string, error)) HealthCheck {
	p, ok := profiles[id]
	if !ok {
		return missingProfileCheck(id)
	}
	backend, available := firstAvailable(commands, lookPath)
	programs := strings.Join(commands, " or ")
	c := HealthCheck{
		ID:               id + ".backend",
		ProfileID:        id,
		Status:           CheckWarning,
		Title:            p.Name,
		Routed:           p.Routed,
		Degraded:         p.Degraded,
		BackendAvailable: available,
		Backend:          backend,
	}
	switch {
	case p.Routed && !p.Degraded && available:
		c.Status = CheckOK
		c.Detail = "Commands and code can run here."
	case p.Routed && !p.Degraded && !available:
		c.Status = CheckFail
		c.Detail = "It is turned on, but the program " + programs + " was not found on this computer."
		c.Next = "Install " + programs + ", or turn this off until you have it."
	case available:
		c.Detail = "The program " + backend + " is here, but this is not turned on."
		c.Next = turnOn
	default:
		c.Detail = "It is not turned on, and the program " + programs + " was not found on this computer."
		c.Next = "Install " + programs + " first. " + turnOn
	}
	return c
}

func firstAvailable(commands []string, lookPath func(string) (string, error)) (string, bool) {
	for _, name := range commands {
		if name == "" {
			continue
		}
		if _, err := lookPath(name); err == nil {
			return name, true
		} else if !errors.Is(err, exec.ErrNotFound) {
			continue
		}
	}
	return "", false
}
