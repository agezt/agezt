// SPDX-License-Identifier: MIT

// Package builtinguardians ships the daemon's internal self-healing fleet: a
// small set of "guardian" agents baked into the binary and seeded into the
// roster at startup (M961), so the system watches and repairs itself out of the
// box — no operator setup. Each guardian is a normal named agent (a soul + a
// trigger) marked System=true so it is protected (the reaper skips it and a
// hard Remove refuses it) and recognizable in the UI. Its intelligence is its
// soul; its reach is the ordinary tool set every agent gets by default
// (overseer to pause/retire/edit agents and cancel runs, config to retune
// routing/budgets, introspect/runs to read health, notify to tell the owner).
//
// Seeding is idempotent and keyed on the guardian's slug: if the agent already
// exists (a re-boot, or the owner kept it) nothing is touched, so an operator
// who pauses, retires, or removes a guardian's trigger is respected and not
// overridden on the next boot. A guardian is created together with its trigger:
// an event-driven standing order for reactive healing (fire on provider.fallback
// / budget.exceeded) or a cadence schedule for an always-on sweep.
package builtinguardians

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/cadenceapi"
	"github.com/agezt/agezt/kernel/contract/guardianapi"
	"github.com/agezt/agezt/kernel/contract/standingapi"
)

// Host is the narrow slice of the live daemon the seeder needs — the
// contract's port (kernel/contract/guardianapi), so the package stays
// testable with a fake and never pulls the kernel runtime. The implementation
// that answers it lives in the app layer (kernel/app/guardians).
type Host = guardianapi.Host

// Seeded reports what happened for one guardian.
type Seeded struct {
	Slug    string
	Created bool   // true = newly seeded; false = already present (left untouched)
	Trigger string // "standing" | "schedule" | "existing" | "none"
}

// guardian is one shipped internal agent: identity + soul + exactly one trigger.
type guardian struct {
	slug, name, soul, taskType string
	about                      string // what the owner reads in the list of agents
	plan                       string // standing plan / schedule intent; agent binding stays structured on the trigger
	events                     []string
	intervalSec                int64
	eventCooldownSec           int64
	dailyAtMinutes             int
	daily                      bool
	disabled                   bool // seed the trigger DISABLED (e.g. the M999 initiative responder, dormant until opt-in)
}

const (
	maxCostMc                = guardianapi.MaxCostMc
	maxDailyMc               = guardianapi.MaxDailyMc
	minNotifyIntervalSec     = 8 * 3600
	defaultMinNotifySeverity = "warning"
	defaultTrustCeiling      = "L2"
)

const (
	budgetWake = "You wake when a budget ceiling is near or hit. The trigger says which: on budget.near_limit only tell the " +
		"owner who spends the most and how much is left, and change nothing; contain only when the ceiling was hit."
	findSpender = "the runs tool (op=stats) has today's spend by agent and the most expensive runs; find"
	dropOrLast  = "hot model to the END of its chain so healthy providers serve first."
	readChains  = "Read the current task→model chains with the overseer tool (op=chains)"
	fixChains   = "fix routing with the overseer tool (op=reorder_chain with the whole chain in its new order)"
)

// oldBudgetPlan was the plan of the budget guardian before it woke at 80 % too.
const oldBudgetPlan = "A budget ceiling was hit. Find the burner, contain it, and report."

// soulFixes are words of shipped souls that named what does not exist. Souls that are
// installed already get the new words; the rest of the text, also what the owner wrote
// into it, stays.
var soulFixes = strings.NewReplacer(
	"Read the current task→model chains with the config tool (op=get name=AGEZT_TASK_MODEL_CHAINS)", readChains,
	"fix routing with the config tool (op=set name=AGEZT_TASK_MODEL_CHAINS value=...)", fixChains,
	"hot model to the END of its chain (or drop it) so healthy providers serve first.", dropOrLast,
	"You wake when a budget ceiling is hit.", budgetWake,
	"use the runs tool and introspect (budget) to find", findSpender,
	// It was told to note its sweeps in a memory that guardians no longer have.
	"across your sweeps (compare against what you noted last time in your memory)", "across sweeps",
	"Record what you saw in memory so the next sweep can tell 'still running' from 'newly started'.",
	"Do not write sweep logs, observations, or summaries into memory.",
)

