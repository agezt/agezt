// SPDX-License-Identifier: MIT

package roster

// Agent activity summary text: one sentence per journal event about an agent,
// written for the person who reads that agent's page. "It" is the agent. The
// console says the same things in frontend/src/lib/repair.ts.

import (
	"fmt"
	"strconv"
	"strings"

	"github.com/agezt/agezt/kernel/event"
)

const doctorSubject = "doctor.auto_repair"

func ActivitySummary(e *event.Event, pl map[string]any, slug string, runCorr map[string]bool) (string, bool) {
	if e.Kind == event.KindInfo {
		var text string
		switch about := plString(pl, "agent") == slug; {
		case about && e.Subject == doctorSubject:
			text = repairedSummary(pl)
		case about && e.Subject == "agent.repair":
			text = askedRepairSummary(pl)
		case about && e.Subject == "agent.wake":
			text = wokenByYouSummary(pl)
		case about && e.Subject == "agent.resolve":
			text = yourDecisionSummary(pl)
		case about && e.Subject == "agent.retire":
			text = sentence("You retired it", givenReason(pl)) + pausedTriggers(pl)
		case about && e.Subject == "agent.revive":
			text = "You brought it back" + pausedTriggers(pl)
		case about && e.Subject == "agent.remove":
			text = "You removed it" + removalCleanup(pl)
		case !about && e.Subject == doctorSubject && plString(pl, "target_agent") == slug:
			text = helperSummary(pl)
		}
		if text != "" {
			return text, true
		}
	}
	mine := runCorr[e.CorrelationID]
	switch e.Kind {
	case event.KindScheduleFired:
		if plString(pl, "agent") == slug {
			return "A schedule woke it", true
		}
	case event.KindStandingFired:
		if plString(pl, "agent") == slug {
			return standingSummary(pl), true
		}
	case event.KindSubAgentSpawned:
		if plString(pl, "agent") == slug {
			return orElse(plString(pl, "delegated_by"), "Another agent") + " gave it work", true
		}
		if mine {
			return "It gave work to " + orElse(plString(pl, "agent"), "a helper"), true
		}
	case event.KindTaskReceived:
		if plString(pl, "agent") == slug {
			return sentence("It started to work", truncate(plString(pl, "intent"), 100)), true
		}
	case event.KindTaskCompleted:
		if mine {
			return "It finished its work", true
		}
	case event.KindTaskFailed:
		if mine {
			// The reason is a word such as "error"; the error says what happened.
			return sentence("Its work failed", firstNonEmpty(plString(pl, "error"), plString(pl, "reason"))), true
		}
	case event.KindAgentRetry:
		if mine || plString(pl, "agent") == slug {
			return retrySummary(pl), true
		}
	case event.KindCouncilConvened:
		if mine {
			return sentence("It asked the council", truncate(plString(pl, "question"), 100)), true
		}
	case event.KindMemoryWritten:
		if plString(pl, "actor") == slug {
			return sentence("It remembered something", plString(pl, "subject")), true
		}
	case event.KindBoardPosted:
		if plString(pl, "from") == slug {
			if to := plString(pl, "to"); to != "" {
				return "It wrote to " + to, true
			}
			return sentence("It wrote on the board", plString(pl, "topic")), true
		}
	case event.KindRosterUpdated:
		if plString(pl, "slug") == slug {
			return profileSummary(pl), true
		}
	}
	return "", false
}

// sentence adds what is known about it, if anything: "It failed: timeout".
func sentence(text, more string) string {
	if more = strings.TrimSpace(more); more == "" {
		return text
	}
	return text + ": " + truncate(more, 101)
}

// givenReason is the reason a person or an agent wrote. The console fills in a
// text of its own, such as "operator retired from agent identity header", which
// tells the reader nothing.
func givenReason(pl map[string]any) string {
	reason := strings.TrimSpace(plString(pl, "reason"))
	if strings.HasPrefix(reason, "operator ") || strings.HasPrefix(reason, "manual operator ") {
		return ""
	}
	return reason
}

func orElse(text, otherwise string) string {
	if text = strings.TrimSpace(text); text == "" {
		return otherwise
	}
	return truncate(text, 60)
}

func counted(n int, one, many string) string {
	if n == 1 {
		return "1 " + one
	}
	return strconv.Itoa(n) + " " + many
}

// modelsFor is the end of "It has other models": " for chat: a, then b".
func modelsFor(pl map[string]any) string {
	out := ""
	if task := strings.TrimSpace(plString(pl, "routing_task_type")); task != "" {
		out = " for " + truncate(task, 40)
	}
	if models := strings.Join(plStrings(pl, "routing_task_model_chain"), ", then "); models != "" {
		out += ": " + truncate(models, 80)
	}
	return out
}

func forTask(pl map[string]any) string {
	return modelsFor(map[string]any{"routing_task_type": pl["routing_task_type"]})
}

