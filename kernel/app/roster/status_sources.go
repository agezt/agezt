// SPDX-License-Identifier: MIT

package roster

import (
	"encoding/json"
	"maps"
	"slices"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/cadence"
	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/boardapi"
	"github.com/agezt/agezt/kernel/contract/standingapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/journal"
	agentsapi "github.com/agezt/agezt/kernel/modules/agents/api"
)

// RunRow is one folded run row, as the status collection needs it. The host
// folds its journal into these rows; the application owns what a row MEANS
// (which runs count as active, how a live status reads).
type RunRow struct {
	CorrelationID     string
	Intent            string
	Model             string
	Agent             string
	SpentMicrocents   int64
	StartedUnixMS     int64
	ParentCorrelation string
	// The terminal markers. A row with none of them is still running.
	Completed bool
	Failed    bool
	Abandoned bool
}

// Status reports the row's status. Precedence: completed > failed >
// abandoned > running — so a row that somehow carries several terminal
// markers reports the most authoritative one.
func (r RunRow) Status() string {
	switch {
	case r.Completed:
		return "completed"
	case r.Failed:
		return "failed"
	case r.Abandoned:
		return "abandoned"
	default:
		return "running"
	}
}

// StatusSources are the host's data sources for the roster status.
type StatusSources struct {
	// Journal is the durable journal.
	Journal journal.Ranger
	// Runs returns the folded run rows.
	Runs func() ([]RunRow, error)
	// Schedules lists the cadence entries that can wake an agent.
	Schedules func() []cadence.Entry
	// Standing lists the standing orders that can wake an agent.
	Standing func() []standingapi.Order
	// Board lists the board's open help requests — the escalations.
	Board func() []boardapi.Message
	// Reaper runs the reaper scan over the window.
	Reaper func(reaperCut int64) agentsapi.ReaperReport
	// RepairCooldown is how long a repair stays ineligible. Nil reads the
	// environment.
	RepairCooldown func() time.Duration
}

// statusHistory is what the roster status takes from the whole journal: per agent the
// latest or the count of something. It is kept and added to, see journal.Follow, so
// that a list that is asked for all the time does not read the history all the time.
type statusHistory struct {
	known    map[string]bool // the agents looked at
	cooldown time.Duration

	lastActivities   map[string]LastActivity
	autonomyRunbooks map[string]map[string]any
	mailboxWakes     map[string]map[string]any
	policyDenials    map[string]PolicyDenials
	retryCounts      map[string]RetryPressure
	// The doctor's own repair events: the latest per agent, and the latest
	// per fingerprint (an in-flight repair is one fingerprint's row).
	repairRows          map[string]RepairRow
	repairByFingerprint map[string]map[string]RepairRow
	// fallbacks are the model-chain fallbacks since the last cut.
	fallbacks []chainFallback
	// runAgent is the agent of each run: agent.retry and policy.decision do not
	// always carry one.
	runAgent map[string]string
}

type chainFallback struct {
	ts                             int64
	failed, next, reason, taskType string
}

// historyKinds are the events that statusHistory.add looks at.
var historyKinds = []event.Kind{
	event.KindInfo, event.KindTaskReceived, event.KindScheduleFired, event.KindStandingFired,
	event.KindSubAgentSpawned, event.KindPolicyDecision, event.KindProviderFallback, event.KindAgentRetry,
	event.KindMemoryWritten, event.KindBoardPosted, event.KindRosterUpdated,
}

