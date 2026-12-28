// SPDX-License-Identifier: MIT

package overseertool

// Provenance: Overseer tool: Definition (the toolapi.Tool contract) + input struct
//             (the payload shape). The Invoke dispatcher lives in tool.go; helpers
//             (parseProfile, agentView, okJSON, ...) live in tool_helpers.go.
//             Day-211 god-file split. Public API unchanged.

import (
	"encoding/json"

	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/edict"
)

// Definition implements toolapi.Tool.
func (t *Tool) Definition() toolapi.ToolDef {
	return toolapi.ToolDef{
		Name:       "overseer",
		Brief:      "the agents themselves: list, find, create, pause, change one (its model, its daily limit), stop or resume all runs",
		Capability: toolapi.ToolCapability{Name: string(edict.CapOversee)},
		Description: "Watch over the whole system and step in. Look: status (halted?, active runs, agents, open help), agents, " +
			"runs (the ids you can cancel), help (requests waiting for an answer), get (one agent's profile), search, " +
			"chains (which models serve which tasks). Step in: cancel stops one run; halt stops ALL runs and blocks new " +
			"ones until resume; pause/unpause; retire puts an agent in the graveyard (see impact first), revive brings it " +
			"back, delete is for good. Change: edit, create, clone (a copy with overrides), wake (start an agent in the " +
			"background), repair (a self-repair run AS that agent, its closing profile proposal applied), reorder_chain " +
			"(put a failing model last). Every action is journaled.",
		InputSchema: json.RawMessage(`{
  "type": "object",
  "required": ["op"],
  "properties": {
    "op":     {"type":"string", "enum":["status","agents","runs","help","cancel","halt","resume","pause","unpause","retire","revive","impact","edit","create","delete","get","clone","search","bulk_pause","bulk_unpause","bulk_retire","bulk_revive","bulk_delete","wake","repair","chains","reorder_chain"]},
    "agent":  {"type":"string", "description":"The target agent's slug or id."},
    "run":    {"type":"string", "description":"cancel: the run's id, from runs."},
    "source": {"type":"string", "description":"clone: slug or id of the agent to copy."},
    "reason": {"type":"string", "description":"Why; it is journaled, and is the brief of a repair or wake."},
    "task_type":{"type":"string", "description":"reorder_chain: a key of chains."},
    "models": {"type":"array", "items":{"type":"string"}, "description":"reorder_chain: every model of the chain, in the new order."},
    "limit":  {"type":"integer", "description":"help: default 20."},
    "profile":{"type":"object", "description":"edit/create/clone: the fields to set; the others stay. slug (needed for create/clone), name, soul, model, fallbacks (array), task_type, max_cost_mc and max_daily_mc (1000000000 is one dollar), memory_scope, workdir, description, tool_allow, tool_deny, trust_ceiling, retry_policy, health_policy, self_repair, noise_policy, config_overrides."},
    "filter":{"type":"object", "description":"For op=search, all optional: query (in slug/name/description), state (enabled|paused|retired), model, task_type, system, has_owner, has_parent (bool), tool_allowed, limit (default 100). Empty: every agent not retired."},
    "intent": {"type":"string", "description":"wake: what to do (default: reason)."},
    "agents": {"type":"array", "items":{"type":"string"}, "description":"bulk_*: the agents' slugs."}
  }
}`),
		Effect: toolapi.ToolEffect{
			Class: toolapi.EffectCompensable,
			PredictedEffects: []string{
				"Read fleet health, active runs, help requests, and agent profiles.",
				"Cancel or halt runs and create, edit, pause, retire, or revive agents for mutating operations.",
			},
			AffectedResources: []string{"active run controls", "global halt switch", "agent roster", "open help queue"},
			RollbackNotes:     "Resume halted runs acceptance, unpause/revive agents, or edit profiles back; cancelled in-flight work cannot be resumed and must be rerun.",
			Confidence:        0.75,
		},
	}
}

type input struct {
	Op      string          `json:"op"`
	Agent   string          `json:"agent"`
	Run     string          `json:"run"`
	Source  string          `json:"source"`
	Reason  string          `json:"reason"`
	Intent  string          `json:"intent"`
	Limit   int             `json:"limit"`
	Profile json.RawMessage `json:"profile"`
	Filter  *SearchFilter   `json:"filter,omitempty"`
	Agents  []string        `json:"agents,omitempty"`
	// For op=reorder_chain.
	TaskType string   `json:"task_type,omitempty"`
	Models   []string `json:"models,omitempty"`
}