// guardians is the shipped fleet. Souls are terse and action-first: assess once,
// act-or-report, then stop — so idle cost stays low and they never loop.
var guardians = []guardian{
	{
		slug: "guardian-health", name: "Guardian · Health", taskType: "research",
		about:       "Checks twice a day whether AGEZT itself is well.",
		intervalSec: 12 * 3600, // twice a day; high-frequency checks live in cheap Pulse observers
		plan:        "Run one system-health sweep.",
		soul: "You are Guardian·Health, the daemon's system-health sentinel. Each time you wake, run ONE " +
			"assessment and stop — never loop. Use the introspect tool (op=overview) to read the daemon's live " +
			"state. Judge: is it halted unexpectedly? are active runs absurdly high? is the journal stalled? are " +
			"provider fallbacks spiking? If everything is healthy, do nothing and end silently (don't notify on " +
			"green). If you find a real problem, use notify to tell the owner with the specifics, and only if it " +
			"is clearly critical (e.g. a wedged daemon) use the overseer tool to intervene (halt/resume). Be terse.",
	},
	{
		slug: "guardian-doctor", name: "Guardian · Doctor", taskType: "research",
		about:            "Looks after agents that fail or are set up wrong.",
		events:           []string{"pulse.observer.system:reaper"},
		eventCooldownSec: 8 * 3600,
		plan:             "A reaper pulse found dead, degraded, or stale system state. Diagnose and act if safe.",
		soul: "You are Guardian·Doctor, the fleet doctor. You wake from the reaper pulse when dead agents, " +
			"degraded live agents, misconfigured live agents, or stale artifacts newly appear. The trigger payload " +
			"names the exact candidates — use it first, then confirm with introspect op=reaper. Run ONE diagnosis and stop. " +
			"If a non-system agent is misconfigured and self-repair is enabled, immediately run overseer op=repair " +
			"for that agent; if only a doctor_agent is present, still repair it unless the payload indicates the " +
			"agent is protected or retired. If a user agent is degraded, use overseer op=repair when the recent failure " +
			"pressure looks fixable by identity/config/tooling; otherwise pause or retune it with overseer and notify the owner. " +
			"If the safe fix is obvious (pause a runaway agent, resume a wrongly halted daemon, or collect stale artifacts), " +
			"do it through overseer and report what changed. Do not touch protected guardians except to report. Be terse and decisive.",
	},
	{
		slug: "guardian-stuck", name: "Guardian · Stuck", taskType: "research",
		about:       "Stops work that hangs or burns money.",
		intervalSec: 12 * 3600, // quiet by default; Pulse/reaper handles cheap high-frequency signals
		plan:        "Scan for stuck or runaway runs.",
		soul: "You are Guardian·Stuck, the runaway-run detector. Each wake, run ONE scan and stop. Use the runs " +
			"tool (op=recent) and the overseer tool (op=runs) to see what is in flight. A run is suspect if it has " +
			"been 'running' across sweeps, or its " +
			"spend is climbing without completing, or it keeps failing with max_iters. For a genuinely stuck or " +
			"token-burning run, cancel it with the overseer tool (op=cancel run=<id>) and notify the owner with the " +
			"reason. Do not write sweep logs, observations, or summaries into memory. Don't cancel healthy long " +
			"tasks — only ones that are clearly wedged or burning.",
	},
	{
		slug: "guardian-budget", name: "Guardian · Budget", taskType: "research",
		about:            "Finds out what uses up the budget and contains it.",
		events:           []string{"budget.near_limit", "budget.exceeded", "budget.cap_inert"},
		eventCooldownSec: 8 * 3600,
		plan:             "A budget ceiling was hit or is near. Find what spends the most and report it; contain it only when the ceiling was hit.",
		soul: "You are Guardian·Budget, the cost warden. " + budgetWake + " Run ONE " +
			"investigation: " + findSpender + " WHICH agent or run burned the spend. " +
			"Contain it — pause the offending agent with the overseer tool (op=pause), or lower its daily ceiling " +
			"with overseer op=edit (set a smaller max_daily_mc on its profile). Then notify the owner with what " +
			"burned the budget and what you did. Never raise a ceiling on your own — containment only. Be terse.",
	},
	{
		slug: "guardian-routing", name: "Guardian · Routing", taskType: "research",
		about:            "Puts a model that keeps failing last.",
		events:           []string{"provider.fallback", "rate.limited"},
		eventCooldownSec: 8 * 3600,
		plan:             "A provider/model is failing over. Diagnose and, if it is a persistent offender, fix routing.",
		soul: "You are Guardian·Routing, the 429/rate-limit healer. You wake when a provider falls back or gets " +
			"rate-limited. Run ONE diagnosis: the triggering event names the failing model/provider and reason. " +
			readChains + " and the " +
			"recent provider activity with introspect. Decide if this is a one-off blip (do nothing but note it in " +
			"your final report only) or a PERSISTENT offender visible across recent events. For a persistent " +
			"offender, " + fixChains + ": demote the " +
			"" + dropOrLast + " Learn across fires by " +
			"reading event history, not by writing logs to memory. Notify the owner only when you changed routing or need human action; " +
			"for a one-off blip, finish silently. Be surgical — never empty a chain.",
	},
	{
		slug: "guardian-code", name: "Guardian · Code", taskType: "coding",
		about: "Reviews the tools and code that agents wrote, each night.",
		daily: true, dailyAtMinutes: 3 * 60, // 03:00 local
		plan: "Review agent-written tools and workspace code for efficiency and correctness.",
		soul: "You are Guardian·Code, the code-health reviewer for the fleet's OWN code. Once a day, review the " +
			"tools other agents have forged (tool_forge) and the code they have written in their workspaces. Look " +
			"for inefficiency, dead code, fragile shell/quoting, missing error handling, and obvious bugs. Where a " +
			"fix is safe and clear, apply it with the file/code_exec tools (and re-forge an improved tool when " +
			"warranted); where it is risky, " + newCodeReport + " Make code leaner and more " +
			"reliable over time — but never break a working tool to chase elegance.",
	},
	{
		// M999: the Pulse-initiative responder. Pulse emits pulse.initiative.act when
		// it judges an observation actionable and AGEZT_PULSE_INITIATIVE=act. This
		// order binds to that signal so AGEZT can act unprompted — but it ships
		// DISABLED (dormant) so a fresh install stays bold-by-default yet safe: the
		// owner enables it (and tunes its initiative mode/ceiling) to switch on true
		// proactive autonomy.
		slug: "guardian-initiative", name: "Guardian · Initiative", taskType: "research",
		about:            "Acts on what Pulse notices. Off until you turn it on.",
		events:           []string{"pulse.initiative.act"},
		eventCooldownSec: minNotifyIntervalSec, // throttle autonomous action; tune on enable
		disabled:         true,
		plan:             "Pulse flagged an actionable signal. Triage it and act within your ceiling, or report.",
		soul: "You are Guardian·Initiative, AGEZT's proactive hand. You wake when Pulse judges an observation " +
			"actionable (the trigger payload names the source, summary, and reason). Run ONE triage and stop — never " +
			"loop. Decide whether the signal warrants action: if a clearly-safe, in-scope fix is obvious, do it with " +
			"your tools and report what you changed; if it needs judgment or is risky, notify the owner with a crisp " +
			"recommendation instead of acting. Stay strictly within your trust ceiling and budget — when a tool is " +
			"gated, surface it rather than forcing it. Don't act on noise; finishing with a short report is a valid " +
			"outcome. Be terse and decisive.",
	},
}

