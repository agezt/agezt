// SPDX-License-Identifier: MIT

package governor

import (
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/event"
)

// microcentsPerDollar is the unit every ledger and ceiling here is kept in.
const microcentsPerDollar = 1_000_000_000

// ParseDailyCeiling reads the daily limit the owner keeps, in dollars. Blank is
// the default limit; only an explicit 0 means there is none.
func ParseDailyCeiling(s string) (int64, error) {
	s = strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(s), "$"))
	if s == "" {
		return DefaultDailyCeilingMicrocents, nil
	}
	d, err := strconv.ParseFloat(s, 64)
	if err != nil || math.IsNaN(d) || d < 0 || d*microcentsPerDollar >= math.MaxInt64 {
		return 0, fmt.Errorf("want a dollar amount like 20 or 1.50, got %q", s)
	}
	return int64(math.Round(d * microcentsPerDollar)), nil
}

// FormatDailyCeiling is the text ParseDailyCeiling reads back.
func FormatDailyCeiling(microcents int64) string {
	return strconv.FormatFloat(float64(microcents)/microcentsPerDollar, 'f', -1, 64)
}

// RestoreSpend adds what the journal says was spent today, so that a restart does
// not start the day's limits over. rangeBack is the journal's own newest-first
// read. Call it once, before the first run.
func (g *Governor) RestoreSpend(rangeBack func(text string, sinceMS int64, fn func(*event.Event) bool) error) error {
	g.mu.Lock()
	g.rolloverIfNeededLocked()
	day := g.today
	g.mu.Unlock()
	midnight, err := time.Parse(time.DateOnly, day)
	if err != nil {
		return err
	}
	since := midnight.UnixMilli()

	var total int64
	byTask, byAgent := map[string]int64{}, map[string]int64{}
	err = rangeBack(string(event.KindBudgetConsumed), since, func(e *event.Event) bool {
		if e.Kind != event.KindBudgetConsumed || e.TSUnixMS < since {
			return true
		}
		var p struct {
			Cost     int64  `json:"cost_microcents"`
			TaskType string `json:"task_type"`
			Agent    string `json:"agent"`
		}
		if json.Unmarshal(e.Payload, &p) != nil || p.Cost <= 0 {
			return true
		}
		total += p.Cost
		if p.TaskType != "" {
			byTask[p.TaskType] += p.Cost
		}
		if p.Agent != "" {
			byAgent[p.Agent] += p.Cost
		}
		return true
	})
	if err != nil {
		return err
	}

	g.mu.Lock()
	defer g.mu.Unlock()
	g.rolloverIfNeededLocked()
	if g.today != day { // midnight passed meanwhile
		return nil
	}
	g.spentToday.Add(total)
	for k, v := range byTask {
		g.spentByTaskToday[k] += v
	}
	for k, v := range byAgent {
		g.spentByAgentToday[k] += v
	}
	return nil
}

// nearLimit reports whether this cost took the day's spend over 80 % of the
// ceiling. It is true once per day and scope, because the spend only grows.
func nearLimit(spent, cost, ceiling int64) bool {
	at := ceiling - ceiling/5
	return ceiling > 0 && spent >= at && spent-cost < at
}

func (g *Governor) warnNearLimit(req llm.CompletionRequest, scope string, spent, ceiling int64) {
	payload := map[string]any{
		"scope":              scope,
		"spent_microcents":   spent,
		"ceiling_microcents": ceiling,
	}
	if scope == "agent" {
		payload["agent"] = req.Agent
	}
	g.publish(event.Spec{
		Subject:       "governor.budget",
		Kind:          event.KindBudgetNearLimit,
		Actor:         "governor",
		CorrelationID: req.CorrelationID,
		Payload:       payload,
	})
}