// CollectJournalStatus fills the snapshot's journal-derived fields: the live
// run statuses, the last activity per agent, the last autonomy runbook, the
// mailbox wakes, the policy denials, the routing/retry pressure and the
// repair summaries.
func CollectJournalStatus(src StatusSources, profiles []agentapi.Profile, routingCut int64, snap *StatusSnapshot) {
	known := make(map[string]bool, len(profiles))
	for _, p := range profiles {
		known[p.Slug] = true
	}
	snap.Live = liveStatuses(src, known)
	snap.RoutingCounts = map[string]RoutingPressure{}
	if src.Journal == nil {
		return
	}
	cooldown := repairCooldown(src)
	fold := journal.Fold[*statusHistory]{
		Name: "roster.status", Kinds: historyKinds, Add: (*statusHistory).add,
		New: func() *statusHistory {
			return &statusHistory{
				known: known, cooldown: cooldown,
				lastActivities: map[string]LastActivity{}, autonomyRunbooks: map[string]map[string]any{},
				mailboxWakes: map[string]map[string]any{}, policyDenials: map[string]PolicyDenials{},
				retryCounts: map[string]RetryPressure{}, repairRows: map[string]RepairRow{},
				repairByFingerprint: map[string]map[string]RepairRow{}, runAgent: map[string]string{},
			}
		},
	}
	// Another set of agents, or another cooldown, needs the history again.
	version := cooldown.String() + " " + strings.Join(slices.Sorted(maps.Keys(known)), " ")
	_ = journal.Follow(src.Journal, fold, version, func(h *statusHistory) {
		snap.LastActivities = maps.Clone(h.lastActivities)
		snap.Runbooks = cloneEach(h.autonomyRunbooks)
		snap.MailboxWakes = cloneEach(h.mailboxWakes)
		snap.PolicyDenials = maps.Clone(h.policyDenials)
		snap.RetryCounts = maps.Clone(h.retryCounts)
		snap.Repairs = repairSummaries(h)
		h.fallbacks = slices.DeleteFunc(h.fallbacks, func(f chainFallback) bool { return f.ts < routingCut })
		snap.RoutingCounts = routingPressure(h.fallbacks, profiles)
	})
}

func cloneEach(m map[string]map[string]any) map[string]map[string]any {
	out := make(map[string]map[string]any, len(m))
	for k, v := range m {
		out[k] = maps.Clone(v)
	}
	return out
}

// routingPressure counts the model-chain fallbacks of each agent.
func routingPressure(fallbacks []chainFallback, profiles []agentapi.Profile) map[string]RoutingPressure {
	out := map[string]RoutingPressure{}
	for _, f := range fallbacks {
		for _, p := range profiles {
			if !routingMatchesProfile(p, f.taskType, f.failed, f.next) {
				continue
			}
			row := out[p.Slug]
			row.Count++
			if f.ts >= row.LastTSMS {
				row.LastReason, row.LastFailed, row.LastNext, row.LastTSMS = f.reason, f.failed, f.next, f.ts
			}
			out[p.Slug] = row
		}
	}
	return out
}