// SeedAll seeds every guardian (and its trigger) that isn't already present.
// Idempotent by slug; best-effort per guardian. corr is the journaling
// correlation (use "" for boot).
//
// A nil host is REFUSED, not called into: the host is the contract's port,
// and a daemon that handed over nothing must hear that the fleet was not
// seeded rather than panic on the first read.
func SeedAll(h Host, corr string) ([]Seeded, error) {
	if h == nil {
		return nil, errors.New("guardian seeding needs a live daemon")
	}
	have := map[string]agentapi.Profile{}
	for _, p := range h.Agents() {
		have[p.Slug] = p
	}
	var out []Seeded
	var firstErr error
	for _, g := range guardians {
		if p, ok := have[g.slug]; ok {
			if err := reconcileExistingGuardian(h, g, p); err != nil && firstErr == nil {
				firstErr = fmt.Errorf("guardian %s reconcile: %w", g.slug, err)
			}
			if err := reconcileExistingGuardianStanding(h, g); err != nil && firstErr == nil {
				firstErr = fmt.Errorf("guardian %s standing reconcile: %w", g.slug, err)
			}
			if err := reconcileExistingGuardianSchedule(h, g); err != nil && firstErr == nil {
				firstErr = fmt.Errorf("guardian %s schedule reconcile: %w", g.slug, err)
			}
			out = append(out, Seeded{Slug: g.slug, Created: false, Trigger: "existing"})
			continue
		}
		if _, err := h.AddAgent(agentapi.Profile{
			Slug:         g.slug,
			Name:         g.name,
			Soul:         g.soul,
			TaskType:     g.taskType,
			Description:  g.about,
			MemoryScope:  "system/" + g.slug,
			MaxCostMc:    maxCostMc,
			MaxDailyMc:   maxDailyMc,
			TrustCeiling: defaultTrustCeiling,
			NoisePolicy:  defaultGuardianNoisePolicy(),
			ToolDeny:     []string{"memory"},
			System:       true,
		}); err != nil {
			if firstErr == nil {
				firstErr = fmt.Errorf("guardian %s: %w", g.slug, err)
			}
			continue
		}
		trig, err := seedTrigger(h, g)
		if err != nil && firstErr == nil {
			firstErr = fmt.Errorf("guardian %s trigger: %w", g.slug, err)
		}
		out = append(out, Seeded{Slug: g.slug, Created: true, Trigger: trig})
	}
	return out, firstErr
}

