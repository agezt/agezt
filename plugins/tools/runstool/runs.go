// SPDX-License-Identifier: MIT

// Package runstool is the in-process run-introspection tool. It lets the agent
// recall its OWN past work — "have I looked into this before?", "how many runs
// have I done today and how did they go?" — by folding the daemon's own journal
// into recent top-level runs and aggregate stats (M644).
//
// This is the self-knowledge primitive that complements memory (deliberate
// facts) and world (entities): the agent can see what it has actually DONE, not
// just what it chose to remember. Read-only; sub-agent runs are folded out so
// the view is the operator-facing leads.
package runstool

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/contract/journalapi"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/edict"
	"github.com/agezt/agezt/kernel/event"
)

// window caps how many recent journal events the tool folds — recent history is
// what matters and it bounds the scan on a long-lived daemon.
const window = 5000

// DefaultLimit / MaxLimit bound how many runs op=recent/search returns.
const (
	DefaultLimit = 10
	MaxLimit     = 50
)

// history is the journal subset the tool needs — an interface so tests inject a
// fake without a real on-disk journal.
//
// It is the CONTRACT's read port (kernel/contract/journalapi): the tool is a
// plugin, and a plugin may not name the platform package that keeps the
// journal. The record it reads is the contract's projection of a durable
// event — the kind, the correlation, the timestamp and the payload, which is
// everything this tool folds.
type history interface {
	Tail(n int) ([]journalapi.Record, error)
}

// Tool implements toolapi.Tool. Created unbound via New(); Bind wires the journal.
type Tool struct {
	hist history
}

// New returns an unbound runs tool (no journal until Bind).
func New() *Tool { return &Tool{} }

// Bind wires the live journal. Called once after the kernel opens.
func (t *Tool) Bind(h history) {
	if h != nil {
		t.hist = h
	}
}

// Definition implements toolapi.Tool.
func (t *Tool) Definition() toolapi.ToolDef {
	return toolapi.ToolDef{
		Name:       "runs",
		Capability: toolapi.ToolCapability{Name: string(edict.CapRunsRead)},
		Description: "Your OWN past runs: recent lists them (intent, status, cost, when), stats gives totals " +
			"(completed/failed/success-rate) and today's spend by agent and most expensive runs, search finds those " +
			"whose intent has a text. Use it to see whether you already worked on something, or to report on your recent activity.",
		InputSchema: json.RawMessage(`{
  "type": "object",
  "required": ["op"],
  "properties": {
    "op":    {"type":"string", "enum":["recent","stats","search"]},
    "limit": {"type":"integer", "description":"For op=recent/search: default 10, max 50."},
    "query": {"type":"string", "description":"For op=search: the text to look for in the intents, any case."}
  }
}`),
		Effect: toolapi.ToolEffect{
			Class: toolapi.EffectReversible,
			PredictedEffects: []string{
				"Read recent journal events and fold them into run history or aggregate statistics.",
			},
			AffectedResources: []string{"local event journal"},
			RollbackNotes:     "Read-only; no rollback required.",
			Confidence:        0.95,
		},
	}
}

type input struct {
	Op    string `json:"op"`
	Limit int    `json:"limit,omitempty"`
	Query string `json:"query,omitempty"`
}

// usd is money as a model reads it: dollars. In the kernel's own unit (a dollar is
// 1000000000 of them) models misplaced the point and told the owner ten times the sum.
type usd int64

// MarshalJSON writes dollars with four decimals.
func (m usd) MarshalJSON() ([]byte, error) {
	return strconv.AppendFloat(nil, float64(m)/1e9, 'f', 4, 64), nil
}

// runRec is one folded run.
type runRec struct {
	Corr   string `json:"id"`
	Intent string `json:"intent"`
	Status string `json:"status"` // running | completed | failed | abandoned
	Reason string `json:"reason,omitempty"`
	Agent  string `json:"agent,omitempty"`
	Spent  usd    `json:"spent_usd"`
	TSMS   int64  `json:"last_ts_unix_ms"`
	// Tail is oldest first. A later position breaks ties within a millisecond.
	lastIndex int
}