// add folds one event into every part it belongs to.
func (h *statusHistory) add(e *event.Event) {
	// repairRows — the doctor's own repair events, the latest per agent
	// and the latest per fingerprint.
	if e.Subject == "doctor.auto_repair" && e.Kind == event.KindInfo {
		var pl map[string]any
		if json.Unmarshal(e.Payload, &pl) == nil {
			if slug := plString(pl, "agent"); strings.TrimSpace(slug) != "" {
				row := repairRow(e, pl, h.cooldown)
				if cur, ok := h.repairRows[slug]; !ok || row.Seq > cur.Seq {
					h.repairRows[slug] = row
				}
				if row.Fingerprint != "" {
					if h.repairByFingerprint[slug] == nil {
						h.repairByFingerprint[slug] = map[string]RepairRow{}
					}
					if cur, ok := h.repairByFingerprint[slug][row.Fingerprint]; !ok || row.Seq > cur.Seq {
						h.repairByFingerprint[slug][row.Fingerprint] = row
					}
				}
			}
		}
	}

	// lastActivities: mirror the activity summary contract. An event is about the
	// agents its payload names.
	{
		var pl map[string]any
		_ = json.Unmarshal(e.Payload, &pl)
		for _, slug := range namedAgents(pl) {
			if !h.known[slug] {
				continue
			}
			summary, ok := ActivitySummary(e, pl, slug, nil)
			if ok && e.TSUnixMS >= h.lastActivities[slug].TSUnixMS {
				h.lastActivities[slug] = LastActivity{
					TSUnixMS: e.TSUnixMS, Kind: string(e.Kind), CorrelationID: e.CorrelationID, Summary: summary,
				}
			}
		}
	}

	// autonomyRunbooks — the wake the agent last received.
	if (e.Subject == "agent.wake" && e.Kind == event.KindInfo) || e.Kind == event.KindScheduleFired || e.Kind == event.KindStandingFired || e.Kind == event.KindSubAgentSpawned || (e.Subject == "doctor.auto_repair" && e.Kind == event.KindInfo) {
		var pl map[string]any
		if json.Unmarshal(e.Payload, &pl) == nil {
			isDoctorWake := e.Subject == "doctor.auto_repair" && e.Kind == event.KindInfo
			slug := plString(pl, "agent")
			if isDoctorWake {
				slug = plString(pl, "target_agent")
			}
			if h.known[slug] {
				if raw, ok := pl["autonomy_runbook"].(map[string]any); ok && len(raw) > 0 {
					cp := map[string]any{}
					for k, v := range raw {
						cp[k] = v
					}
					phase := plString(pl, "phase")
					switch {
					case phase == "" && e.Kind == event.KindScheduleFired:
						phase = "schedule_fired"
					case phase == "" && e.Kind == event.KindStandingFired:
						phase = "standing_fired"
					case phase == "" && e.Kind == event.KindSubAgentSpawned:
						phase = "delegated_wake"
					}
					cp["phase"] = phase
					switch {
					case e.Kind == event.KindScheduleFired:
						cp["source"] = "schedule"
						cp["schedule_id"] = plString(pl, "schedule_id")
					case e.Kind == event.KindStandingFired:
						cp["source"] = "standing"
						cp["standing_id"] = firstNonEmpty(plString(pl, "standing_id"), plString(pl, "id"))
						if name := firstNonEmpty(plString(pl, "standing_name"), plString(pl, "name")); name != "" {
							cp["standing_name"] = name
						}
						subj := plString(pl, "trigger_subject")
						if subj != "" {
							cp["trigger_subject"] = subj
						}
						if IsMailboxWakeSubject(subj) {
							cp["wake_via"] = "mailbox"
							if tp, _ := pl["trigger_payload"].(map[string]any); tp != nil {
								if id := plString(tp, "id"); id != "" {
									cp["mailbox_message_id"] = id
								}
								if from := plString(tp, "from"); from != "" {
									cp["mailbox_from"] = from
								}
								if to := plString(tp, "to"); to != "" {
									cp["mailbox_to"] = to
								}
								if rt := plString(tp, "reply_to"); rt != "" {
									cp["mailbox_reply_to"] = rt
								}
								if help, ok := tp["help"].(bool); ok && help {
									cp["mailbox_help"] = true
								}
							}
						}
					case e.Kind == event.KindSubAgentSpawned:
						cp["source"] = "delegated"
						if by := plString(pl, "delegated_by"); by != "" {
							cp["delegated_by"] = by
						}
						if pc := firstNonEmpty(plString(pl, "parent_correlation_id"), plString(pl, "parent")); pc != "" {
							cp["parent_correlation_id"] = pc
						}
					case isDoctorWake:
						cp["source"] = "doctor"
						if forAgent := plString(pl, "agent"); forAgent != "" {
							cp["doctor_for"] = forAgent
						}
						if mode := plString(pl, "mode"); mode != "" {
							cp["doctor_mode"] = mode
						}
						if inc := plString(pl, "incident_id"); inc != "" {
							cp["incident_id"] = inc
						}
						if by := plString(pl, "delegated_by"); by != "" {
							cp["delegated_by"] = by
						}
					}
					corrID := e.CorrelationID
					if e.Kind == event.KindSubAgentSpawned {
						if child := plString(pl, "child_correlation"); child != "" {
							corrID = child
						}
					}
					cp["correlation_id"] = corrID
					cp["ts_unix_ms"] = e.TSUnixMS
					h.autonomyRunbooks[slug] = cp
				}
			}
		}
	}

	// mailboxWakes — the messages the agent was woken for.
	if e.Kind == event.KindStandingFired {
		var pl map[string]any
		if json.Unmarshal(e.Payload, &pl) == nil {
			slug := plString(pl, "agent")
			if h.known[slug] && IsMailboxWakeSubject(plString(pl, "trigger_subject")) {
				if tp, _ := pl["trigger_payload"].(map[string]any); tp != nil {
					msgID := plString(tp, "id")
					if msgID != "" {
						byMsg := h.mailboxWakes[slug]
						if byMsg == nil {
							byMsg = map[string]any{}
							h.mailboxWakes[slug] = byMsg
						}
						byMsg[msgID] = map[string]any{
							"correlation_id":  e.CorrelationID,
							"ts_unix_ms":      e.TSUnixMS,
							"trigger_subject": plString(pl, "trigger_subject"),
						}
					}
				}
			}
		}
	}

	// policyDenials — the tool calls the policy refused. task.received
	// also feeds the retry runAgent below.
	if e.Kind == event.KindTaskReceived {
		var pl map[string]any
		if json.Unmarshal(e.Payload, &pl) == nil {
			if slug := plString(pl, "agent"); slug != "" && h.known[slug] && e.CorrelationID != "" {
				h.runAgent[e.CorrelationID] = slug
			}
		}
	} else if e.Kind == event.KindPolicyDecision {
		var pl map[string]any
		if json.Unmarshal(e.Payload, &pl) == nil {
			if allow, ok := pl["allow"].(bool); !ok || allow {
				// pass
			} else if slug := h.runAgent[e.CorrelationID]; slug != "" {
				d := h.policyDenials[slug]
				d.Count++
				d.LastTool = plString(pl, "tool")
				d.LastReason = plString(pl, "reason")
				d.LastCapability = plString(pl, "capability")
				d.LastHard, _ = pl["hard_denied"].(bool)
				d.LastTSMS = e.TSUnixMS
				h.policyDenials[slug] = d
			}
		}
	}

	// The model's chain fallbacks.
	if e.Kind == event.KindProviderFallback {
		var pl struct {
			FailedModel string `json:"failed_model"`
			NextModel   string `json:"next_model"`
			Reason      string `json:"reason"`
			Scope       string `json:"scope"`
			TaskType    string `json:"task_type"`
		}
		if json.Unmarshal(e.Payload, &pl) == nil && strings.TrimSpace(pl.Scope) == "model-chain" {
			h.fallbacks = append(h.fallbacks, chainFallback{
				ts: e.TSUnixMS, failed: strings.TrimSpace(pl.FailedModel), next: strings.TrimSpace(pl.NextModel),
				reason: strings.TrimSpace(pl.Reason), taskType: pl.TaskType,
			})
		}
	}

	// retryCounts — the agent's own retries. task.received is handled
	// above; this branch only fires on agent.retry.
	if e.Kind == event.KindAgentRetry {
		var pl map[string]any
		_ = json.Unmarshal(e.Payload, &pl)
		slug := plString(pl, "agent")
		if slug == "" {
			slug = h.runAgent[e.CorrelationID]
		}
		if h.known[slug] {
			row := h.retryCounts[slug]
			row.Count++
			if e.TSUnixMS >= row.LastTSMS {
				row.LastReason = firstNonEmpty(plString(pl, "reason"), plString(pl, "error"))
				row.LastTSMS = e.TSUnixMS
				row.NextAttempt = plInt(pl, "next_attempt")
				row.MaxAttempts = plInt(pl, "max_attempts")
			}
			h.retryCounts[slug] = row
		}
	}
}

