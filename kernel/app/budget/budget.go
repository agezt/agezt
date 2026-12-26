// SPDX-License-Identifier: MIT

// Package budget owns the operator's view of the governor's daily spend: the
// snapshot behind `agt budget` and the console's budget panel, and the runtime
// knob that adjusts the global daily ceiling (M607).
package budget

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"reflect"
	"sort"
	"strconv"
	"strings"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/platform/schema"
)

// TaskSnapshot is one configured per-task-type cap and today's spend against it.
type TaskSnapshot struct {
	TaskType        string
	SpentMicrocents int64
	CapMicrocents   int64
}

// Snapshot is the governor's counters for the current UTC day.
type Snapshot struct {
	UTCDate           string
	SpentMicrocents   int64
	CeilingMicrocents int64
	PerTask           []TaskSnapshot
	StrictPricing     bool
}

// Governor is the primary kernel's spend governor. A daemon whose provider is
// not a governor has none, and both operations refuse.
type Governor interface {
	Snapshot() Snapshot
	SetDailyCeiling(microcents int64)
}

// Service reads and adjusts one governor; a nil governor means none is wired.
type Service struct {
	gov  Governor
	keep Keep
}

// Keep stores the ceiling for the next start. It returns a note when it cannot,
// for a reason that does not stop the change from applying now.
type Keep func(microcents int64) (note string, err error)

func New(gov Governor, keep Keep) *Service { return &Service{gov: gov, keep: keep} }

type TaskRow struct {
	TaskType  string `json:"task_type"`
	SpentMC   int64  `json:"spent_mc"`
	CeilingMC int64  `json:"ceiling_mc"`
}

// Output is the snapshot both operations return. per_task is sorted by task
// type and is an empty array, never null, when no per-task caps are set.
type Output struct {
	UTCDate       string    `json:"utc_date"`
	SpentMC       int64     `json:"spent_mc"`
	CeilingMC     int64     `json:"ceiling_mc"`
	PerTask       []TaskRow `json:"per_task"`
	StrictPricing bool      `json:"strict_pricing"`
	// Note says what a change does not do, such as last past the next start.
	Note string `json:"note,omitempty"`
}

func output(snap Snapshot) Output {
	sort.Slice(snap.PerTask, func(i, j int) bool {
		return snap.PerTask[i].TaskType < snap.PerTask[j].TaskType
	})
	rows := make([]TaskRow, 0, len(snap.PerTask))
	for _, row := range snap.PerTask {
		rows = append(rows, TaskRow{TaskType: row.TaskType, SpentMC: row.SpentMicrocents, CeilingMC: row.CapMicrocents})
	}
	return Output{UTCDate: snap.UTCDate, SpentMC: snap.SpentMicrocents, CeilingMC: snap.CeilingMicrocents, PerTask: rows, StrictPricing: snap.StrictPricing}
}

type GetRequest struct{}

func (s *Service) Get(_ context.Context, _ GetRequest) (Output, error) {
	if s.gov == nil {
		return Output{}, errors.New("budget: daemon's provider is not a governor (likely a test or future provider variant); no budget state to report")
	}
	return output(s.gov.Snapshot()), nil
}

type SetRequest struct {
	CeilingMC json.RawMessage `json:"ceiling_mc,omitempty"`
}

// wholeNumber reads a ceiling sent as a JSON number (CLI) or a string (the Web
// UI's query-string proxy), refusing fractions and unparseable values rather
// than truncating them.
func wholeNumber(raw json.RawMessage) (int64, error) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var v any
	if err := dec.Decode(&v); err != nil {
		return 0, fmt.Errorf("unexpected type %T", v)
	}
	switch n := v.(type) {
	case json.Number:
		s := n.String()
		if i, err := strconv.ParseInt(s, 10, 64); err == nil {
			return i, nil
		}
		if strings.ContainsAny(s, ".eE") {
			if f, err := strconv.ParseFloat(s, 64); err == nil {
				if !math.IsNaN(f) && !math.IsInf(f, 0) && math.Trunc(f) == f && f >= float64(math.MinInt64) && f < float64(math.MaxInt64) {
					return int64(f), nil
				}
				return 0, fmt.Errorf("must be a whole number, got %v", f)
			}
		}
		return 0, fmt.Errorf("not an integer: %q", s)
	case string:
		i, err := strconv.ParseInt(strings.TrimSpace(n), 10, 64)
		if err != nil {
			return 0, fmt.Errorf("not an integer: %q", n)
		}
		return i, nil
	default:
		return 0, fmt.Errorf("unexpected type %T", v)
	}
}

// Set replaces the global daily ceiling in microcents (0 is unlimited; the
// governor clamps a negative value to 0), keeps it for the next start and
// returns the post-set snapshot.
func (s *Service) Set(_ context.Context, in SetRequest) (Output, error) {
	if s.gov == nil {
		return Output{}, errors.New("budget_set: daemon's provider is not a governor; cannot adjust the ceiling")
	}
	if len(in.CeilingMC) == 0 {
		return Output{}, errors.New("args.ceiling_mc required (microcents; 0 = unlimited)")
	}
	mc, err := wholeNumber(in.CeilingMC)
	if err != nil {
		return Output{}, errors.New("args.ceiling_mc: " + err.Error())
	}
	note := ""
	if s.keep != nil {
		// First, so that a limit that could not be kept is not half set.
		if note, err = s.keep(max(mc, 0)); err != nil {
			return Output{}, fmt.Errorf("the limit was not changed: %w", err)
		}
	}
	s.gov.SetDailyCeiling(mc)
	out := output(s.gov.Snapshot())
	out.Note = note
	return out, nil
}

// Operations declares the read-only snapshot and the audited ceiling write; both
// are operator-only.
func Operations(provider func(context.Context) *Service) ([]app.Operation, error) {
	if provider == nil {
		return nil, errors.New("budget provider required")
	}
	out, err := schema.FromType(reflect.TypeFor[Output](), false)
	if err != nil {
		return nil, err
	}
	get, err := app.NewOperation(opapi.Spec{Name: opapi.Budget, ReadOnly: true, OutputSchema: out, Authz: opapi.PrimaryOnly, Tenancy: opapi.Primary, AllowUnknownInput: true}, func(ctx context.Context, in GetRequest) (Output, error) {
		return provider(ctx).Get(ctx, in)
	})
	if err != nil {
		return nil, err
	}
	set, err := app.NewOperation(opapi.Spec{Name: opapi.BudgetSet, OutputSchema: out, Authz: opapi.PrimaryOnly, Tenancy: opapi.Primary, AllowUnknownInput: true, InputSchema: json.RawMessage(`{"type":"object","additionalProperties":true,"properties":{"ceiling_mc":{"type":["number","string"]}}}`)}, func(ctx context.Context, in SetRequest) (Output, error) {
		return provider(ctx).Set(ctx, in)
	})
	if err != nil {
		return nil, err
	}
	return []app.Operation{get, set}, nil
}
