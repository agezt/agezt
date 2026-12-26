// SPDX-License-Identifier: MIT

package steer

import (
	"context"
	"errors"
	"reflect"
	"time"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/modules/runs/api"
	"github.com/agezt/agezt/kernel/modules/runs/intervention"
	"github.com/agezt/agezt/kernel/platform/schema"
)

// Runs is the routed kernel's live-run control surface.
//
// Two faces of the RUNS MODULE answer it, and the port says which is which:
//
//   - the CANCEL is the module's LIFECYCLE operation (W3.76aa) — cancelling
//     a run stops the run and the live-run registry's own bookkeeping with
//     it, and the registry is the module's;
//   - the STEERING is the module's steering surface (W3.76z) — pause, resume,
//     step, steer, state and intervene belong to the module, and the port
//     carries the module's own vocabulary (api.SteeringService) instead of
//     six verbs spelled the daemon's way.
//
// The daemon used to answer both under names of its own — PauseRun,
// ResumeRun, StepRun, SteerRun, InterveneRun — and the application bound the
// daemon HANDLE as this port. Both are gone: the module keeps the operations
// and the application binds the module's faces.
type Runs interface {
	// CancelRun cancels a live run.
	CancelRun(corr string) bool
	// Steering is the runs module's steering surface.
	api.SteeringService
}

type ControlOutput struct {
	Correlation string `json:"correlation"`
	OK          bool   `json:"ok"`
}

type CancelOutput struct {
	Correlation string `json:"correlation"`
	Cancelled   bool   `json:"cancelled"`
}

type SteerOutput struct {
	Correlation string `json:"correlation"`
	Mode        string `json:"mode"`
	Accepted    bool   `json:"accepted"`
}

type InterveneOutput struct {
	Primitive        string `json:"primitive"`
	Correlation      string `json:"correlation"`
	Accepted         bool   `json:"accepted"`
	Applied          bool   `json:"applied"`
	State            string `json:"state"`
	Paused           bool   `json:"paused"`
	Pending          int    `json:"pending"`
	IdempotencyKey   string `json:"idempotency_key"`
	Reason           string `json:"reason"`
	LeaseExpiresUnix *int64 `json:"lease_expires_unix,omitempty"`
}

// Service steers runs on the kernel the request was routed to.
type Service struct{ runs Runs }

func New(runs Runs) *Service { return &Service{runs: runs} }

// control acts on one in-flight run: the correlation is required, and it
// passes through untrimmed — the run is named as it was given.
func (s *Service) control(in opapi.SteerControlRequest, act func(string) bool) (ControlOutput, error) {
	corr, err := opapi.RequiredText(in.Correlation, "correlation")
	if err != nil {
		return ControlOutput{}, err
	}
	return ControlOutput{Correlation: corr, OK: act(corr)}, nil
}

func (s *Service) Pause(_ context.Context, in opapi.SteerControlRequest) (ControlOutput, error) {
	return s.control(in, s.runs.Pause)
}

func (s *Service) Resume(_ context.Context, in opapi.SteerControlRequest) (ControlOutput, error) {
	return s.control(in, s.runs.Resume)
}

func (s *Service) Step(_ context.Context, in opapi.SteerControlRequest) (ControlOutput, error) {
	return s.control(in, s.runs.Step)
}

// Cancel stops one in-flight run and leaves the kernel un-halted and every
// other run untouched: the targeted alternative to the global halt.
//
// The routing tenant is only carried: the routing has already happened, so the
// cancel reads the run.
func (s *Service) Cancel(_ context.Context, in opapi.SteerCancelRequest) (CancelOutput, error) {
	corr, err := opapi.RequiredText(in.Correlation, "correlation")
	if err != nil {
		return CancelOutput{}, err
	}
	return CancelOutput{Correlation: corr, Cancelled: s.runs.CancelRun(corr)}, nil
}

// Steer injects a directive: mode "note" is a soft BTW (read it, stay on task);
// anything else is a forceful steer that re-prioritises.
func (s *Service) Steer(_ context.Context, in opapi.SteerRequest) (SteerOutput, error) {
	corr, err := opapi.RequiredText(in.Correlation, "correlation")
	if err != nil {
		return SteerOutput{}, err
	}
	directive, err := opapi.RequiredText(in.Directive, "directive")
	if err != nil {
		return SteerOutput{}, err
	}
	note := in.Mode == "note"
	out := SteerOutput{Correlation: corr, Mode: "steer", Accepted: s.runs.Steer(corr, directive, note)}
	if note {
		out.Mode = "note"
	}
	return out, nil
}