// Invoke implements toolapi.Tool.
func (t *Tool) Invoke(_ context.Context, raw json.RawMessage) (toolapi.Result, error) {
	var in input
	if err := json.Unmarshal(raw, &in); err != nil {
		return toolapi.Result{}, fmt.Errorf("runs: parse input: %w", err)
	}
	if t.hist == nil {
		return errResult("run history is not available on this daemon"), nil
	}
	evs, err := t.hist.Tail(window)
	if err != nil {
		return errResult("read journal: " + err.Error()), nil
	}
	runs := fold(evs)
	// Newest activity first.
	sort.Slice(runs, func(i, j int) bool {
		if runs[i].TSMS != runs[j].TSMS {
			return runs[i].TSMS > runs[j].TSMS
		}
		return runs[i].lastIndex > runs[j].lastIndex
	})

	switch in.Op {
	case "recent":
		return okJSON(map[string]any{"runs": clip(runs, limitOf(in.Limit))}), nil
	case "search":
		q := strings.ToLower(strings.TrimSpace(in.Query))
		if q == "" {
			return errResult(`op=search needs a "query"`), nil
		}
		var hits []runRec
		for _, r := range runs {
			if strings.Contains(strings.ToLower(r.Intent), q) {
				hits = append(hits, r)
			}
		}
		return okJSON(map[string]any{"query": in.Query, "matches": len(hits), "runs": clip(hits, limitOf(in.Limit))}), nil
	case "stats":
		stats := statsOf(runs)
		stats["today"] = spentToday(evs, runs, time.Now())
		return okJSON(stats), nil
	case "":
		return errResult("op required (recent|stats|search)"), nil
	default:
		return errResult("unknown op " + in.Op + " (recent|stats|search)"), nil
	}
}

// fold reduces journal events into top-level runs. The child's own wake source
// still identifies it when the parent's spawn has fallen outside the tail.
func fold(evs []journalapi.Record) []runRec {
	subAgents := map[string]bool{}
	for _, e := range evs {
		if e.Kind == event.KindSubAgentSpawned {
			var p struct {
				Child string `json:"child_correlation"`
			}
			_ = json.Unmarshal(e.Payload, &p)
			if p.Child != "" {
				subAgents[p.Child] = true
			}
		}
	}

	byCorr := map[string]*runRec{}
	recordActivity := func(i int) *runRec {
		corr, ts := evs[i].CorrelationID, evs[i].TSUnixMS
		r := byCorr[corr]
		if r == nil {
			r = &runRec{Corr: corr, Status: "running"}
			byCorr[corr] = r
		}
		if ts >= r.TSMS {
			r.TSMS, r.lastIndex = ts, i
		}
		return r
	}
	for i, e := range evs {
		if e.CorrelationID == "" {
			continue
		}
		switch e.Kind {
		case event.KindTaskReceived:
			var p struct {
				Intent     string `json:"intent"`
				Agent      string `json:"agent"`
				WakeSource string `json:"wake_source"`
			}
			_ = json.Unmarshal(e.Payload, &p)
			if p.WakeSource == "subagent" {
				subAgents[e.CorrelationID] = true
				continue
			}
			r := recordActivity(i)
			// A resumed run can omit metadata supplied on its first receipt.
			if p.Intent != "" {
				r.Intent = p.Intent
			}
			if p.Agent != "" {
				r.Agent = p.Agent
			}
			r.Status, r.Reason = "running", "" // also when it goes on after a restart
		case event.KindTaskCompleted:
			r := recordActivity(i)
			r.Status, r.Reason = "completed", ""
		case event.KindTaskFailed, event.KindTaskAbandoned:
			var p struct {
				Reason string `json:"reason"`
			}
			_ = json.Unmarshal(e.Payload, &p)
			r := recordActivity(i)
			if r.Status == "completed" {
				continue
			}
			if e.Kind == event.KindTaskFailed {
				r.Status, r.Reason = "failed", p.Reason
			} else if r.Status != "failed" {
				r.Status, r.Reason = "abandoned", p.Reason
			}
		case event.KindBudgetConsumed:
			var p struct {
				CostMC int64 `json:"cost_microcents"`
			}
			_ = json.Unmarshal(e.Payload, &p)
			recordActivity(i).Spent += usd(p.CostMC)
		}
	}

	out := make([]runRec, 0, len(byCorr))
	for corr, r := range byCorr {
		if subAgents[corr] || r.Intent == "" {
			continue // skip sub-agents and entries that never saw a task.received
		}
		out = append(out, *r)
	}
	return out
}