// namedAgents are the agents that ActivitySummary can find an event to be about.
func namedAgents(pl map[string]any) []string {
	var out []string
	for _, key := range []string{"agent", "target_agent", "actor", "from", "slug"} {
		if slug := plString(pl, key); slug != "" && !slices.Contains(out, slug) {
			out = append(out, slug)
		}
	}
	return out
}

// liveStatuses reads what the running runs are doing: the latest run of each agent, and
// its own events.
func liveStatuses(src StatusSources, known map[string]bool) map[string]LiveStatus {
	out := map[string]LiveStatus{}
	var rows []RunRow
	if src.Runs != nil {
		if folded, err := src.Runs(); err == nil {
			rows = folded
		}
	}
	for _, r := range rows {
		if r.Status() != "running" || strings.TrimSpace(r.Agent) == "" || !known[r.Agent] {
			continue
		}
		row := out[r.Agent]
		row.ActiveRuns++
		if row.ActiveStartedMS == 0 || r.StartedUnixMS > row.ActiveStartedMS {
			row.ActiveCorrelationID = r.CorrelationID
			row.ActiveIntent = r.Intent
			row.ActiveStartedMS = r.StartedUnixMS
			row.ActiveModel = r.Model
			row.ActiveSpentMc = r.SpentMicrocents
			row.ActivePhase = "starting"
			row.ActiveLastEventMS = r.StartedUnixMS
			row.ActiveLastEventKind = string(event.KindTaskReceived)
			row.ActiveParentCorrelation = r.ParentCorrelation
		}
		out[r.Agent] = row
	}
	if src.Journal == nil {
		return out
	}
	for slug, row := range out {
		events, err := journal.RunEvents(src.Journal, row.ActiveCorrelationID)
		if err != nil {
			continue
		}
		for _, e := range events {
			var pl map[string]any
			_ = json.Unmarshal(e.Payload, &pl)
			row = applyActiveWakeContext(row, e.Kind, pl)
			if e.TSUnixMS < row.ActiveLastEventMS {
				continue
			}
			phase, detail, tool, iter := liveEventSummary(e.Kind, pl)
			if phase == "" {
				continue
			}
			row.ActivePhase, row.ActiveDetail, row.ActiveTool, row.ActiveIter = phase, detail, tool, iter
			row.ActiveLastEventMS, row.ActiveLastEventKind = e.TSUnixMS, string(e.Kind)
		}
		out[slug] = row
	}
	return out
}