// repairedSummary tells a step of a repair the daemon started, on the page of the
// agent that is repaired.
func repairedSummary(pl map[string]any) string {
	phase, mode := strings.TrimSpace(plString(pl, "phase")), strings.TrimSpace(plString(pl, "mode"))
	why := firstNonEmpty(plString(pl, "error"), plString(pl, "reason"))
	manager := orElse(plString(pl, "target_agent"), "Its manager")
	next := orElse(plString(pl, "delegate_to"), "Another agent")
	byMode := func(doctor, models, settings string) string {
		switch mode {
		case "degraded":
			return doctor
		case "routing":
			return models
		}
		return settings
	}
	switch phase {
	case "routing_force_exhausted_detected":
		return "The models chosen" + forTask(pl) + " failed again and again"
	case "routing_forced_failed_detected":
		return "The models chosen" + forTask(pl) + " failed"
	case "routing_unstable_detected":
		return "It keeps falling back to other models" + forTask(pl)
	case "attempts_exhausted":
		return "It has no attempts left to repair itself" + ofAttempts(pl)
	case "queued":
		if n := len(plStrings(pl, "issues")); n > 0 && mode != "degraded" && mode != "routing" {
			return "A repair of its settings started: " + counted(n, "setting is wrong", "settings are wrong")
		}
		return sentence(byMode("A doctor was called", "Other models are being set", "A repair of its settings started"), plString(pl, "reason"))
	case "completed":
		if mode == "routing" {
			return "It has other models" + modelsFor(pl)
		}
		return sentence(byMode("A doctor is done with it", "", "Its settings were repaired"), changed(pl))
	case "failed":
		return sentence(byMode("A doctor could not repair it", "Other models could not be set", "Its settings could not be repaired"), why)
	case "routing_rollback_queued":
		return "Its former models are being put back" + forTask(pl)
	case "routing_rollback_completed":
		return "It has its former models back" + modelsFor(pl)
	case "routing_rollback_failed":
		return sentence("Its former models could not be put back", why)
	case "escalation_woke":
		return manager + " was called to help"
	case "escalation_skipped":
		return sentence(manager+" was not called to help", why)
	case "escalation_failed":
		return sentence(manager+" could not be called to help", why)
	case "escalation_answered", "resolution_applied":
		if done := managerDecision(pl, manager, "it"); done != "" {
			return done
		}
		if phase == "escalation_answered" {
			return manager + " answered"
		}
		return "What its manager decided was carried out"
	case "resolution_failed":
		return sentence("What its manager decided could not be carried out", why)
	case "delegation_queued":
		return orElse(plString(pl, "delegated_by"), "Its manager") + " hands the repair to " + orElse(plString(pl, "delegate_to"), "another agent")
	case "delegation_woke":
		return next + " was called to take over the repair"
	case "delegation_failed":
		return sentence(next+" could not be called to take over the repair", why)
	case "":
		return ""
	}
	return sentence("A step of its repair", strings.ReplaceAll(phase, "_", " "))
}

// managerDecision says what a manager decided, or nothing for a decision without a
// name of its own.
func managerDecision(pl map[string]any, manager, whom string) string {
	switch strings.TrimSpace(plString(pl, "resolution")) {
	case "delegated":
		its := "the repair of " + whom
		if whom == "it" {
			its = "its repair"
		}
		return manager + " gave " + its + " to " + orElse(plString(pl, "delegate_to"), "another agent")
	case "force_chain":
		return manager + " chose other models for " + whom + ofModels(pl)
	case "retired":
		return manager + " retired " + whom
	case "paused":
		return manager + " paused " + whom
	case "blocked":
		return manager + " could not help " + whom
	}
	return ""
}

func ofModels(pl map[string]any) string {
	if models := strings.Join(plStrings(pl, "routing_task_model_chain"), ", then "); models != "" {
		return ": " + truncate(models, 80)
	}
	return ""
}

func ofAttempts(pl map[string]any) string {
	done, of := plInt(pl, "self_repair_attempt"), plInt(pl, "self_repair_max_attempts")
	if done <= 0 || of <= 0 {
		return ""
	}
	return fmt.Sprintf(" (%d of %d used)", done, of)
}

func changed(pl map[string]any) string {
	if n := len(plStrings(pl, "applied")); n > 0 {
		return counted(n, "change to its profile", "changes to its profile")
	}
	return ""
}

// askedRepairSummary tells a repair a person asked for.
func askedRepairSummary(pl map[string]any) string {
	switch strings.TrimSpace(plString(pl, "phase")) {
	case "requested":
		return "You asked for a repair"
	case "completed":
		if models := modelsFor(pl); models != "" {
			return "The repair you asked for gave it other models" + models
		}
		return sentence("The repair you asked for is done", changed(pl))
	case "failed":
		return sentence("The repair you asked for failed", plString(pl, "error"))
	}
	return ""
}

func wokenByYouSummary(pl map[string]any) string {
	switch strings.TrimSpace(plString(pl, "phase")) {
	case "requested":
		return sentence("You woke it", givenReason(pl))
	case "completed":
		return "It is done with what you woke it for"
	case "failed":
		return sentence("You woke it, and it failed", plString(pl, "error"))
	}
	return ""
}

