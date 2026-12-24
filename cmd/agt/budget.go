// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"strconv"
	"strings"
	"time"

	dialpkg "github.com/agezt/agezt/cmd/agt/dial"
	"github.com/agezt/agezt/cmd/agt/format"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

// cmdBudget implements `agt budget` and `agt budget --json`.
// Calls opapi.Budget and renders the governor's current spend
// snapshot — global ceiling + per-task-type caps from M1.zz.
//
// Default output is a small table; --json passes the raw shape
// straight through for jq / CI pipelines.
func cmdBudget(args []string, stdout, stderr io.Writer) int {
	if len(args) > 0 && args[0] == "check" {
		return cmdBudgetCheck(args[1:], stdout, stderr)
	}
	if len(args) > 0 && args[0] == "set" {
		return cmdBudgetSet(args[1:], stdout, stderr)
	}
	asJSON := false
	for _, a := range args {
		switch a {
		case "--json":
			asJSON = true
		case "-h", "--help":
			fmt.Fprintf(stdout, "usage: %s budget [check|set] [--json]\n", brand.CLI)
			fmt.Fprintf(stdout, "show current-day spend vs daily ceiling + per-task-type caps\n")
			fmt.Fprintf(stdout, "  check [--task-type <t>]  report remaining headroom before a run (exit 3 if exhausted)\n")
			fmt.Fprintf(stdout, "  set <amount|0|off>       adjust the global daily ceiling at runtime ($, 0/off = unlimited)\n")
			return 0
		default:
			fmt.Fprintf(stderr, "%s budget: unexpected arg %q\n", brand.CLI, a)
			return 2
		}
	}

	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.Budget, nil)
	if err != nil {
		fmt.Fprintf(stderr, "%s budget: %v\n", brand.CLI, err)
		return 1
	}

	if asJSON {
		enc := json.NewEncoder(stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(res)
		return 0
	}

	utcDate, _ := res["utc_date"].(string)
	spent := mcFromAny(res["spent_mc"])
	ceiling := mcFromAny(res["ceiling_mc"])

	fmt.Fprintf(stdout, "as of %s UTC\n\n", utcDate)
	fmt.Fprintf(stdout, "  global   %s spent", fmtUSD(spent))
	if ceiling > 0 {
		fmt.Fprintf(stdout, " / %s ceiling (%s%%)",
			fmtUSD(ceiling), pct(spent, ceiling))
	} else {
		fmt.Fprintf(stdout, " (no ceiling)")
	}
	fmt.Fprintln(stdout)

	// Spend-protection posture (M194): whether unpriced models are refused or
	// silently charged $0. The latter is a quiet budget-bypass surface, so it's
	// worth showing alongside the spend line.
	if strict, _ := res["strict_pricing"].(bool); strict {
		fmt.Fprintln(stdout, "  pricing  strict: models with no known price are refused")
	} else {
		fmt.Fprintf(stdout, "  pricing  lax: unpriced models are charged a fallback rate (set %sPRICING_STRICT=on to refuse)\n", brand.EnvPrefix)
	}

	rows, _ := res["per_task"].([]any)
	if len(rows) == 0 {
		fmt.Fprintln(stdout, "\n  no per-task-type caps configured (AGEZT_TASK_BUDGETS)")
		return 0
	}
	fmt.Fprintln(stdout, "\n  per task type:")
	for _, row := range rows {
		r, _ := row.(map[string]any)
		tt, _ := r["task_type"].(string)
		s := mcFromAny(r["spent_mc"])
		cap := mcFromAny(r["ceiling_mc"])
		fmt.Fprintf(stdout, "    %-16s %s / %s (%s%%)\n",
			tt, fmtUSD(s), fmtUSD(cap), pct(s, cap))
	}
	return 0
}

