// SPDX-License-Identifier: MIT

package approvals

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"slices"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/approval"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/platform/schema"
)

// Broker is the primary kernel's live approval registry.
type Broker interface {
	Pending() []approval.Request
	Get(id string) (approval.Request, bool)
	AllowForRun(runID, capability string)
	Resolve(id string, decision approval.Decision, reason, resolvedBy string) error
}

// ErrNoBroker is the refusal the live approvals give when the daemon holds no
// approval queue.
//
// It is written ONCE: the queue is the daemon's own file, and a daemon that
// was given none holds none. The surfaces that read it refuse instead of
// reading from nothing.
var ErrNoBroker = errors.New("approvals not available on this daemon")

// Live lists the waiting approval requests and resolves them.
type Live struct {
	broker  Broker
	allow   Allow
	tenants func() []Queue
}

// Queue is what waits in one tenant's kernel, with the tenant's own policy behind an
// "always".
type Queue struct {
	Tenant string
	Broker Broker
	Allow  Allow
}

// Waiting is the queue's requests as the owner sees them: asked by the tenant.
func (q Queue) Waiting() []approval.Request {
	out := slices.Clone(q.Broker.Pending())
	for i := range out {
		out[i].Actor = "tenant " + q.Tenant
	}
	return out
}

// Allow sets one capability to "allow" for good, journaled as a policy change.
type Allow func(ctx context.Context, capability string) error

func NewLive(broker Broker) *Live { return &Live{broker: broker} }

// WithAllow gives the service the policy write behind "always allow". Without
// it that answer is refused.
func (l *Live) WithAllow(allow Allow) *Live {
	l.allow = allow
	return l
}

// WithTenants adds what waits at the open tenants. A tenant cannot answer for itself, so
// its questions come to the owner; queues is asked anew each time.
func (l *Live) WithTenants(queues func() []Queue) *Live {
	l.tenants = queues
	return l
}

func (l *Live) queues() []Queue {
	if l.tenants == nil {
		return nil
	}
	return l.tenants()
}

// What a grant is remembered for.
const (
	RememberRun    = "run"    // the rest of the asking run, sub-agents included
	RememberAlways = "always" // for good, until the policy is changed back
)

// PendingRequest takes no arguments.
type PendingRequest struct{}

type PendingRow struct {
	ID                    string             `json:"id"`
	Capability            string             `json:"capability"`
	ToolName              string             `json:"tool_name"`
	Input                 string             `json:"input"`
	Reason                string             `json:"reason"`
	Actor                 string             `json:"actor"`
	CorrelationID         string             `json:"correlation_id"`
	CreatedUnix           int64              `json:"created_unix"`
	TimeoutUnix           int64              `json:"timeout_unix"`
	EffectClass           string             `json:"effect_class"`
	PredictedEffects      []string           `json:"predicted_effects"`
	AffectedResources     []string           `json:"affected_resources"`
	RollbackNotes         string             `json:"rollback_notes"`
	Confidence            float64            `json:"confidence"`
	CanonicalIntent       string             `json:"canonical_intent"`
	HarmfulInterpretation string             `json:"harmful_interpretation"`
	AmbiguityScore        float64            `json:"ambiguity_score"`
	RegretAxes            map[string]float64 `json:"regret_axes"`
	ConfirmationPrompt    string             `json:"confirmation_prompt"`
	// Rememberable says the grant may carry remember=run or remember=always.
	Rememberable bool `json:"rememberable"`
	// Tenant is whose agent asks, when it is a tenant's.
	Tenant string `json:"tenant,omitempty"`
}

type PendingOutput struct {
	Pending []PendingRow `json:"pending"`
	Count   int          `json:"count"`
}

type DecideRequest struct {
	ID       json.RawMessage `json:"id,omitempty"`
	Decision json.RawMessage `json:"decision,omitempty"`
	Reason   json.RawMessage `json:"reason,omitempty"`
	Remember json.RawMessage `json:"remember,omitempty"`
}

