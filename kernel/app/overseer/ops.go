// SPDX-License-Identifier: MIT

package overseer

// Bulk + wake + search + repair operations on the kernelSource:
// BulkSetEnabled + BulkSetRetired + BulkDelete + WakeAgent + SearchAgents
// + RepairAgent + RollbackRouting + ApplyRoutingChain +
// managedSubAgentRepairHint. Carved out of kernelsource.go during the
// Day 174 god-file split so the main file can stay focused on the
// struct + lifecycle + simple wrappers + Edit/Clone/Get/Create/Delete.
// Public API unchanged.

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/boardapi"
	"github.com/agezt/agezt/kernel/contract/overseerapi"
	"github.com/agezt/agezt/kernel/modules/board/board"
	"github.com/agezt/agezt/kernel/modules/runs/runctx"
)

func (s *kernelSource) BulkSetEnabled(slugs []string, enabled bool) []overseerapi.BulkResult {
	results := make([]overseerapi.BulkResult, 0, len(slugs))
	for _, slug := range slugs {
		_, err := s.ports.EnableAgent(slug, enabled)
		r := overseerapi.BulkResult{Slug: slug, Success: err == nil}
		if err != nil {
			r.Error = err.Error()
		}
		results = append(results, r)
	}
	return results
}

func (s *kernelSource) BulkSetRetired(slugs []string, retired bool, reason string) []overseerapi.BulkResult {
	results := make([]overseerapi.BulkResult, 0, len(slugs))
	r := strings.TrimSpace(reason)
	for _, slug := range slugs {
		var err error
		if r == "" {
			_, err = s.ports.RetireAgent(slug, retired, "")
		} else {
			_, err = s.ports.RetireAgent(slug, retired, r)
		}
		res := overseerapi.BulkResult{Slug: slug, Success: err == nil}
		if err != nil {
			res.Error = err.Error()
		}
		results = append(results, res)
	}
	return results
}

func (s *kernelSource) BulkDelete(slugs []string) []overseerapi.BulkResult {
	results := make([]overseerapi.BulkResult, 0, len(slugs))
	if s.fleetLock {
		for _, slug := range slugs {
			results = append(results, overseerapi.BulkResult{Slug: slug, Error: "fleet is locked (AGEZT_OVERSEER_FLEET_LOCK)"})
		}
		return results
	}
	for _, slug := range slugs {
		_, err := s.ports.DeleteProfile(slug)
		r := overseerapi.BulkResult{Slug: slug, Success: err == nil}
		if err != nil {
			r.Error = err.Error()
		}
		results = append(results, r)
	}
	return results
}

// WakeAgent explicitly wakes a named agent now, asynchronously, with an
// intent or reason. Validates the agent is enabled and allows direct calls
// before creating the run correlation.
func (s *kernelSource) WakeAgent(ref, intent, reason string) (string, error) {
	p, ok := s.ports.Profile(ref)
	if !ok {
		return "", fmt.Errorf("unknown agent: %s", ref)
	}
	if p.Retired {
		return "", fmt.Errorf("agent %s is retired — revive it first", p.Slug)
	}
	if !p.Enabled {
		return "", fmt.Errorf("agent %s is paused", p.Slug)
	}
	if !p.AllowsDirectCall() {
		return "", fmt.Errorf("agent %s is a managed sub-agent and cannot be called directly", p.Slug)
	}
	if strings.TrimSpace(intent) == "" && strings.TrimSpace(reason) == "" {
		return "", fmt.Errorf("wake requires an intent or reason")
	}
	if strings.TrimSpace(intent) == "" {
		intent = "wake: " + strings.TrimSpace(reason)
	}
	corr := s.ports.NewCorrelationID()
	ctx := runctx.WithAgentProfile(context.Background(), p)
	if p.MaxCostMc > 0 {
		ctx = runctx.WithMaxCost(ctx, p.MaxCostMc)
	}
	go func() {
		_, _ = s.ports.Launch(ctx, corr, strings.TrimSpace(intent), nil)
	}()
	return corr, nil
}

