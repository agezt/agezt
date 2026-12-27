// SPDX-License-Identifier: MIT

package journal

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/event"
)

const (
	alertsWindow = 7 * 24 * time.Hour
	// maxPerKind keeps a flood of one kind from hiding the others.
	maxPerKind = 100
	// doctorSubject marks the repairs the daemon tries on its own; failed ones count.
	doctorSubject = "doctor.auto_repair"
	// droppedSubject marks a run that a restart cut off and that does not go on.
	droppedSubject = "run.resume.quarantined"
)

// alertKinds are the events that can be an alert. The console decides how each is
// worded (frontend/src/lib/alerts.ts), as it does for the live stream.
var alertKinds = []event.Kind{
	event.KindTaskFailed,
	event.KindBudgetExceeded,
	event.KindBudgetNearLimit,
	event.KindRateLimited,
	event.KindProviderBreakerOpen,
	event.KindChannelError,
	event.KindNetguardBlocked,
	event.KindHalt,
	event.KindObserverDelta,
	event.KindBriefingSent,
	event.KindWorkflowFailed,
	event.KindJournalRecovered,
	event.KindAnomalyDetected,
}

// AlertsOutput holds journal events, newest first. More says that the window holds
// older ones than these.
type AlertsOutput struct {
	Events []*event.Event `json:"events"`
	More   bool           `json:"more"`
}

type wireAlerts struct {
	Events []wireEvent `json:"events"`
	More   bool        `json:"more"`
}

// Alerts returns what went wrong in the last week.
func (s *Service) Alerts(context.Context, opapi.JournalReadRequest) (AlertsOutput, error) {
	out := AlertsOutput{Events: []*event.Event{}}
	texts := []string{doctorSubject}
	for _, k := range alertKinds {
		texts = append(texts, string(k))
	}
	perKind := map[event.Kind]int{}
	since := s.now().Add(-alertsWindow).UnixMilli()
	err := s.journal.RangeBackAny(texts, since, func(e *event.Event) bool {
		if e.TSUnixMS < since || !isAlert(e) {
			return true
		}
		if perKind[e.Kind] == maxPerKind {
			out.More = true
			return true
		}
		perKind[e.Kind]++
		out.Events = append(out.Events, e)
		return true
	})
	return out, err
}

// isAlert leaves out what only informs, so that it does not crowd out the rest.
func isAlert(e *event.Event) bool {
	var p struct {
		Phase       string `json:"phase"`
		Disposition string `json:"disposition"`
		Shutdown    bool   `json:"shutdown"`
		Runner      string `json:"runner"`
		Stale       bool   `json:"stale"`
		Reason      string `json:"reason"`
		Hints       struct {
			Severity string `json:"severity"`
		} `json:"hints"`
	}
	_ = json.Unmarshal(e.Payload, &p)
	if e.Subject == doctorSubject {
		return strings.HasSuffix(p.Phase, "failed") || p.Phase == "routing_force_exhausted_detected"
	}
	switch e.Kind {
	case event.KindObserverDelta:
		return p.Hints.Severity == "high" || p.Hints.Severity == "critical"
	case event.KindHalt:
		return !p.Shutdown // how every orderly stop ends
	case event.KindWorkflowFailed:
		return p.Runner != "manual" && !p.Stale // whoever starts one by hand sees how it ends
	case event.KindTaskFailed:
		// Somebody stopped it, or AGEZT ended: then it goes on by itself, or the one below says so.
		return p.Reason != "canceled"
	case event.KindAnomalyDetected:
		return e.Subject == droppedSubject
	case event.KindBriefingSent:
		return p.Disposition == "alert"
	}
	return slices.Contains(alertKinds, e.Kind)
}