type DecideOutput struct {
	OK       bool   `json:"ok"`
	ID       string `json:"id"`
	Decision string `json:"decision"`
	// Remember repeats what the grant was kept for; absent for a one-off.
	Remember string `json:"remember,omitempty"`
	// Tenant is whose agent was answered, when it is a tenant's: "always" holds there.
	Tenant string `json:"tenant,omitempty"`
}

// lenientString reads a JSON string; anything else is empty.
func lenientString(raw json.RawMessage) string {
	s, _ := rawValue(raw).(string)
	return s
}

// Pending lists the waiting requests, oldest first, with the intent and effect
// metadata an operator decides on.
func (l *Live) Pending(context.Context, PendingRequest) (PendingOutput, error) {
	if l.broker == nil {
		return PendingOutput{}, ErrNoBroker
	}
	out := PendingOutput{Pending: rows("", l.broker.Pending())}
	if queues := l.queues(); len(queues) > 0 {
		for _, q := range queues {
			out.Pending = append(out.Pending, rows(q.Tenant, q.Waiting())...)
		}
		slices.SortStableFunc(out.Pending, func(a, b PendingRow) int { return cmp.Compare(a.CreatedUnix, b.CreatedUnix) })
	}
	out.Count = len(out.Pending)
	return out, nil
}

func rows(tenant string, pending []approval.Request) []PendingRow {
	out := make([]PendingRow, 0, len(pending))
	for _, p := range pending {
		out = append(out, PendingRow{
			ID: p.ID, Capability: p.Capability, ToolName: p.ToolName, Input: p.Input, Reason: p.Reason,
			Actor: p.Actor, CorrelationID: p.CorrelationID, CreatedUnix: p.CreatedAt.Unix(), TimeoutUnix: p.Timeout.Unix(),
			EffectClass: p.EffectClass, PredictedEffects: p.PredictedEffects, AffectedResources: p.AffectedResources,
			RollbackNotes: p.RollbackNotes, Confidence: p.Confidence, CanonicalIntent: p.CanonicalIntent,
			HarmfulInterpretation: p.HarmfulInterpretation, AmbiguityScore: p.AmbiguityScore, RegretAxes: p.RegretAxes,
			ConfirmationPrompt: p.ConfirmationPrompt, Rememberable: p.Rememberable, Tenant: tenant,
		})
	}
	return out
}

// Decide grants or denies one waiting request as the operator. The id, decision
// and reason are read leniently; an empty id is checked before the decision.
//
// remember is the exception: it is read strictly, because a misspelled scope
// must not turn into a different answer than the one the operator gave.
func (l *Live) Decide(ctx context.Context, in DecideRequest) (DecideOutput, error) {
	remember := ""
	if len(in.Remember) > 0 {
		if err := json.Unmarshal(in.Remember, &remember); err != nil {
			return DecideOutput{}, errBadRemember
		}
	}
	return l.DecideAs(ctx, lenientString(in.ID), lenientString(in.Decision), lenientString(in.Reason), remember, "operator")
}

var (
	errBadRemember    = errors.New(`args.remember must be "run" or "always"`)
	errRememberDeny   = errors.New("args.remember only goes with a grant")
	errNotRemembering = errors.New("this request can only be answered once: it asks about this one call, or the daemon does not run the guarded profile")
)