func (s *Service) Intervene(_ context.Context, in opapi.SteerInterveneRequest) (InterveneOutput, error) {
	corr, err := opapi.RequiredText(in.Correlation, "correlation")
	if err != nil {
		return InterveneOutput{}, err
	}
	var lease time.Duration
	if ms := in.LeaseMS.Number(); in.LeaseMS.Present() && ms > 0 {
		const maxLeaseMS = float64((1<<63 - 1) / time.Millisecond)
		if ms >= maxLeaseMS {
			lease = time.Duration(1<<63 - 1)
		} else {
			lease = time.Duration(ms) * time.Millisecond
		}
	}
	res, err := s.runs.Intervene(intervention.Request{
		Primitive:      intervention.Primitive(in.Primitive),
		CorrelationID:  corr,
		Directive:      in.Directive,
		Lease:          lease,
		Scope:          in.Scope,
		IdempotencyKey: in.IdempotencyKey,
	})
	if err != nil {
		return InterveneOutput{}, err
	}
	out := InterveneOutput{
		Primitive:      string(res.Primitive),
		Correlation:    res.CorrelationID,
		Accepted:       res.Accepted,
		Applied:        res.Applied,
		State:          res.State,
		Paused:         res.Paused,
		Pending:        res.Pending,
		IdempotencyKey: res.IdempotencyKey,
		Reason:         res.Reason,
	}
	if !res.LeaseExpires.IsZero() {
		unix := res.LeaseExpires.Unix()
		out.LeaseExpiresUnix = &unix
	}
	return out, nil
}

func bind[I, O any](ops *[]app.Operation, spec opapi.Spec, handler func(context.Context, I) (O, error)) error {
	output, err := schema.FromType(reflect.TypeFor[O](), false)
	if err != nil {
		return err
	}
	spec.OutputSchema = output
	spec.Authz, spec.Tenancy, spec.AllowUnknownInput = opapi.OwnTenant, opapi.CallerTenant, true
	op, err := app.NewOperation(spec, handler)
	if err != nil {
		return err
	}
	*ops = append(*ops, op)
	return nil
}

// Operations declares the targeted cancel and the five steering writes. Each
// routes to the caller's tenant kernel, so a tenant can control its own runs
// without the primary token.
//
// The family's request shapes live in the contract: the three run controls
// share the run they act on, and the app layer keeps no schema of its own.
func Operations(provider func(context.Context) *Service) ([]app.Operation, error) {
	if provider == nil {
		return nil, errors.New("steer provider required")
	}
	var ops []app.Operation
	for _, b := range []func() error{
		func() error {
			return bind(&ops, opapi.Spec{Name: opapi.CancelRun}, func(ctx context.Context, in opapi.SteerCancelRequest) (CancelOutput, error) {
				return provider(ctx).Cancel(ctx, in)
			})
		},
		func() error {
			return bind(&ops, opapi.Spec{Name: opapi.RunPause}, func(ctx context.Context, in opapi.SteerControlRequest) (ControlOutput, error) {
				return provider(ctx).Pause(ctx, in)
			})
		},
		func() error {
			return bind(&ops, opapi.Spec{Name: opapi.RunResume}, func(ctx context.Context, in opapi.SteerControlRequest) (ControlOutput, error) {
				return provider(ctx).Resume(ctx, in)
			})
		},
		func() error {
			return bind(&ops, opapi.Spec{Name: opapi.RunStep}, func(ctx context.Context, in opapi.SteerControlRequest) (ControlOutput, error) {
				return provider(ctx).Step(ctx, in)
			})
		},
		func() error {
			return bind(&ops, opapi.Spec{Name: opapi.RunSteer}, func(ctx context.Context, in opapi.SteerRequest) (SteerOutput, error) {
				return provider(ctx).Steer(ctx, in)
			})
		},
		func() error {
			return bind(&ops, opapi.Spec{Name: opapi.RunIntervene}, func(ctx context.Context, in opapi.SteerInterveneRequest) (InterveneOutput, error) {
				return provider(ctx).Intervene(ctx, in)
			})
		},
	} {
		if err := b(); err != nil {
			return nil, err
		}
	}
	return ops, nil
}