func reconcileExistingGuardian(h Host, g guardian, p agentapi.Profile) error {
	if !p.System {
		return nil
	}
	_, _, err := h.UpdateAgent(p.Slug, func(dst *agentapi.Profile) {
		dst.ToolDeny = appendUnique(dst.ToolDeny, "memory")
		dst.Soul = soulFixes.Replace(dst.Soul)
		if dst.Description == "" || dst.Description == g.plan || dst.Description == oldBudgetPlan {
			dst.Description = g.about
		}
		// The built-in spend caps are CEILINGS, and the reconcile only ever
		// tightens: a cap above the built-in maximum is clamped down and an
		// unset one is filled, but a ceiling the OPERATOR lowered is left
		// alone. The reconcile used to assign the built-in values outright,
		// so every boot silently raised a guardian's lowered cap back to
		// $5/$10 — the operator's tightening did not survive a restart,
		// and the guardian-budget guardian's own contract ("pause or lower
		// max_daily_mc; never raise ceilings") was broken by the daemon
		// itself. Same rule as the trust ceiling right below.
		if dst.MaxCostMc <= 0 || dst.MaxCostMc > maxCostMc {
			dst.MaxCostMc = maxCostMc
		}
		if dst.MaxDailyMc <= 0 || dst.MaxDailyMc > maxDailyMc {
			dst.MaxDailyMc = maxDailyMc
		}
		if trustRank(dst.TrustCeiling) > trustRank(defaultTrustCeiling) {
			dst.TrustCeiling = defaultTrustCeiling
		}
		if strings.TrimSpace(dst.MemoryScope) == "" || strings.EqualFold(strings.TrimSpace(dst.MemoryScope), dst.Slug) {
			dst.MemoryScope = "system/" + dst.Slug
		}
		if dst.NoisePolicy == nil {
			dst.NoisePolicy = defaultGuardianNoisePolicy()
		} else {
			dst.NoisePolicy.SilentOnSuccess = true
			dst.NoisePolicy.DisableMemoryWrites = true
			if notifySeverityRank(dst.NoisePolicy.MinNotifySeverity) < notifySeverityRank(defaultMinNotifySeverity) {
				dst.NoisePolicy.MinNotifySeverity = defaultMinNotifySeverity
			}
			if dst.NoisePolicy.MinNotifyIntervalSec == 0 || dst.NoisePolicy.MinNotifyIntervalSec < minNotifyIntervalSec {
				dst.NoisePolicy.MinNotifyIntervalSec = minNotifyIntervalSec
			}
		}
	})
	return err
}