// cmdBudgetSet implements `agt budget set <amount>` (M607): adjust the global
// daily spend ceiling at runtime. The amount is an operator-facing DOLLAR value
// ("25", "$1.50") converted to microcents; "0" or "off" sets unlimited. Prints
// the post-set snapshot so the operator immediately sees the new ceiling. The
// primary token is required (the control plane forbids tenant tokens here).
func cmdBudgetSet(args []string, stdout, stderr io.Writer) int {
	asJSON := false
	var amount string
	for _, a := range args {
		switch {
		case a == "--json":
			asJSON = true
		case a == "-h" || a == "--help":
			fmt.Fprintf(stdout, "usage: %s budget set <amount|0|off> [--json]\n", brand.CLI)
			fmt.Fprintf(stdout, "adjust the global daily spend ceiling at runtime\n")
			fmt.Fprintf(stdout, "  <amount>  dollars, e.g. 25 or $1.50\n")
			fmt.Fprintf(stdout, "  0 | off   remove the ceiling (unlimited)\n")
			return 0
		case strings.HasPrefix(a, "-"):
			fmt.Fprintf(stderr, "%s budget set: unexpected flag %q\n", brand.CLI, a)
			return 2
		case amount == "":
			amount = a
		default:
			fmt.Fprintf(stderr, "%s budget set: unexpected arg %q\n", brand.CLI, a)
			return 2
		}
	}
	if amount == "" {
		fmt.Fprintf(stderr, "%s budget set: missing amount (e.g. %s budget set 25, or 0/off for unlimited)\n", brand.CLI, brand.CLI)
		return 2
	}

	var ceilingMC int64
	if amount == "off" || amount == "unlimited" {
		ceilingMC = 0
	} else {
		mc, err := usdToMicrocents(amount)
		if err != nil {
			fmt.Fprintf(stderr, "%s budget set: %v\n", brand.CLI, err)
			return 2
		}
		ceilingMC = mc
	}

	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.BudgetSet, map[string]any{"ceiling_mc": ceilingMC})
	if err != nil {
		fmt.Fprintf(stderr, "%s budget set: %v\n", brand.CLI, err)
		return 1
	}

	if asJSON {
		enc := json.NewEncoder(stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(res)
		return 0
	}

	ceiling := mcFromAny(res["ceiling_mc"])
	spent := mcFromAny(res["spent_mc"])
	if ceiling > 0 {
		fmt.Fprintf(stdout, "daily ceiling set to %s (spent %s today, %s%%)\n",
			fmtUSD(ceiling), fmtUSD(spent), pct(spent, ceiling))
	} else {
		fmt.Fprintf(stdout, "daily ceiling removed — unlimited spend (spent %s today)\n", fmtUSD(spent))
	}
	if note, _ := res["note"].(string); note != "" {
		fmt.Fprintf(stdout, "note: %s\n", note)
	}
	return 0
}

// mcFromAny extracts an int64-microcents value from a JSON-decoded
// `any`. JSON numbers decode as float64, so a direct cast loses
// precision past ~2^53 microcents (~$90k); we accept that — the
// daily ceiling never reaches that magnitude. Returns 0 for
// missing/wrong-type values rather than erroring, since the caller
// is rendering a display and partial data is better than blank.
func mcFromAny(v any) int64 {
	switch n := v.(type) {
	case float64:
		return int64(n)
	case int64:
		return n
	case int:
		return int64(n)
	}
	return 0
}

// fmtUSD formats a microcents value as $X.XXXX. Matches the
// planner-cost formatter so operators see the same precision
// across budget and plan-cost output.
func fmtUSD(microcents int64) string {
	dollars := float64(microcents) / 1e9
	return fmt.Sprintf("$%.4f", dollars)
}

// usdToMicrocents converts a dollar string ("0.01", "1.5", "$0.25") to int64
// microcents — the inverse of fmtUSD's scale ($1 = 1e9 microcents). Rejects
// negative or unparseable input. Used by cost filters that take a USD threshold
// (M125), so an operator types dollars, not the internal microcents unit.
func usdToMicrocents(s string) (int64, error) {
	s = strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(s), "$"))
	d, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return 0, fmt.Errorf("want a dollar amount like 0.01, got %q", s)
	}
	if math.IsNaN(d) || math.IsInf(d, 0) {
		return 0, fmt.Errorf("want a finite dollar amount, got %q", s)
	}
	if d < 0 {
		return 0, fmt.Errorf("must be >= 0, got %q", s)
	}
	mc := d*1e9 + 0.5
	// int64(float64) is undefined when the value overflows int64, so reject an
	// out-of-range amount rather than storing a garbage (possibly negative) cap.
	if mc >= math.MaxInt64 {
		return 0, fmt.Errorf("amount too large, got %q", s)
	}
	return int64(mc), nil
}

// pct is a shim → format.Percent (Day 8 extraction).
func pct(spent, cap int64) string { return format.Percent(spent, cap) }
