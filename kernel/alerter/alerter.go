// SPDX-License-Identifier: MIT

package alerter

// Provenance: Alerter: Level type + ParseLevel + Alert type + Classify + Config +
//             Notifier + Start (lifecycle + classification). Code extracted from
//             alerter.go during the Day-133 god-file split. Public API unchanged.

import (
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/agezt/agezt/internal/strutil"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/pulse"
)

// Level ranks alert severity. Mirrors the console's classifier
// (frontend/src/lib/alerts.ts): info signals exist but never notify.
type Level int

const (
	LevelInfo Level = iota
	LevelWarning
	LevelCritical
)

// String renders the level for status lines and tests.
func (l Level) String() string {
	switch l {
	case LevelCritical:
		return "critical"
	case LevelWarning:
		return "warning"
	default:
		return "info"
	}
}

// ParseLevel reads a minimum-level config value. Only "critical" narrows the
// gate; anything else (including empty) means warning-and-up, the default.
func ParseLevel(s string) Level {
	if strings.EqualFold(strings.TrimSpace(s), "critical") {
		return LevelCritical
	}
	return LevelWarning
}

// Alert is one classified proactive signal.
type Alert struct {
	Kind   event.Kind
	Level  Level
	Title  string
	Detail string
	Source string
}

// Classify maps an event to an Alert, or ok=false when the event is not a
// notify-worthy proactive signal. The kinds and severities mirror the console's
// Alerts view exactly (warning/critical only — the badge-worthy set).
func Classify(ev *event.Event) (Alert, bool) {
	if ev == nil {
		return Alert{}, false
	}
	p := payloadMap(ev.Payload)
	if strings.EqualFold(strings.TrimSpace(ev.Subject), "doctor.auto_repair") {
		title := failedRepair(p)
		if title == "" {
			return Alert{}, false
		}
		detail := firstStr(p, "error", "reason", "resolution_summary")
		if detail == "" {
			detail = "No reason was given."
		}
		return Alert{Kind: ev.Kind, Level: LevelWarning, Title: title,
			Detail: strutil.Ellipsis(detail, 300, "…"), Source: "doctor"}, true
	}
	switch ev.Kind {
	case event.KindTaskFailed:
		return Alert{Kind: ev.Kind, Level: LevelWarning, Title: "A run failed",
			Detail: strutil.Ellipsis(firstStr(p, "error", "reason"), 300, "…"), Source: "run"}, true
	case event.KindNetguardBlocked:
		src := str(p, "tool")
		if src == "" {
			src = "egress"
		}
		return Alert{Kind: ev.Kind, Level: LevelWarning, Title: "A connection was blocked",
			Detail: joinNonEmpty(" — ", str(p, "ip"), str(p, "reason")), Source: src}, true
	case event.KindBudgetExceeded:
		return Alert{Kind: ev.Kind, Level: LevelCritical, Title: "A spending limit is reached",
			Detail: budgetDetail(p), Source: "budget"}, true
	case event.KindBudgetNearLimit:
		return Alert{Kind: ev.Kind, Level: LevelWarning, Title: "A daily budget is almost used up",
			Detail: budgetDetail(p), Source: "budget"}, true
	case event.KindRateLimited:
		return Alert{Kind: ev.Kind, Level: LevelWarning, Title: "A provider asks for fewer requests",
			Detail: str(p, "provider"), Source: "provider"}, true
	case event.KindProviderBreakerOpen:
		return Alert{Kind: ev.Kind, Level: LevelWarning, Title: "A provider keeps failing",
			Detail: joinNonEmpty(" — ", str(p, "provider"), strutil.Ellipsis(str(p, "reason"), 300, "…")), Source: "provider"}, true
	case event.KindChannelError:
		return Alert{Kind: ev.Kind, Level: LevelWarning, Title: "A channel has a problem",
			Detail: joinNonEmpty(" — ", str(p, "channel"), strutil.Ellipsis(str(p, "error"), 300, "…")), Source: "channel"}, true
	case event.KindHalt:
		if stopping, _ := p["shutdown"].(bool); stopping { // how every orderly stop ends
			return Alert{}, false
		}
		return Alert{Kind: ev.Kind, Level: LevelCritical, Title: "Everything is stopped",
			Detail: str(p, "reason"), Source: "kernel"}, true
	case event.KindApprovalRequested:
		// A run is BLOCKED on the operator's decision (M922). Easy to miss on the
		// Approvals tab, so push it to the channel like any warning — the agent
		// stalls until you grant or deny.
		return Alert{Kind: ev.Kind, Level: LevelWarning, Title: "An agent waits for your approval",
			Detail: joinNonEmpty(" — ", firstStr(p, "capability", "tool_name"), str(p, "reason")), Source: "approval"}, true
	}
	return Alert{}, false
}

// budgetDetail says whose limit it is and how much of it is spent.
func budgetDetail(p map[string]any) string {
	spent, _ := p["spent_microcents"].(float64)
	ceiling, _ := p["ceiling_microcents"].(float64)
	if ceiling <= 0 {
		return ""
	}
	return joinNonEmpty(" — ", firstStr(p, "agent", "task_type"), fmt.Sprintf("$%.2f of $%.2f today", spent/1e9, ceiling/1e9))
}

