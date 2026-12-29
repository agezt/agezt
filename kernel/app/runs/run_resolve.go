// SPDX-License-Identifier: MIT

package runs

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	approster "github.com/agezt/agezt/kernel/app/roster"
	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/executionprofile"
	"github.com/agezt/agezt/kernel/modules/runs/runctx"
)

// resolvedRun is a run after the request has been resolved against the kernel:
// the model it will use, the agent it runs as, the tools it may call, and the
// context the agent loop will read.
type resolvedRun struct {
	ctx        context.Context
	intent     string
	tenant     string
	agent      *agentapi.Profile
	model      string // the model this run will actually use
	overridden bool   // a per-run model override was given
	corr       string
	timeout    string // the raw per-run timeout, as validated
	system     string // the per-run system-prompt override, as resolved
	tools      []string
	toolsSet   bool
	maxCost    int64
	profile    string // the requested execution profile id
	warden     string // the warden profile label the run reports
	remote     bool   // the remote-agezt execution profile is in effect
	peer       string
	assure     int64
	dryRun     bool
	images     []string
}

// resolve reads the request against the kernel and prepares the run's context.
// Nothing here executes: a dry run resolves exactly the same way, so the plan
// can never drift from what would run.
func (s *RunService) resolve(ctx context.Context, in opapi.RunRequest) (*resolvedRun, error) {
	if !s.ports.Ready() {
		return nil, ErrNoKernel
	}
	if s.tenant && (len(approveCaps(in.ApproveCaps)) > 0 || truthy(in.Trust)) {
		return nil, errors.New("only the owner can approve ahead or trust web content for a tenant's run (auto_approve_caps, prompt_injection_trust)")
	}
	intent := strings.TrimSpace(in.Intent)
	if intent == "" {
		return nil, errors.New("args.intent required")
	}
	tenant := in.Tenant
	modelRaw := in.Model
	modelOverride := strings.TrimSpace(modelRaw)
	agentRaw := in.Agent
	ctx = runctx.WithAnswerWanted(ctx)
	resolved := &resolvedRun{ctx: ctx, intent: intent, tenant: tenant}
	// Run AS a named agent: the profile's soul, model and cost ceiling become
	// this run's defaults. An unknown, retired, paused or managed agent is a
	// usage error — silently running as the default identity would be worse.
	if ref := strings.TrimSpace(agentRaw); ref != "" {
		p, actx, model, err := AsAgent(ctx, s.ports.Profile, s.ports.DefaultModel, ref, modelOverride)
		if err != nil {
			return nil, err
		}
		resolved.agent, ctx, modelOverride = &p, actx, model
	}
	resolved.ctx = ctx
	resolved.model = s.ports.DefaultModel()
	if modelOverride != "" {
		resolved.model = modelOverride
	}
	resolved.overridden = modelOverride != ""

	// The correlation is minted before the vision gate so the sidecar's
	// journaled event links to this run.
	resolved.corr = s.ports.Correlation()

	imageRefs, _ := textList(in.Images)
	admission, err := s.ports.AdmitVision(ctx, resolved.corr, modelOverride, intent, imageRefs)
	if err != nil {
		return nil, err
	}
	resolved.intent = admission.Intent
	resolved.images = admission.Images
	if len(resolved.images) > 0 {
		ctx = runctx.WithImages(ctx, resolved.images)
	}
	// Route this run to the override model; the loop reads it the same way
	// the OpenAI API does.
	if strings.TrimSpace(modelRaw) != "" {
		ctx = runctx.WithModel(ctx, modelOverride)
	}

	// A per-run system-prompt override replaces the base system prompt for
	// this run only; memory/world/skill injection still layers on top.
	sysRaw := in.System
	systemOverride := strings.TrimSpace(sysRaw)
	if systemOverride == "" && resolved.agent != nil {
		// The agent's soul, standing instructions and tasks ARE its system
		// prompt.
		systemOverride = strings.TrimSpace(runctx.AgentProfileSystem(*resolved.agent))
	}
	if strings.TrimSpace(sysRaw) != "" {
		ctx = runctx.WithSystem(ctx, systemOverride)
	}
	resolved.system = systemOverride

	// A per-run wall-clock timeout bounds THIS run without a daemon-wide cap.
	timeoutRaw := strings.TrimSpace(in.Timeout)
	if timeoutRaw != "" {
		d, perr := time.ParseDuration(timeoutRaw)
		if perr != nil || d <= 0 {
			return nil, fmt.Errorf("invalid timeout %q (want a positive Go duration like 30s, 2m)", timeoutRaw)
		}
		ctx = runctx.WithRunTimeout(ctx, d)
	}
	resolved.timeout = timeoutRaw

	// A "tools" arg (present, possibly empty) scopes THIS run to the named
	// tools only — an empty list means no tools at all. Absent means
	// unrestricted.
	toolsAllow, toolsSet := textList(in.Tools)
	if toolsSet {
		ctx = runctx.WithTools(ctx, toolsAllow)
	}
	resolved.tools, resolved.toolsSet = toolsAllow, toolsSet

	// A per-run cost cap bounds THIS run's cumulative provider spend. A
	// malformed value is a usage error; a non-positive value is uncapped.
	maxCost := int64(in.MaxCost.Number())
	if maxCost <= 0 && resolved.agent != nil {
		maxCost = resolved.agent.MaxCostMc
	}
	if maxCost > 0 {
		ctx = runctx.WithMaxCost(ctx, maxCost)
	}
	resolved.maxCost = maxCost

	// The per-run execution profile selects the requested warden profile for
	// shell/code_exec. Conditional profiles are only accepted when the active
	// backend can satisfy them.
	execProfile := strings.TrimSpace(in.ExecProfile)
	// No explicit profile? Fall back to the assigned agent's default isolation
	// surface, so an agent configured to run sandboxed does so on direct runs
	// too — an explicit arg still wins.
	if execProfile == "" && resolved.agent != nil {
		execProfile = strings.TrimSpace(resolved.agent.ExecutionProfile)
	}
	resolved.profile = execProfile
	ctx, label, remote, err := applyExecutionProfile(ctx, s.ports, execProfile)
	if err != nil {
		return nil, err
	}
	resolved.ctx, resolved.warden, resolved.remote = ctx, label, remote

	remotePeer := strings.TrimSpace(in.RemotePeer)
	if remotePeer != "" && !remote {
		return nil, errors.New(`remote_peer requires execution_profile "remote-agezt"`)
	}
	resolved.peer = remotePeer

	// A session-scoped auto-approve grant lets the loop approve the named
	// capabilities without prompting. It never overrides a hard-deny.
	if caps := approveCaps(in.ApproveCaps); len(caps) > 0 {
		ctx = runctx.WithAutoApproveCapabilities(ctx, caps)
	}
	// A session-scoped "trust this run's content" grant downgrades the
	// prompt-injection guard from blocking to warn FOR THIS RUN.
	if truthy(in.Trust) {
		ctx = runctx.WithTrustedObservations(ctx)
	}
	resolved.ctx = ctx

	// An assured run executes, verifies completion and retries with the gap
	// fed back, up to that many attempts.
	resolved.assure = int64(in.Assure.Number())

	// A dry run resolves what the run WOULD do without executing it. A
	// mistyped dry_run is rejected rather than silently executing the run.
	resolved.dryRun = in.DryRun
	if in.DryRun {
		return resolved, nil
	}
	if remote && resolved.assure > 0 {
		return nil, errors.New(`execution profile "remote-agezt" cannot combine with assure yet; delegate once or run assurance on the peer`)
	}
	return resolved, nil
}