func (s *kernelSource) SearchAgents(filter overseerapi.SearchFilter) []agentapi.Profile {
	all := s.ports.Profiles()
	if len(all) == 0 {
		return nil
	}
	limit := filter.Limit
	if limit <= 0 {
		limit = 100
	}
	out := make([]agentapi.Profile, 0, min(len(all), limit))
	query := strings.ToLower(strings.TrimSpace(filter.Query))
	state := strings.ToLower(strings.TrimSpace(filter.State))
	model := strings.ToLower(strings.TrimSpace(filter.Model))
	taskType := strings.ToLower(strings.TrimSpace(filter.TaskType))
	toolAllowed := strings.ToLower(strings.TrimSpace(filter.ToolAllowed))

	for _, p := range all {
		if len(out) >= limit {
			break
		}
		// State filter
		switch state {
		case "enabled":
			if p.Retired || !p.Enabled {
				continue
			}
		case "paused":
			if p.Retired || p.Enabled {
				continue
			}
		case "retired":
			if !p.Retired {
				continue
			}
		}
		// Model filter
		if model != "" && strings.ToLower(strings.TrimSpace(p.Model)) != model {
			continue
		}
		// Task type filter
		if taskType != "" && strings.ToLower(strings.TrimSpace(p.TaskType)) != taskType {
			continue
		}
		// System filter
		if filter.System != nil && p.System != *filter.System {
			continue
		}
		// Owner filter
		if filter.HasOwner != nil {
			has := strings.TrimSpace(p.OwnerAgent) != ""
			if has != *filter.HasOwner {
				continue
			}
		}
		// Parent filter
		if filter.HasParent != nil {
			has := strings.TrimSpace(p.ParentAgent) != ""
			if has != *filter.HasParent {
				continue
			}
		}
		// Tool allowed filter
		if toolAllowed != "" {
			found := false
			for _, t := range p.ToolAllow {
				if strings.EqualFold(strings.TrimSpace(t), toolAllowed) {
					found = true
					break
				}
			}
			if !found {
				continue
			}
		}
		// Query substring match on slug, name, description
		if query != "" {
			src := strings.ToLower(p.Slug + " " + p.Name + " " + p.Description)
			if !strings.Contains(src, query) {
				continue
			}
		}
		out = append(out, p)
	}
	return out
}

func (s *kernelSource) RepairAgent(ref, reason string) (agentapi.RepairResult, error) {
	return s.RepairAgentAs(s.ports.NewCorrelationID(), ref, reason)
}

// RepairAgentAs is RepairAgent under an id that the caller has already told somebody, so
// that who looks it up finds the run.
func (s *kernelSource) RepairAgentAs(corr, ref, reason string) (agentapi.RepairResult, error) {
	p, ok := s.ports.Profile(ref)
	if !ok {
		return agentapi.RepairResult{}, fmt.Errorf("unknown agent: %s", ref)
	}
	if p.Retired {
		return agentapi.RepairResult{}, fmt.Errorf("agent %s is retired — revive it first", p.Slug)
	}
	if !p.Enabled {
		return agentapi.RepairResult{}, fmt.Errorf("agent %s is paused", p.Slug)
	}
	if !p.AllowsDirectCall() {
		return agentapi.RepairResult{}, errors.New(managedSubAgentRepairHint(p))
	}
	cut := time.Now().Add(-30 * 24 * time.Hour).UnixMilli()
	report := s.ports.FleetScan(cut)
	taskType := repairTaskType(p, report)
	brief := buildRepairBrief(p, report, reason, s.taskModelChain(taskType))
	ctx := runctx.WithAgentProfile(context.Background(), p)
	if p.MaxCostMc > 0 {
		ctx = runctx.WithMaxCost(ctx, p.MaxCostMc)
	}
	var answer string
	var err error
	// The policy is carried only when it really retries: the run port's own
	// choice is between a plain run and a retrying one, and the CALLER's
	// choice is between carrying the policy and leaving it behind.
	var retry *agentapi.RetryPolicy
	if p.RetryPolicy != nil && p.RetryPolicy.MaxAttempts > 1 {
		retry = p.RetryPolicy
	}
	answer, err = s.ports.Launch(ctx, corr, brief, retry)
	if err != nil {
		return agentapi.RepairResult{}, err
	}
	var applied []string
	var routingTaskType string
	var routingTaskModelChain []string
	var previousRoutingTaskModelChain []string
	if prop := parseRepairProposal(answer); prop != nil {
		if len(prop.TaskModelChain) > 0 && repairProposalTaskType(p, prop) == "" {
			return agentapi.RepairResult{}, fmt.Errorf("repair proposal included task_model_chain without a task_type or existing agent task type")
		}
		_, _, uerr := s.ports.EditProfile(p.Slug, func(dst *agentapi.Profile) {
			applied = applyRepairProposal(dst, prop)
		})
		if uerr != nil {
			return agentapi.RepairResult{}, uerr
		}
		if len(prop.TaskModelChain) > 0 {
			routingTaskType = repairProposalTaskType(p, prop)
			previousRoutingTaskModelChain = s.taskModelChain(routingTaskType)
			if err := s.setTaskModelChain(routingTaskType, prop.TaskModelChain); err != nil {
				return agentapi.RepairResult{}, err
			}
			routingTaskModelChain = append([]string(nil), prop.TaskModelChain...)
			applied = append(applied, "task_model_chain")
		}
	}
	return agentapi.RepairResult{
		Agent:                         p.Slug,
		Correlation:                   corr,
		Applied:                       applied,
		RoutingTaskType:               routingTaskType,
		RoutingTaskModelChain:         routingTaskModelChain,
		PreviousRoutingTaskModelChain: previousRoutingTaskModelChain,
		Answer:                        clip(answer, 1200),
	}, nil
}