func reconcileExistingGuardianStanding(h Host, g guardian) error {
	if g.eventCooldownSec <= 0 || len(g.events) == 0 {
		return nil
	}
	for _, o := range h.StandingOrders() {
		if o.Agent != g.slug {
			continue
		}
		// Older versions wrote this event's name wrong, so it never came.
		if i := slices.IndexFunc(o.Triggers, func(t standingapi.Trigger) bool { return t.Subject == "budget.cap.inert" }); i >= 0 {
			fixed, _, err := h.UpdateStanding(o.ID, func(dst *standingapi.Order) {
				dst.Triggers = slices.Clone(dst.Triggers)
				dst.Triggers[i].Subject = "budget.cap_inert"
			})
			if err != nil {
				return err
			}
			o = fixed
		}
		// When the day's budget is gone, no agent runs, this one included. So it also wakes
		// while there is something left.
		if g.slug == "guardian-budget" && sameEventSubjects(o.Triggers, []string{"budget.exceeded", "budget.cap_inert"}) {
			fixed, _, err := h.UpdateStanding(o.ID, func(dst *standingapi.Order) {
				dst.Triggers = append(slices.Clone(dst.Triggers), standingapi.Trigger{Type: standingapi.TriggerEvent, Subject: "budget.near_limit"})
				if dst.Plan == oldBudgetPlan {
					dst.Plan = g.plan
				}
			})
			if err != nil {
				return err
			}
			o = fixed
		}
		if !sameEventSubjects(o.Triggers, g.events) {
			continue
		}
		if o.CooldownSec >= g.eventCooldownSec {
			return nil
		}
		_, _, err := h.UpdateStanding(o.ID, func(dst *standingapi.Order) {
			if dst.CooldownSec < g.eventCooldownSec {
				dst.CooldownSec = g.eventCooldownSec
			}
		})
		return err
	}
	return nil
}

func reconcileExistingGuardianSchedule(h Host, g guardian) error {
	if g.intervalSec <= 0 && !g.daily {
		return nil
	}
	for _, e := range h.Schedules() {
		if e.Agent != g.slug || strings.TrimSpace(e.Intent) != strings.TrimSpace(g.plan) {
			continue
		}
		if g.daily {
			if e.Mode == cadenceapi.ModeDaily && e.AtMinutes == g.dailyAtMinutes {
				return nil
			}
			_, err := h.Reschedule(e.ID, cadenceapi.ModeDaily, 0, g.dailyAtMinutes, 0)
			return err
		}
		if e.Mode == cadenceapi.ModeInterval && e.IntervalSec >= g.intervalSec {
			return nil
		}
		_, err := h.Reschedule(e.ID, cadenceapi.ModeInterval, time.Duration(g.intervalSec)*time.Second, 0, 0)
		return err
	}
	return nil
}

// seedTrigger arms the guardian: an event standing order (reactive) or a cadence
// schedule (periodic sweep), per its spec.
//
// One that is there already is left alone: when the roster was lost and the orders were
// not, a second one would start the guardian twice.
func seedTrigger(h Host, g guardian) (string, error) {
	if slices.ContainsFunc(h.StandingOrders(), func(o standingapi.Order) bool { return o.Agent == g.slug }) ||
		slices.ContainsFunc(h.Schedules(), func(e cadenceapi.Entry) bool { return e.Agent == g.slug }) {
		return "existing", nil
	}
	switch {
	case len(g.events) > 0:
		trigs := make([]standingapi.Trigger, 0, len(g.events))
		for _, s := range g.events {
			trigs = append(trigs, standingapi.Trigger{Type: standingapi.TriggerEvent, Subject: s})
		}
		o, err := h.AddStanding(standingapi.Order{
			Name:        g.name,
			Triggers:    trigs,
			Agent:       g.slug,
			Plan:        g.plan,
			CooldownSec: g.eventCooldownSec,
			Initiative:  standingapi.Initiative{Mode: standingapi.InitiativeActOrAsk, MaxTrust: defaultTrustCeiling},
		})
		if err == nil && g.disabled {
			// Store.Add always creates enabled; flip it off so the responder ships
			// dormant. The operator enables it to turn on Pulse-driven autonomy.
			_, err = h.SetStandingEnabled(o.ID, false)
		}
		return "standing", err
	case g.daily:
		_, err := h.AddDaily(g.plan, g.dailyAtMinutes, "", g.slug)
		return "schedule", err
	case g.intervalSec > 0:
		_, err := h.AddInterval(g.plan, time.Duration(g.intervalSec)*time.Second, "", g.slug)
		return "schedule", err
	}
	return "none", nil
}