func yourDecisionSummary(pl map[string]any) string {
	switch strings.TrimSpace(plString(pl, "phase")) {
	case "requested":
		return "You decided what to do about its repair"
	case "completed":
		if done := managerDecision(pl, "You", "it"); done != "" {
			return done
		}
		return "Your decision was carried out"
	case "failed":
		return sentence("Your decision could not be carried out", firstNonEmpty(plString(pl, "error"), plString(pl, "reason")))
	}
	return ""
}

// helperSummary tells a step of another agent's repair, on the page of the agent
// that was asked to help.
func helperSummary(pl map[string]any) string {
	whom := orElse(plString(pl, "agent"), "another agent")
	why := firstNonEmpty(plString(pl, "error"), plString(pl, "reason"))
	switch phase := strings.TrimSpace(plString(pl, "phase")); phase {
	case "escalation_woke":
		return "It was called to help " + whom
	case "escalation_skipped":
		return sentence("It was not called to help "+whom, why)
	case "escalation_failed":
		return sentence("It could not be called to help "+whom, why)
	case "escalation_answered", "resolution_applied":
		if done := managerDecision(pl, "It", whom); done != "" {
			return done
		}
		if phase == "escalation_answered" {
			return "It answered about " + whom
		}
		return "What it decided about " + whom + " was carried out"
	case "resolution_failed":
		return sentence("What it decided about "+whom+" could not be carried out", why)
	case "delegation_queued":
		return "The repair of " + whom + " was handed to it"
	case "delegation_woke":
		return "It was called to take over the repair of " + whom
	case "delegation_failed":
		return sentence("It could not be called to take over the repair of "+whom, why)
	}
	return ""
}

func standingSummary(pl map[string]any) string {
	// A board.* trigger is the mailbox: the sender says more than the order.
	if IsMailboxWakeSubject(plString(pl, "trigger_subject")) {
		tp, _ := pl["trigger_payload"].(map[string]any)
		if from := strings.TrimSpace(plString(tp, "from")); from != "" {
			return "A message from " + truncate(from, 60) + " woke it"
		}
		return "A message woke it"
	}
	return sentence("A standing order woke it", plString(pl, "name"))
}

func retrySummary(pl map[string]any) string {
	text := "It tries again"
	if attempt, of := plInt(pl, "next_attempt"), plInt(pl, "max_attempts"); attempt > 0 && of > 0 {
		text += fmt.Sprintf(" (%d of %d)", attempt, of)
	}
	if ms := plInt(pl, "delay_ms"); ms >= 1000 {
		text += " in " + strconv.Itoa((ms+500)/1000) + " s"
	}
	return sentence(text, firstNonEmpty(plString(pl, "reason"), plString(pl, "error")))
}

func profileSummary(pl map[string]any) string {
	switch action := plString(pl, "action"); action {
	case "lifecycle_cycle_completed":
		done := plInt(pl, "completed_cycles")
		if of := plInt(pl, "max_cycles"); of > 0 {
			return fmt.Sprintf("It finished round %d of %d", done, of)
		}
		return "It finished round " + strconv.Itoa(done)
	case "retired":
		return sentence("It was retired", givenReason(pl))
	case "revived":
		return "It was brought back"
	case "paused":
		return "It was paused"
	case "resumed":
		return "It was resumed"
	}
	return "Its profile was changed"
}

// pausedTriggers says what went to sleep with it.
func pausedTriggers(pl map[string]any) string {
	return things(pl, ". Paused: ", []thing{
		{"standing_paused", "standing order", "standing orders"},
		{"schedules_paused", "schedule", "schedules"},
	})
}

func removalCleanup(pl map[string]any) string {
	return things(pl, ". Also removed: ", []thing{
		{"standing_removed", "standing order", "standing orders"},
		{"schedules_removed", "schedule", "schedules"},
		{"memories_forgotten", "private memory", "private memories"},
		{"authored_memories_forgotten", "memory it wrote", "memories it wrote"},
		{"configs_deleted", "setting", "settings"},
		{"workspaces_deleted", "workspace", "workspaces"},
	}) + things(pl, ". Put away: ", []thing{
		{"skills_archived", "skill", "skills"},
		{"subagents_retired", "helper", "helpers"},
	}) + things(pl, ". It can no longer use ", []thing{
		{"configs_access_pruned", "shared setting", "shared settings"},
	}) + things(pl, ". Kept: ", []thing{
		{"mailbox_messages_retained", "message", "messages"},
		{"workflow_refs_retained", "mention in a workflow", "mentions in workflows"},
		{"subagent_workflow_refs_retained", "mention of its helpers in a workflow", "mentions of its helpers in workflows"},
	})
}

type thing struct{ key, one, many string }

func things(pl map[string]any, lead string, of []thing) string {
	var out []string
	for _, t := range of {
		if n := plInt(pl, t.key); n > 0 {
			out = append(out, counted(n, t.one, t.many))
		}
	}
	if len(out) == 0 {
		return ""
	}
	return lead + strings.Join(out, ", ")
}

func IsMailboxWakeSubject(subject string) bool {
	return subject == "board" || strings.HasPrefix(subject, "board.")
}