// DecideAs is Decide for a named resolver, such as a channel that carried the
// operator's answer.
func (l *Live) DecideAs(ctx context.Context, id, name, reason, remember, resolvedBy string) (DecideOutput, error) {
	if l.broker == nil {
		return DecideOutput{}, ErrNoBroker
	}
	if id == "" {
		return DecideOutput{}, errors.New("args.id required")
	}
	if _, own := l.broker.Get(id); !own {
		for _, q := range l.queues() {
			if _, theirs := q.Broker.Get(id); theirs {
				out, err := NewLive(q.Broker).WithAllow(q.Allow).DecideAs(ctx, id, name, reason, remember, resolvedBy)
				if err == nil {
					out.Tenant = q.Tenant
				}
				return out, err
			}
		}
	}
	var decision approval.Decision
	switch name {
	case "grant":
		decision = approval.DecisionGrant
	case "deny":
		decision = approval.DecisionDeny
	default:
		return DecideOutput{}, errors.New(`args.decision must be "grant" or "deny"`)
	}
	out := DecideOutput{OK: true, ID: id, Decision: name, Remember: remember}
	if remember == "" {
		if err := l.broker.Resolve(id, decision, reason, resolvedBy); err != nil {
			return DecideOutput{}, err
		}
		return out, nil
	}
	if remember != RememberRun && remember != RememberAlways {
		return DecideOutput{}, errBadRemember
	}
	if decision != approval.DecisionGrant {
		return DecideOutput{}, errRememberDeny
	}
	req, ok := l.broker.Get(id)
	if !ok {
		return DecideOutput{}, approval.ErrUnknownApproval
	}
	if !req.Rememberable || (remember == RememberRun && req.RunID == "") || (remember == RememberAlways && l.allow == nil) {
		return DecideOutput{}, errNotRemembering
	}
	// The request is resolved first, so an answer that came too late changes
	// nothing.
	if err := l.broker.Resolve(id, decision, reason, resolvedBy); err != nil {
		return DecideOutput{}, err
	}
	if remember == RememberAlways {
		if err := l.allow(ctx, req.Capability); err != nil {
			return DecideOutput{}, fmt.Errorf("granted once, but not kept: %w", err)
		}
	} else {
		l.broker.AllowForRun(req.RunID, req.Capability)
	}
	// Calls already waiting on the same question have their answer too.
	for _, p := range l.broker.Pending() {
		if p.Rememberable && p.Capability == req.Capability && (remember == RememberAlways || p.RunID == req.RunID) {
			_ = l.broker.Resolve(p.ID, approval.DecisionGrant, "covered by the answer to "+id, resolvedBy)
		}
	}
	return out, nil
}

func bindPrimary[I, O any](ops *[]app.Operation, spec opapi.Spec, handler func(context.Context, I) (O, error)) error {
	output, err := schema.FromType(reflect.TypeFor[O](), false)
	if err != nil {
		return err
	}
	spec.OutputSchema, spec.AllowUnknownInput = output, true
	op, err := app.NewOperation(spec, handler)
	if err != nil {
		return err
	}
	*ops = append(*ops, op)
	return nil
}

// LiveOperations declares the primary-only pending list (unaudited) and the
// audited decision.
func LiveOperations(provider func(context.Context) *Live) ([]app.Operation, error) {
	if provider == nil {
		return nil, errors.New("approvals live provider required")
	}
	var ops []app.Operation
	for _, b := range []func() error{
		func() error {
			return bindPrimary(&ops, opapi.Spec{Name: opapi.Approvals, ReadOnly: true, InputSchema: json.RawMessage(`{"type":"object","additionalProperties":true}`)}, func(ctx context.Context, in PendingRequest) (PendingOutput, error) {
				return provider(ctx).Pending(ctx, in)
			})
		},
		func() error {
			return bindPrimary(&ops, opapi.Spec{Name: opapi.Decide, InputSchema: json.RawMessage(`{"type":"object","additionalProperties":true,"properties":{"id":{"type":"string"},"decision":{"type":"string"},"reason":{"type":"string"},"remember":{"type":"string"}}}`)}, func(ctx context.Context, in DecideRequest) (DecideOutput, error) {
				return provider(ctx).Decide(ctx, in)
			})
		},
	} {
		if err := b(); err != nil {
			return nil, err
		}
	}
	return ops, nil
}
