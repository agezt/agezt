// SPDX-License-Identifier: MIT

package workboard

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	tasks "github.com/agezt/agezt/kernel/modules/work/workboard"
	"strings"
)

// DispatchHost is the board's claim and link — the two verbs the dispatcher
// drives.
//
// The names are the CONTRACT's runner port's names (the board's users say
// "claim a workboard task"), and the board's module answers in them since
// W3.76s: the application asks the BOARD, not the daemon.
type DispatchHost interface {
	ClaimWorkboardTask(string, string, string, string) (tasks.Task, error)
	LinkWorkboardTask(string, string, string, string) (tasks.Task, error)
}

// Correlator mints the correlation of one operation.
//
// It is the HOST's own capability and it is not the board's: a correlation is
// the identity one operation carries, and the board never mints one. The name
// is not "NewCorrelation" — a port may not carry the name of the kernel verb
// it stands for.
type Correlator interface {
	Mint() string
}

// Agent admission and execution are supplied by the selected host; the app layer
// neither imports roster/runtime nor changes the existing background runner.
type DispatchAgent struct {
	Slug          string
	Retired       bool
	Enabled       bool
	DirectAllowed bool
	DirectError   string
	Run           func(string, tasks.Task, string, string)
}
type Dispatch struct {
	store      WatchStore
	host       DispatchHost
	correlator Correlator
	agent      func(string) (DispatchAgent, bool)
	publish    func(string, tasks.Task, string, string, string, string, string)
}

func NewDispatch(store WatchStore, host DispatchHost, correlator Correlator, agent func(string) (DispatchAgent, bool), publish func(string, tasks.Task, string, string, string, string, string)) *Dispatch {
	return &Dispatch{store: store, host: host, correlator: correlator, agent: agent, publish: publish}
}

type DispatchInput struct {
	ID     string `json:"id"`
	Agent  string `json:"agent,omitempty"`
	Reason string `json:"reason,omitempty"`
	Intent string `json:"intent,omitempty"`
}
type DispatchOutput struct {
	Accepted      bool   `json:"accepted"`
	Task          Record `json:"task"`
	Agent         string `json:"agent"`
	CorrelationID string `json:"correlation_id"`
}

func (s *Dispatch) Dispatch(_ context.Context, in DispatchInput) (DispatchOutput, error) {
	if s.store == nil {
		return DispatchOutput{}, errNoBoard
	}
	if in.ID == "" {
		return DispatchOutput{}, errors.New("workboard_dispatch requires id")
	}
	task, found := s.store.Get(in.ID)
	if !found {
		return DispatchOutput{}, fmt.Errorf("unknown workboard task: %s", in.ID)
	}
	blocked, err := s.store.BlockingDependencies(task.ID)
	if err != nil {
		return DispatchOutput{}, err
	}
	if len(blocked) > 0 {
		return DispatchOutput{}, errors.New("this task waits for others: " + dependencySummary(blocked))
	}
	agentRef := strings.TrimSpace(in.Agent)
	if agentRef == "" {
		agentRef = strings.TrimSpace(task.Assignee)
	}
	if agentRef == "" {
		return DispatchOutput{}, errors.New("nobody has this task yet: name an agent")
	}
	agent, ok := s.agent(agentRef)
	if !ok {
		return DispatchOutput{}, fmt.Errorf("unknown agent: %s", agentRef)
	}
	if agent.Retired {
		return DispatchOutput{}, fmt.Errorf("agent %s is retired — revive it first", agent.Slug)
	}
	if !agent.Enabled {
		return DispatchOutput{}, fmt.Errorf("agent %s is paused", agent.Slug)
	}
	if !agent.DirectAllowed {
		return DispatchOutput{}, errors.New(agent.DirectError)
	}
	corr := s.correlator.Mint()
	_, err = s.host.ClaimWorkboardTask(corr, task.ID, agent.Slug, corr)
	if err != nil {
		return DispatchOutput{}, err
	}
	claimed, err := s.host.LinkWorkboardTask(corr, task.ID, "run", corr)
	if err != nil {
		return DispatchOutput{}, err
	}
	reason := strings.TrimSpace(in.Reason)
	if reason == "" {
		reason = "workboard dispatch"
	}
	intent := DispatchIntent(in.Intent, claimed)
	s.publish(corr, claimed, "requested", agent.Slug, reason, "", "")
	go agent.Run(corr, claimed, intent, reason)
	return DispatchOutput{Accepted: true, Task: Project(claimed), Agent: agent.Slug, CorrelationID: corr}, nil
}
func DispatchIntent(explicit string, task tasks.Task) string {
	if explicit = strings.TrimSpace(explicit); explicit != "" {
		return explicit
	}
	var b strings.Builder
	b.WriteString(strings.TrimSpace(task.Title))
	if task.Description != "" {
		b.WriteString("\n\n" + task.Description)
	}
	if len(task.Criteria) > 0 {
		b.WriteString("\n\nYour answer is checked against these points. Show in it that each one is met:")
		for _, c := range task.Criteria {
			b.WriteString("\n- " + c.Text)
		}
	}
	b.WriteString("\n\nThis is a task of the AGEZT workboard, and it is assigned to you.\nTask ID: " + task.ID)
	if task.Priority != 0 {
		fmt.Fprintf(&b, "\nPriority: %d", task.Priority)
	}
	if task.Tenant != "" {
		b.WriteString("\nTenant: " + task.Tenant)
	}
	if len(task.Tags) > 0 {
		b.WriteString("\nTags: " + strings.Join(task.Tags, ", "))
	}
	b.WriteString("\nUse the workboard tool to comment and to link files or runs. When you cannot go on, call it with {\"op\":\"block\"} and the reason. ")
	if len(task.Criteria) > 0 {
		b.WriteString("Do not complete the task yourself: that happens when the check passes.")
	} else {
		b.WriteString("When the task is really done, call it with {\"op\":\"complete\",\"id\":\"" + task.ID + "\"}.")
	}
	return b.String()
}
func dependencySummary(states []tasks.DependencyState) string {
	parts := make([]string, 0, len(states))
	for _, st := range states {
		if st.Missing {
			parts = append(parts, st.ID+" (no longer on the board)")
			continue
		}
		parts = append(parts, fmt.Sprintf("%q (%s)", cmp.Or(st.Title, st.ID), st.Status))
	}
	return strings.Join(parts, ", ")
}
