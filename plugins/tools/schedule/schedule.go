// SPDX-License-Identifier: MIT

package schedule

// Provenance: Schedule tool: types + lifecycle + Definition + Invoke + view/ok
//             helpers. Code extracted from schedule.go during the Day-100 god-file
//             split. Public API unchanged.

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"time"

	"encoding/json"

	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/cadenceapi"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/edict"
)

// Tool implements toolapi.Tool. Created unbound via New(); Bind wires the store.
type Tool struct {
	mu          sync.RWMutex
	store       cadenceapi.Store
	now         func() time.Time
	agentLookup func(string) (agentapi.Profile, bool)
}

// New returns an unbound schedule tool (no store until Bind).
func New() *Tool { return &Tool{now: time.Now} }

// Bind wires the live cadence store. Called once after the kernel opens. The
// store arrives as the contract's port: the tool is a plugin, so it may not
// name the module that holds the implementation.
func (t *Tool) Bind(s cadenceapi.Store) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if s != nil {
		t.store = s
	}
}

func (t *Tool) BindAgentLookup(lookup func(string) (agentapi.Profile, bool)) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.agentLookup = lookup
}

func (t *Tool) current() (cadenceapi.Store, func() time.Time, func(string) (agentapi.Profile, bool)) {
	t.mu.RLock()
	defer t.mu.RUnlock()
	now := t.now
	if now == nil {
		now = time.Now
	}
	return t.store, now, t.agentLookup
}

// Definition implements toolapi.Tool.
func (t *Tool) Definition() toolapi.ToolDef {
	systemTaskEnum, _ := json.Marshal(cadenceapi.SystemTasks())
	return toolapi.ToolDef{
		Name:       "schedule",
		Capability: toolapi.ToolCapability{Name: string(edict.CapSchedule)},
		Description: "Schedule future work: run your own task later or repeatedly, or fire a workflow, a system task, or a " +
			"registered tool. Use typed targets for those instead of embedding execution instructions in the intent.",
		Effect: toolapi.ToolEffect{
			Class: toolapi.EffectReversible,
			PredictedEffects: []string{
				"create, list, or remove future scheduled jobs",
				"created schedules will launch typed cron jobs later until removed",
			},
			AffectedResources: []string{"cadence schedule store"},
			RollbackNotes:     "Created schedules can be removed by id with op=remove or via the operator schedule UI/CLI.",
			Confidence:        0.9,
		},
		InputSchema: json.RawMessage(fmt.Sprintf(`{
  "type": "object",
  "required": ["op"],
  "properties": {
    "op":       {"type":"string", "enum":["in","every","daily","continuous","list","remove"], "description":"in=once after a delay; every=at an interval; daily=at a time of day; continuous=again after each run ends, forever."},
    "intent":   {"type":"string", "description":"The task to run; for the other targets only a label."},
    "target":   {"type":"string", "enum":["agent","intent","workflow","system_task","tool"], "description":"What it fires. Default: your own task (agent = intent)."},
    "workflow": {"type":"string", "description":"target=workflow: name or id."},
    "system_task": {"type":"string", "enum":%s},
    "tool":     {"type":"string", "description":"target=tool: its name."},
    "payload":  {"description":"JSON input for a workflow or tool."},
    "delay":    {"type":"string", "description":"in: \"30m\", \"2h\"."},
    "interval": {"type":"string", "description":"every: \"15m\", \"1h\"."},
    "cooldown": {"type":"string", "description":"continuous: the pause between runs, \"30s\", \"5m\"."},
    "at":       {"type":"string", "description":"daily: \"HH:MM\", 24h, local time."},
    "days":     {"type":"string", "description":"daily: \"mon-fri\", \"weekends\". Default every day."},
    "model":    {"type":"string", "description":"Model for the scheduled run, if not the default."},
    "assure":   {"type":"integer", "description":"For a task that must get done: each firing checks that it was, and retries what is missing up to this many attempts."},
    "id":       {"type":"string", "description":"remove: the schedule."}
  }
}`, string(systemTaskEnum))),
	}
}

