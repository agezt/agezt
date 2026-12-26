package controlplane

// Provenance: SPDX-License-Identifier: MIT Workboard dispatch Server methods
//             (runWorkboardDispatch, applyWardenExecutionProfile). Extracted from
//             workboard_dispatch.go during Day 211 god-file refactor (#70). Public
//             API unchanged.

import (
	"context"
	"fmt"
	"strings"

	appruns "github.com/agezt/agezt/kernel/app/runs"
	appworkboard "github.com/agezt/agezt/kernel/app/workboard"
	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/workboardapi"
	"github.com/agezt/agezt/kernel/executionprofile"
)

// The native bridge binds the actual profile/context APIs; business seat,
// retry settlement and proof/review orchestration live in app/workboard.
func (s *Server) runWorkboardDispatch(corr string, p agentapi.Profile, task workboardapi.Task, intent, reason string) {
	_, _ = s.workboardExecution(p).Run(context.Background(), workboardExecutionInput(corr, p, task, intent, reason))
}

// CloseWorkboardRun closes the board task of a dispatched run that a stop of the daemon
// cut off, once the run has gone on and ended, or cannot go on.
func (s *Server) CloseWorkboardRun(corr, taskID, intent, answer string, runErr error) {
	store := s.workboardPorts().TaskIndex
	if store == nil {
		return
	}
	task, ok := store.Get(taskID)
	if !ok || task.Claim == nil {
		return
	}
	p, ok := s.rosterPorts().Get(task.Claim.Agent)
	if !ok {
		p = agentapi.Profile{Slug: task.Claim.Agent}
	}
	if intent == "" {
		intent = appworkboard.DispatchIntent("", task)
	}
	_, _ = s.workboardExecution(p).Settle(context.Background(), workboardExecutionInput(corr, p, task, intent, "resumed after a restart"), answer, runErr)
}

func workboardExecutionInput(corr string, p agentapi.Profile, task workboardapi.Task, intent, reason string) appworkboard.ExecutionInput {
	return appworkboard.ExecutionInput{CorrelationID: corr, Agent: appworkboard.ExecutionAgent{Slug: p.Slug, ExecutionProfile: p.ExecutionProfile}, Task: task, Intent: intent, Reason: reason}
}

func (s *Server) workboardExecution(p agentapi.Profile) *appworkboard.Execution {
	ports := s.workboardPorts()
	return appworkboard.NewExecution(ports.Execution, ports.SeatIndex, ports.TaskIndex, workboardExecutionContext{s: s, profile: p},
		func(ctx context.Context, corr, intent string) (string, error) {
			if p.RetryPolicy != nil && p.RetryPolicy.MaxAttempts > 1 {
				return s.runPorts().Launch(ctx, corr, intent, p.RetryPolicy)
			}
			return s.runPorts().Launch(ctx, corr, intent, nil)
		}, func(corr string, task workboardapi.Task, phase, agent, reason, answer, errText string) {
			publishWorkboardDispatch(s.scoped(), corr, task, phase, agent, reason, answer, errText)
		}).WithOwed(ports.RunOwed)
}

type workboardExecutionContext struct {
	s       *Server
	profile agentapi.Profile
}

func (b workboardExecutionContext) Agent(ctx context.Context, reason, taskID string) context.Context {
	return appruns.Decorate(ctx, b.profile, agentapi.WakeContext{Source: "workboard", Reason: reason, TriggerSubject: "workboard." + taskID}, b.profile.MaxCostMc)
}
func (b workboardExecutionContext) Models(ctx context.Context, chain []string) context.Context {
	return appruns.DecorateModels(ctx, chain)
}
func (b workboardExecutionContext) Tools(ctx context.Context, tools []string) context.Context {
	return appruns.DecorateTools(ctx, tools)
}
func (b workboardExecutionContext) Isolation(ctx context.Context, id string) (context.Context, string, error) {
	return b.s.applyWardenExecutionProfile(ctx, id)
}

// applyWardenExecutionProfile resolves a warden-family execution profile id
// (local|warden|container) and layers its sandbox override onto ctx, returning
// the effective label. The resolution itself belongs to the application layer
// (app/runs.WardenProfile), so the dispatched seat path and the direct run
// path cannot drift apart. Remote backends (ssh/k8s/modal/daytona/
// remote-agezt) are handled only by the direct run path and are rejected
// here; the list of those backends is the executionprofile package's, so a
// new one cannot be forgotten here.
func (s *Server) applyWardenExecutionProfile(ctx context.Context, id string) (context.Context, string, error) {
	id = strings.TrimSpace(id)
	if id == "" {
		return ctx, "", nil
	}
	if ok, reason := executionprofile.PolicyFromEnv().Allows(id); !ok {
		return ctx, "", fmt.Errorf("blocked by policy: %s", reason)
	}
	if executionprofile.IsRemoteBackend(id) {
		return ctx, "", fmt.Errorf("seat isolation %q is only available on direct runs, not workboard dispatch", id)
	}
	return appruns.WardenProfile(ctx, s.scoped().ExecProfilePorts, id)
}
