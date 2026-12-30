// SPDX-License-Identifier: MIT

// Package health answers "is this daemon all right?": one list of checks, each
// with a verdict and what to do about it. `agt doctor` and the console's Health
// page show the same list.
package health

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"slices"
	"sync"
	"time"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/platform/journalview"
	"github.com/agezt/agezt/kernel/platform/schema"
)

// Status is a check's verdict.
type Status string

const (
	StatusOK   Status = "OK"
	StatusWarn Status = "WARN"
	StatusFail Status = "FAIL"
)

// Worse reports whether s outranks t in a summary.
func (s Status) Worse(t Status) bool { return s.rank() > t.rank() }

func (s Status) rank() int {
	switch s {
	case StatusFail:
		return 2
	case StatusWarn:
		return 1
	}
	return 0
}

// Check is one line of the report. Name also identifies the check: the console
// words and links it by that.
type Check struct {
	Name   string `json:"name"`
	Status Status `json:"status"`
	Detail string `json:"detail"`
	Hint   string `json:"hint,omitempty"`
}

func Pass(name, detail string) Check { return Check{Name: name, Status: StatusOK, Detail: detail} }
func Warn(name, detail, hint string) Check {
	return Check{Name: name, Status: StatusWarn, Detail: detail, Hint: hint}
}
func Fail(name, detail, hint string) Check {
	return Check{Name: name, Status: StatusFail, Detail: detail, Hint: hint}
}

const (
	// window is how far back the checks of past events look. An older problem is
	// over or was seen; counting it would warn for ever.
	window = 24 * time.Hour
	// deadline is shorter than the 5 s the console gives a read.
	deadline = 4 * time.Second
	// readers bounds the reads done at once: some of them walk the journal.
	readers = 4
)

// Caller runs one of the daemon's read operations.
type Caller func(ctx context.Context, op string, args map[string]any) (map[string]any, error)

// Ports are what the checks read besides the daemon's own operations.
type Ports struct {
	Journal func() journalview.Reader
	// Profiles are the roster's agents.
	Profiles func() []agentapi.Profile
	// HasProvider reports whether a model provider is set up.
	HasProvider func() bool
	// ModelWarnings says why a model does not suit an agent. known is false for a
	// model that is not in the catalog.
	ModelWarnings func(model string) (warnings []string, known bool)
	// Home is AGEZT's folder.
	Home string
}

// Service runs the checks. Callers that ask while a run is going share it: a run
// reads a lot, and one that is past its deadline goes on for a moment.
type Service struct {
	ports Ports

	mu      sync.Mutex
	running *run
}

type run struct {
	done   chan struct{}
	checks []Check
}

func New(ports Ports) *Service { return &Service{ports: ports} }

type Output struct {
	Checks []Check `json:"checks"`
}

func (s *Service) Checks(ctx context.Context, call Caller) (Output, error) {
	if err := ctx.Err(); err != nil {
		return Output{}, err
	}
	s.mu.Lock()
	r := s.running
	if r == nil {
		r = &run{done: make(chan struct{})}
		s.running = r
		go func() {
			// Whoever asked first may leave; the others still want the answer.
			r.checks = s.run(context.WithoutCancel(ctx), call, deadline)
			s.mu.Lock()
			s.running = nil
			s.mu.Unlock()
			close(r.done)
		}()
	}
	s.mu.Unlock()
	select {
	case <-r.done:
		return Output{Checks: slices.Clone(r.checks)}, nil
	case <-ctx.Done():
		return Output{}, ctx.Err()
	}
}

// source is one read and the checks made from it.
type source struct {
	names []string
	read  func(context.Context) ([]Check, error)
}

// run makes every check. A read that fails or takes too long is reported as such:
// "not looked at" is not "all right".
func (s *Service) run(ctx context.Context, call Caller, limit time.Duration) []Check {
	ctx, cancel := context.WithTimeout(ctx, limit)
	defer cancel()
	sources := s.sources(call)
	results := make([]chan []Check, len(sources))
	slots := make(chan struct{}, readers)
	for i, src := range sources {
		results[i] = make(chan []Check, 1)
		go func() {
			select {
			case slots <- struct{}{}:
			case <-ctx.Done():
				return
			}
			defer func() { <-slots }()
			checks, err := src.read(ctx)
			if err != nil {
				checks = src.unchecked(err)
			}
			results[i] <- checks
		}()
	}
	var out []Check
	for i, src := range sources {
		select {
		case checks := <-results[i]:
			out = append(out, checks...)
		case <-ctx.Done():
			select {
			case checks := <-results[i]:
				out = append(out, checks...)
			default:
				out = append(out, src.unchecked(ctx.Err())...)
			}
		}
	}
	return out
}

func (s source) unchecked(err error) []Check {
	detail := "could not be checked: " + err.Error()
	hint := "see `" + brand.CLI + " status` and the daemon's log"
	if errors.Is(err, context.DeadlineExceeded) {
		detail = "could not be checked in time"
		hint = "the daemon is busy, or its journal is large; try again later"
	}
	out := make([]Check, len(s.names))
	for i, name := range s.names {
		out[i] = Warn(name, detail, hint)
	}
	return out
}

// Operation declares the check list as an operator-only read. call gives the
// caller that reads as whoever asked.
func Operation(provider func(context.Context) (*Service, Caller)) (app.Operation, error) {
	if provider == nil {
		return app.Operation{}, errors.New("health provider required")
	}
	out, err := schema.FromType(reflect.TypeFor[Output](), false)
	if err != nil {
		return app.Operation{}, err
	}
	return app.NewOperation(opapi.Spec{Name: opapi.HealthCheck, ReadOnly: true, OutputSchema: out, Authz: opapi.PrimaryOnly, Tenancy: opapi.Primary, AllowUnknownInput: true}, func(ctx context.Context, _ opapi.JournalReadRequest) (Output, error) {
		service, call := provider(ctx)
		return service.Checks(ctx, call)
	})
}

// asRow is a value the way an operation's answer reads: the checks take rows.
func asRow(v any) (any, error) {
	raw, err := json.Marshal(v)
	if err != nil {
		return nil, err
	}
	var out any
	return out, json.Unmarshal(raw, &out)
}
