// SPDX-License-Identifier: MIT
package okr

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/okrapi"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

// text reads a text argument: the family's own reading trims it, and an empty
// one is no text at all.
func text(value string) string { return strings.TrimSpace(value) }

// limit reads the page size: two hundred unless a number was asked for, and
// two hundred again when that number is below one.
func limit(value opapi.Limit) int {
	size := 200
	if value.Present() {
		size = int(value.Number())
	}
	if size < 1 {
		return 200
	}
	return size
}

// correlation reads the correlation: the caller's own, or the one the context
// carries.
func correlation(ctx context.Context, value string) string {
	if value = text(value); value != "" {
		return value
	}
	return opapi.CorrelationFromContext(ctx)
}

// nativeResult names the objective the daemon did not know.
func nativeResult(id string, out ObjectiveOutput, err error) (ObjectiveOutput, error) {
	if errors.Is(err, okrapi.ErrNotFound) {
		err = fmt.Errorf("unknown objective: %s", text(id))
	}
	return out, err
}

func bind[I, O any](ops *[]app.Operation, spec opapi.Spec, handler func(context.Context, I) (O, error)) error {
	spec.AllowUnknownInput = true
	op, err := app.NewOperation(spec, handler)
	if err == nil {
		*ops = append(*ops, op)
	}
	return err
}
func Operations(reads func(context.Context) *Service, writes func(context.Context) *Lifecycle) ([]app.Operation, error) {
	// The OKR request contract names every field the readers below accept: the
	// identifiers, the titles, the owner, the tenant and the correlation are
	// text, the key result's target and the page size are numbers, and the
	// archived flag is a boolean.
	if reads == nil || writes == nil {
		return nil, errors.New("OKR service providers required")
	}
	var ops []app.Operation
	bindings := []func() error{
		func() error {
			return bind(&ops, opapi.Spec{Name: opapi.OKRList, ReadOnly: true}, func(ctx context.Context, in opapi.OKRListRequest) (ListOutput, error) {
				return reads(ctx).List(ctx, ListInput{Status: okrapi.Status(text(in.Status)), Tenant: text(in.Tenant), IncludeArchived: in.IncludeArchived, Limit: limit(in.Limit)})
			})
		},
		func() error {
			return bind(&ops, opapi.Spec{Name: opapi.OKRShow, ReadOnly: true}, func(ctx context.Context, in opapi.OKRShowRequest) (ShowOutput, error) {
				return reads(ctx).Show(ctx, ShowInput{ID: text(in.ID)})
			})
		},
		func() error {
			return bind(&ops, opapi.Spec{Name: opapi.OKRCreate}, func(ctx context.Context, in opapi.OKRCreateRequest) (ObjectiveOutput, error) {
				title := text(in.Title)
				if title == "" {
					return ObjectiveOutput{}, errors.New("okr_create requires title")
				}
				return writes(ctx).Create(ctx, CreateInput{CorrelationID: correlation(ctx, in.CorrelationID), Spec: okrapi.CreateSpec{Title: title, Description: text(in.Description), Owner: text(in.Owner), Tenant: text(in.Tenant)}})
			})
		},
		func() error {
			return bind(&ops, opapi.Spec{Name: opapi.OKRKeyResult}, func(ctx context.Context, in opapi.OKRKeyResultRequest) (ObjectiveOutput, error) {
				id, title := text(in.ID), text(in.Title)
				if id == "" || title == "" {
					return ObjectiveOutput{}, errors.New("okr_keyresult requires id and title")
				}
				out, err := writes(ctx).KeyResult(ctx, KeyResultInput{CorrelationID: correlation(ctx, in.CorrelationID), ID: id, Title: title, Target: int(in.Target.Number())})
				return nativeResult(in.ID, out, err)
			})
		},
		func() error {
			return bind(&ops, opapi.Spec{Name: opapi.OKRLink}, func(ctx context.Context, in opapi.OKRLinkRequest) (ObjectiveOutput, error) {
				out, err := writes(ctx).Link(ctx, LinkInput{CorrelationID: correlation(ctx, in.CorrelationID), ID: text(in.ID), KeyResult: text(in.KeyResult), Task: text(in.Task)})
				return nativeResult(in.ID, out, err)
			})
		},
		func() error {
			return bind(&ops, opapi.Spec{Name: opapi.OKRUnlink}, func(ctx context.Context, in opapi.OKRLinkRequest) (ObjectiveOutput, error) {
				out, err := writes(ctx).Unlink(ctx, LinkInput{CorrelationID: correlation(ctx, in.CorrelationID), ID: text(in.ID), KeyResult: text(in.KeyResult), Task: text(in.Task)})
				return nativeResult(in.ID, out, err)
			})
		},
		func() error {
			return bind(&ops, opapi.Spec{Name: opapi.OKRArchive}, func(ctx context.Context, in opapi.OKRArchiveRequest) (ObjectiveOutput, error) {
				out, err := writes(ctx).Archive(ctx, ArchiveInput{CorrelationID: correlation(ctx, in.CorrelationID), ID: text(in.ID)})
				return nativeResult(in.ID, out, err)
			})
		},
	}
	for _, binding := range bindings {
		if err := binding(); err != nil {
			return nil, err
		}
	}
	return ops, nil
}