// applyExecutionProfile resolves the requested execution profile: it checks the
// policy, the backend's availability and the tools the profile needs, and
// returns the label the run reports.
func applyExecutionProfile(ctx context.Context, ports RunPorts, execProfile string) (context.Context, string, bool, error) {
	if execProfile == "" {
		return ctx, "", false, nil
	}
	if ok, reason := executionprofile.PolicyFromEnv().Allows(execProfile); !ok {
		return ctx, "", false, fmt.Errorf("execution profile %q is blocked by policy: %s", execProfile, reason)
	}
	switch {
	case strings.EqualFold(execProfile, executionprofile.IDSSH):
		sshCfg := executionprofile.SSHConfigFromEnv()
		if !sshCfg.Active() {
			return ctx, "", false, errors.New(`execution profile "ssh" requires an active SSH backend (set AGEZT_EXEC_SSH=1 and AGEZT_EXEC_SSH_TARGET=user@host)`)
		}
		return executionprofile.WithSSHOverride(ctx, sshCfg), "ssh", false, nil
	case strings.EqualFold(execProfile, executionprofile.IDK8s):
		k8sCfg := executionprofile.K8sConfigFromEnv()
		if !k8sCfg.Active() {
			return ctx, "", false, errors.New(`execution profile "k8s" requires an active Kubernetes backend (set AGEZT_EXEC_K8S=1 and AGEZT_EXEC_K8S_POD=<pod>; optional AGEZT_EXEC_K8S_NAMESPACE/CONTEXT/CONTAINER/WORKDIR)`)
		}
		if err := requireShellTool(ports, "k8s"); err != nil {
			return ctx, "", false, err
		}
		return executionprofile.WithK8sOverride(ctx, k8sCfg), "k8s", false, nil
	case strings.EqualFold(execProfile, executionprofile.IDModal):
		modalCfg := executionprofile.ModalConfigFromEnv()
		if !modalCfg.Active() {
			return ctx, "", false, errors.New(`execution profile "modal" requires an active Modal backend (set AGEZT_EXEC_MODAL=1; optional AGEZT_EXEC_MODAL_REF or AGEZT_EXEC_MODAL_IMAGE)`)
		}
		if err := requireShellTool(ports, "modal"); err != nil {
			return ctx, "", false, err
		}
		return executionprofile.WithModalOverride(ctx, modalCfg), "modal", false, nil
	case strings.EqualFold(execProfile, executionprofile.IDDaytona):
		daytonaCfg := executionprofile.DaytonaConfigFromEnv()
		if !daytonaCfg.Active() {
			return ctx, "", false, errors.New(`execution profile "daytona" requires an active Daytona backend (set AGEZT_EXEC_DAYTONA=1 and AGEZT_EXEC_DAYTONA_SANDBOX=<id-or-name>)`)
		}
		if err := requireShellTool(ports, "daytona"); err != nil {
			return ctx, "", false, err
		}
		return executionprofile.WithDaytonaOverride(ctx, daytonaCfg), "daytona", false, nil
	case strings.EqualFold(execProfile, executionprofile.IDRemoteAgezt):
		if !ports.HasTool("remote_run") {
			return ctx, "", false, errors.New(`execution profile "remote-agezt" requires configured AGEZT peers (set AGEZT_PEERS=name=https://host|token so the remote_run tool is registered)`)
		}
		return ctx, "remote-agezt", true, nil
	}
	ctx, label, err := WardenProfile(ctx, ports.ExecProfile(), execProfile)
	if err != nil {
		return ctx, "", false, err
	}
	return ctx, label, false, nil
}