// failedRepair says which step of a repair went wrong, or nothing for a step that
// is no reason to call a person. The console words them the same way
// (frontend/src/lib/repair.ts).
func failedRepair(p map[string]any) string {
	who := func(key, otherwise string) string {
		if name := strings.TrimSpace(str(p, key)); name != "" {
			return name
		}
		return otherwise
	}
	agent := who("agent", "an agent")
	switch phase := strings.ToLower(strings.TrimSpace(str(p, "phase"))); phase {
	case "routing_force_exhausted_detected":
		return "The models chosen for " + agent + " failed again and again"
	case "routing_rollback_failed":
		return "The former models of " + agent + " could not be put back"
	case "escalation_failed":
		return who("target_agent", "Its manager") + " could not be called to help " + agent
	case "resolution_failed":
		return "What " + who("target_agent", "its manager") + " decided about " + agent + " could not be carried out"
	case "delegation_failed":
		return who("delegate_to", "Another agent") + " could not be called to take over the repair of " + agent
	case "failed":
		switch strings.ToLower(strings.TrimSpace(str(p, "mode"))) {
		case "degraded":
			return "A doctor could not repair " + agent
		case "routing":
			return "Other models could not be set for " + agent
		}
		return "The settings of " + agent + " could not be repaired"
	default:
		if strings.HasSuffix(phase, "failed") {
			return "A repair of " + agent + " failed"
		}
	}
	return ""
}

// Config tunes the notifier. Zero values get safe defaults (see normalize).
type Config struct {
	// MinLevel gates delivery: LevelWarning (default) sends warnings and
	// criticals; LevelCritical sends criticals only.
	MinLevel Level
	// Cooldown suppresses repeats of the same alert (kind + correlation)
	// within the window. Default 5m.
	Cooldown time.Duration
	// MaxPerWindow caps total deliveries inside Window — a flood of distinct
	// failures must not turn a channel into a siren. Default 12.
	MaxPerWindow int
	// Window is the trailing window MaxPerWindow is measured over. Default 10m.
	Window time.Duration
	// Mute (M815) is a daily quiet window during which alerts are suppressed
	// (the operator silences pings overnight even though they're high
	// priority). Disabled by default. CRITICAL alerts still break through —
	// a budget blowout or a halt at 3am is exactly what the owner DOES want
	// to hear; only warnings honour the mute.
	Mute pulse.QuietHours
	// MuteSources (M815) is the set of alert sources to drop entirely
	// (per-category routing: e.g. mute noisy "provider" rate-limit pings
	// while keeping "budget" and "kernel"). Matched case-insensitively
	// against Alert.Source. A critical from a muted source is still
	// suppressed — muting a category means "I never want these".
	MuteSources map[string]bool
}

func (c Config) normalize() Config {
	if c.Cooldown <= 0 {
		c.Cooldown = 5 * time.Minute
	}
	if c.MaxPerWindow <= 0 {
		c.MaxPerWindow = 12
	}
	if c.Window <= 0 {
		c.Window = 10 * time.Minute
	}
	if c.MinLevel < LevelWarning {
		c.MinLevel = LevelWarning
	}
	return c
}

// Notifier classifies events and delivers gated briefs to a sink. Safe for
// concurrent use; Start runs one goroutine but tests drive Handle directly.
type Notifier struct {
	cfg  Config
	sink pulse.BriefSink
	now  func() time.Time

	mu       sync.Mutex
	lastSent map[string]time.Time // dedup: kind+correlation → last delivery
	recent   []time.Time          // rate cap: deliveries inside the window
}

// New builds a Notifier. sink must be non-nil.
func New(sink pulse.BriefSink, cfg Config) *Notifier {
	return &Notifier{cfg: cfg.normalize(), sink: sink, now: time.Now,
		lastSent: map[string]time.Time{}}
}

// Handle classifies one event and, when it passes the level/source/mute/
// dedup/rate gates, delivers it. Returns true when a brief was delivered.
func (n *Notifier) Handle(ev *event.Event) bool {
	a, ok := Classify(ev)
	if !ok || a.Level < n.cfg.MinLevel {
		return false
	}
	p := payloadMap(ev.Payload)
	// Per-source routing (M815): a muted category never notifies, at any level.
	if n.cfg.MuteSources != nil && a.Source != "" &&
		n.cfg.MuteSources[strings.ToLower(a.Source)] {
		return false
	}
	now := n.now()
	// Mute window (M815): warnings are held during the quiet window; criticals
	// always break through — that's the whole point of a critical.
	if a.Level < LevelCritical && n.cfg.Mute.Active(now) {
		return false
	}
	key := dedupeKey(a, ev, p)
	n.mu.Lock()
	if last, seen := n.lastSent[key]; seen && now.Sub(last) < n.cfg.Cooldown {
		n.mu.Unlock()
		return false
	}
	// Prune the rate window, then check the cap.
	cut := now.Add(-n.cfg.Window)
	kept := n.recent[:0]
	for _, t := range n.recent {
		if t.After(cut) {
			kept = append(kept, t)
		}
	}
	n.recent = kept
	if len(n.recent) >= n.cfg.MaxPerWindow {
		n.mu.Unlock()
		return false
	}
	n.recent = append(n.recent, now)
	n.lastSent[key] = now
	if len(n.lastSent) > 4096 { // bound the dedup map across a long daemon life
		for k, t := range n.lastSent {
			if now.Sub(t) >= n.cfg.Cooldown {
				delete(n.lastSent, k)
			}
		}
	}
	n.mu.Unlock()
	_ = n.sink.Deliver(brief(a, ev)) // a channel outage must not wedge the watcher
	return true
}

// ParseMuteSources reads a comma/space-separated source list ("provider,
// egress") into the lowercase set Config.MuteSources expects. Empty → nil.
func ParseMuteSources(s string) map[string]bool {
	out := map[string]bool{}
	for _, f := range strings.FieldsFunc(s, func(r rune) bool { return r == ',' || r == ' ' }) {
		out[strings.ToLower(strings.TrimSpace(f))] = true
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

// brief renders an Alert as a Pulse brief. DispAlert is the "send now, high
// priority" disposition — these are exactly the signals that should break
// through digests and quiet hours.