type input struct {
	Op       string `json:"op"`
	Intent   string `json:"intent"`
	Delay    string `json:"delay"`
	Interval string `json:"interval"`
	Cooldown string `json:"cooldown"`
	At       string `json:"at"`
	Days     string `json:"days"`
	Model    string `json:"model"`
	ID       string `json:"id"`
	Assure   int    `json:"assure"`
	Target   string `json:"target"`
	Workflow string `json:"workflow"`
	System   string `json:"system_task"`
	Tool     string `json:"tool"`
	Payload  any    `json:"payload"`
}

const source = "agent" // marks schedules the agent created, for operator visibility

// applyAssure stamps a do-it-for-sure budget onto a freshly created entry, so
// each firing runs-verifies-retries up to n attempts (M654). Best-effort: a
// SetAssure failure leaves the entry a single-pass schedule (no worse than
// assure being unset). Returns the entry with Assure reflected for display.
func applyAssure(st cadenceapi.Store, e cadenceapi.Entry, n int) cadenceapi.Entry {
	if n > 0 {
		if _, err := st.SetAssure(e.ID, n); err == nil {
			e.Assure = n
		}
	}
	return e
}

func applyActingAgent(ctx context.Context, st cadenceapi.Store, e cadenceapi.Entry) cadenceapi.Entry {
	if slug := toolapi.AgentFromContext(ctx); slug != "" {
		if _, err := st.SetAgent(e.ID, slug); err == nil {
			e.Agent = slug
		}
	}
	return e
}

// applyReplyTo sends the schedule's answers back to the chat it was made in.
func applyReplyTo(ctx context.Context, st cadenceapi.Store, e cadenceapi.Entry) cadenceapi.Entry {
	if to, ok := toolapi.ConversationFromContext(ctx); ok {
		if _, err := st.SetReplyTo(e.ID, to); err == nil {
			e.ReplyTo = &to
		}
	}
	return e
}

func scheduleBindsActingAgent(in input) bool {
	target := strings.TrimSpace(in.Target)
	if target == "" {
		return strings.TrimSpace(in.Workflow) == "" && strings.TrimSpace(in.System) == "" && strings.TrimSpace(in.Tool) == ""
	}
	return target == "agent" || target == cadenceapi.TargetIntent || target == cadenceapi.TargetWorkflow || target == cadenceapi.TargetTool
}

func validateActingAgentSchedule(ctx context.Context, in input, lookup func(string) (agentapi.Profile, bool)) toolapi.Result {
	if lookup == nil || !scheduleBindsActingAgent(in) {
		return toolapi.Result{}
	}
	slug := strings.TrimSpace(toolapi.AgentFromContext(ctx))
	if slug == "" {
		return toolapi.Result{}
	}
	p, ok := lookup(slug)
	if !ok {
		return errResult("acting agent " + slug + " is not in the roster")
	}
	if p.Retired {
		return errResult("agent " + p.Slug + " is retired and cannot schedule a direct wake")
	}
	if !p.Enabled {
		return errResult("agent " + p.Slug + " is paused and cannot schedule a direct wake")
	}
	if !p.AllowsDirectCall() {
		return errResult(managedSubAgentScheduleHint(p))
	}
	return toolapi.Result{}
}

func managedSubAgentScheduleHint(p agentapi.Profile) string {
	manager := p.ManagedBy()
	hint := "route the work through its parent/owner agent"
	if manager != "" {
		hint = "wake " + manager + " or delegate through it"
	}
	return "agent " + p.Slug + " is a managed sub-agent and cannot create independently firing schedules; " + hint
}

func scheduleTarget(in input) string {
	target := strings.TrimSpace(in.Target)
	if target == "" {
		switch {
		case strings.TrimSpace(in.Workflow) != "":
			target = cadenceapi.TargetWorkflow
		case strings.TrimSpace(in.System) != "":
			target = cadenceapi.TargetSystemTask
		case strings.TrimSpace(in.Tool) != "":
			target = cadenceapi.TargetTool
		default:
			target = cadenceapi.TargetIntent
		}
	}
	if target == "agent" {
		return cadenceapi.TargetIntent
	}
	return target
}