// applyActiveWakeContext folds the wake that started a live run into its row.
func applyActiveWakeContext(row LiveStatus, kind event.Kind, pl map[string]any) LiveStatus {
	switch kind {
	case event.KindTaskReceived:
		row.ActiveWakeSource = firstNonEmpty(row.ActiveWakeSource, plString(pl, "wake_source"), plString(pl, "source"))
		row.ActiveWakeReason = firstNonEmpty(row.ActiveWakeReason, plString(pl, "wake_reason"), plString(pl, "reason"))
		row.ActiveScheduleID = firstNonEmpty(row.ActiveScheduleID, plString(pl, "schedule_id"))
		row.ActiveStandingID = firstNonEmpty(row.ActiveStandingID, plString(pl, "standing_id"))
		row.ActiveStandingName = firstNonEmpty(row.ActiveStandingName, plString(pl, "standing_name"))
		row.ActiveTriggerSubject = firstNonEmpty(row.ActiveTriggerSubject, plString(pl, "trigger_subject"), plString(pl, "event_subject"))
		row.ActiveParentCorrelation = firstNonEmpty(row.ActiveParentCorrelation, plString(pl, "parent_correlation"))
	case event.KindScheduleFired:
		row.ActiveWakeSource = firstNonEmpty(row.ActiveWakeSource, "schedule")
		row.ActiveWakeReason = firstNonEmpty(row.ActiveWakeReason, plString(pl, "target"))
		row.ActiveScheduleID = firstNonEmpty(row.ActiveScheduleID, plString(pl, "schedule_id"))
	case event.KindStandingFired:
		row.ActiveWakeSource = firstNonEmpty(row.ActiveWakeSource, "standing")
		row.ActiveWakeReason = firstNonEmpty(row.ActiveWakeReason, "event")
		row.ActiveStandingID = firstNonEmpty(row.ActiveStandingID, plString(pl, "standing_id"), plString(pl, "id"))
		row.ActiveStandingName = firstNonEmpty(row.ActiveStandingName, plString(pl, "standing_name"), plString(pl, "name"))
		row.ActiveTriggerSubject = firstNonEmpty(row.ActiveTriggerSubject, plString(pl, "trigger_subject"))
	}
	if row.ActiveParentCorrelation != "" && row.ActiveWakeSource == "" {
		row.ActiveWakeSource = "subagent"
	}
	return row
}