func statsOf(runs []runRec) map[string]any {
	var completed, failed, abandoned, running int
	var spent usd
	for _, r := range runs {
		switch r.Status {
		case "completed":
			completed++
		case "failed":
			failed++
		case "abandoned":
			abandoned++
		default:
			running++
		}
		spent += r.Spent
	}
	total := len(runs)
	rate := 0.0
	if done := completed + failed; done > 0 {
		rate = float64(completed) / float64(done)
	}
	return map[string]any{
		"total": total, "completed": completed, "failed": failed, "abandoned": abandoned, "running": running,
		"success_rate": rate, "total_spent_usd": spent,
	}
}

// spentToday says where the money of the day went. The day is the budget's: it
// starts at midnight UTC.
func spentToday(evs []journalapi.Record, runs []runRec, now time.Time) map[string]any {
	since := now.UTC().Truncate(24 * time.Hour).UnixMilli()
	byID := map[string]runRec{}
	for _, r := range runs {
		byID[r.Corr] = r
	}
	var total, ceiling, listed usd
	var hasDailyTotal bool
	agents, costs := map[string]usd{}, map[string]usd{}
	chargedBy := map[string]string{}
	for _, e := range evs {
		if e.Kind != event.KindBudgetConsumed || e.TSUnixMS < since {
			continue
		}
		var p struct {
			CostMC    int64  `json:"cost_microcents"`
			TodayMC   *int64 `json:"spent_today_mc"`
			CeilingMC int64  `json:"ceiling_mc"`
			Agent     string `json:"agent"`
		}
		decodeErr := json.Unmarshal(e.Payload, &p)
		// Delegated runs and older starts may be absent from the lead list.
		// Unassigned spend also rules out attributing the total to one agent.
		if id := e.CorrelationID; id != "" && (p.Agent != "" || p.CostMC != 0) {
			if agent, seen := chargedBy[id]; !seen {
				chargedBy[id] = p.Agent
			} else if agent != p.Agent {
				chargedBy[id] = ""
			}
		}
		if p.Agent == "" {
			p.Agent = "(no agent: asked for by a person or a schedule)"
		}
		listed += usd(p.CostMC)
		// A type error can leave TodayMC pointing at a zero the governor never reported.
		if decodeErr == nil && p.TodayMC != nil {
			hasDailyTotal = true
			total = max(total, usd(*p.TodayMC))
		}
		ceiling = usd(p.CeilingMC)
		agents[p.Agent] += usd(p.CostMC)
		if e.CorrelationID != "" {
			costs[e.CorrelationID] += usd(p.CostMC)
		}
	}
	type cost struct {
		ID     string `json:"id"`
		Agent  string `json:"agent,omitempty"`
		Intent string `json:"intent,omitempty"`
		Spent  usd    `json:"spent_usd"`
	}
	top := make([]cost, 0, len(costs))
	for id, c := range costs {
		run := byID[id]
		if run.Agent == "" {
			run.Agent = chargedBy[id]
		}
		title, _, _ := strings.Cut(run.Intent, "\n")
		top = append(top, cost{ID: id, Agent: run.Agent, Intent: title, Spent: c})
	}
	sort.Slice(top, func(i, j int) bool {
		if top[i].Spent != top[j].Spent {
			return top[i].Spent > top[j].Spent
		}
		return top[i].ID < top[j].ID
	})
	out := map[string]any{"spent_usd": max(total, listed), "by_agent_usd": agents, "most_expensive_runs": top[:min(len(top), 5)]}
	if len(evs) >= window && evs[0].TSUnixMS > since {
		coverage := "spent_usd covers the whole day"
		if !hasDailyTotal || total < listed {
			coverage = "spent_usd may be partial because the daily total is unavailable"
		}
		out["note"] = fmt.Sprintf("the lists begin at %s UTC. %s", time.UnixMilli(evs[0].TSUnixMS).UTC().Format("15:04"), coverage)
	}
	if ceiling > 0 {
		out["daily_ceiling_usd"] = ceiling
	}
	return out
}

func limitOf(n int) int {
	if n <= 0 {
		return DefaultLimit
	}
	if n > MaxLimit {
		return MaxLimit
	}
	return n
}

func clip(runs []runRec, n int) []runRec {
	if runs == nil {
		return []runRec{}
	}
	if len(runs) > n {
		return runs[:n]
	}
	return runs
}

func okJSON(v any) toolapi.Result {
	enc, err := toolapi.Indent(v)
	if err != nil {
		return errResult("marshal: " + err.Error())
	}
	return toolapi.Result{Output: string(enc)}
}

func errResult(msg string) toolapi.Result {
	return toolapi.Result{Output: "runs: " + msg, IsError: true}
}