func (s *kernelSource) RollbackRouting(ref, taskType string, targetChain []string, reason string) (agentapi.RepairResult, error) {
	return s.ApplyRoutingChain(ref, taskType, targetChain, reason)
}

func (s *kernelSource) ApplyRoutingChain(ref, taskType string, targetChain []string, reason string) (agentapi.RepairResult, error) {
	p, ok := s.ports.Profile(ref)
	if !ok {
		return agentapi.RepairResult{}, fmt.Errorf("unknown agent: %s", ref)
	}
	if p.Retired {
		return agentapi.RepairResult{}, fmt.Errorf("agent %s is retired — revive it first", p.Slug)
	}
	if !p.Enabled {
		return agentapi.RepairResult{}, fmt.Errorf("agent %s is paused", p.Slug)
	}
	if !p.AllowsDirectCall() {
		return agentapi.RepairResult{}, errors.New(managedSubAgentRepairHint(p))
	}
	taskType = strings.TrimSpace(taskType)
	if taskType == "" {
		return agentapi.RepairResult{}, fmt.Errorf("routing chain update requires a task type")
	}
	currentChain := s.taskModelChain(taskType)
	if len(currentChain) == 0 {
		return agentapi.RepairResult{}, fmt.Errorf("routing chain update found no current chain for task type %s", taskType)
	}
	targetChain = sanitizeTaskModelChain(targetChain)
	if len(targetChain) == 0 {
		return agentapi.RepairResult{}, fmt.Errorf("routing chain update target chain for %s is empty", taskType)
	}
	if strings.EqualFold(strings.Join(currentChain, "\n"), strings.Join(targetChain, "\n")) {
		return agentapi.RepairResult{}, fmt.Errorf("routing target for %s already matches the current chain", taskType)
	}
	if err := s.setTaskModelChain(taskType, targetChain); err != nil {
		return agentapi.RepairResult{}, err
	}
	text := "set " + taskType + " chain to " + strings.Join(targetChain, " → ")
	if reason = strings.TrimSpace(reason); reason != "" {
		text += " (" + clip(reason, 220) + ")"
	}
	return agentapi.RepairResult{
		Agent:                         p.Slug,
		Applied:                       []string{"task_model_chain"},
		RoutingTaskType:               taskType,
		RoutingTaskModelChain:         append([]string(nil), targetChain...),
		PreviousRoutingTaskModelChain: append([]string(nil), currentChain...),
		Answer:                        text,
	}, nil
}

func managedSubAgentRepairHint(p agentapi.Profile) string {
	manager := p.ManagedBy()
	hint := "route repair through its parent/owner agent"
	if manager != "" {
		hint = "request repair through " + manager
	}
	return "agent " + p.Slug + " is a managed sub-agent and cannot be repaired directly; " + hint
}

// OpenHelp opens the board fresh and returns its open help requests. A failure
// to open (no board yet) yields an empty list rather than an error — the
// overseer should still report on everything else.
func (s *kernelSource) OpenHelp(limit int) []boardapi.Message {
	st, err := board.Open(s.boardDir)
	if err != nil {
		return nil
	}
	return st.OpenHelp(limit)
}