// requireShellTool refuses an execution profile whose backend needs the shell
// or code_exec tool when neither is registered.
func requireShellTool(ports RunPorts, profile string) error {
	if !ports.HasTool("shell") {
		if !ports.HasTool("code_exec") {
			return fmt.Errorf("execution profile %q requires the shell or code_exec tool to be registered", profile)
		}
	}
	return nil
}

// AsAgent binds a run to a named agent, for every way in from outside: the profile's soul,
// tools, trust ceiling and memory. It returns the model that the run asks for: the given
// one, or the agent's own, or "" for the default. An unknown, retired, paused or managed
// agent is an error; running as somebody else instead would be worse.
func AsAgent(ctx context.Context, lookup func(string) (agentapi.Profile, bool), defaultModel func() string, ref, model string) (agentapi.Profile, context.Context, string, error) {
	fail := func(err error) (agentapi.Profile, context.Context, string, error) {
		return agentapi.Profile{}, ctx, "", err
	}
	p, found := lookup(ref)
	switch {
	case !found:
		return fail(errors.New("unknown agent: " + ref))
	case p.Retired:
		return fail(fmt.Errorf("agent %s is retired — revive it first (agt agent revive %s)", p.Slug, p.Slug))
	case !p.Enabled:
		return fail(fmt.Errorf("agent %s is paused (agt agent resume %s)", p.Slug, p.Slug))
	case !p.AllowsDirectCall():
		return fail(errors.New(approster.ManagedDirectCallError(p, "called")))
	}
	ctx = runctx.WithAgentProfile(ctx, p)
	if model == "" {
		model = strings.TrimSpace(p.Model)
	}
	// The fallback chain is rebuilt around the resolved primary: an explicit model, or the
	// daemon default when the profile names none, still takes the front slot.
	if len(p.Fallbacks) > 0 {
		primary := model
		if primary == "" {
			primary = defaultModel()
		}
		ctx = runctx.WithModelChain(ctx, approster.AgentModelChain(primary, p.Fallbacks))
	}
	return p, ctx, model, nil
}