// liveEventSummary reads a live run's phase from the event that advanced it.
func liveEventSummary(kind event.Kind, pl map[string]any) (phase, detail, tool string, iter int) {
	iter = plInt(pl, "iter")
	switch kind {
	case event.KindTaskReceived:
		return "starting", truncate(plString(pl, "intent"), 100), "", iter
	case event.KindLLMRequest:
		model := plString(pl, "model")
		if model != "" {
			return "thinking", "model: " + model, "", iter
		}
		return "thinking", "", "", iter
	case event.KindLLMResponse:
		if plInt(pl, "tool_calls") > 0 {
			return "planning tools", "", "", iter
		}
		return "answering", "", "", iter
	case event.KindToolInvoked:
		tool = firstNonEmpty(plString(pl, "tool"), plString(pl, "name"))
		if tool != "" {
			return "using tool", tool, tool, iter
		}
		return "using tool", "", "", iter
	case event.KindToolResult:
		tool = firstNonEmpty(plString(pl, "tool"), plString(pl, "name"))
		if tool != "" {
			return "observing tool", tool, tool, iter
		}
		return "observing tool", "", "", iter
	case event.KindAgentRetry, event.KindProviderRetry:
		reason := firstNonEmpty(plString(pl, "reason"), plString(pl, "error"))
		return "retrying", truncate(reason, 100), "", iter
	case event.KindTaskContinued:
		return "continuing", "", "", iter
	case event.KindRunPaused:
		return "paused", "", "", iter
	case event.KindRunResumed:
		return "resumed", "", "", iter
	case event.KindRunSteered:
		return "steered", truncate(plString(pl, "directive"), 100), "", iter
	}
	return "", "", "", iter
}

// routingMatchesProfile reports whether a model-chain fallback belongs to the
// profile: by its task type, or by one of the models in its chain.
func routingMatchesProfile(p agentapi.Profile, taskType, failedModel, nextModel string) bool {
	taskType = strings.TrimSpace(taskType)
	failedModel = strings.TrimSpace(failedModel)
	nextModel = strings.TrimSpace(nextModel)
	if pt := strings.TrimSpace(p.TaskType); pt != "" && strings.EqualFold(pt, taskType) {
		return true
	}
	for _, model := range AgentModelChain(strings.TrimSpace(p.Model), p.Fallbacks) {
		if strings.EqualFold(model, failedModel) || strings.EqualFold(model, nextModel) {
			return true
		}
	}
	return false
}

// AgentModelChain puts the primary model in front and appends the profile's
// fallbacks, dropping blanks and duplicates.
func AgentModelChain(primary string, fallbacks []string) []string {
	chain := []string{primary}
	for _, m := range fallbacks {
		if m = strings.TrimSpace(m); m != "" && m != primary {
			chain = append(chain, m)
		}
	}
	return chain
}
