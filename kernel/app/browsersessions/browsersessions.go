// SPDX-License-Identifier: MIT

// Package browsersessions lets the owner see the browser sessions that agents keep, with
// the sites a person signed in to, and end one.
package browsersessions

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"strings"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/browserapi"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/platform/schema"
)

// maxSessions bounds one answer.
const maxSessions = 500

// Service answers from the sessions of this daemon.
type Service struct{ sessions browserapi.Sessions }

// New returns the service; sessions may be nil on a daemon without a browser tool.
func New(sessions browserapi.Sessions) *Service { return &Service{sessions} }

type ListRequest struct{}

type ListOutput struct {
	Sessions []browserapi.Session `json:"sessions"`
	Count    int                  `json:"count"` // of all, also when the list is cut
}

type EndRequest struct {
	ID string `json:"id"`
}

type EndOutput struct {
	Ended string `json:"ended"`
}

var errNone = errors.New("browser sessions are not available on this daemon")

func (s *Service) List(ctx context.Context, _ ListRequest) (ListOutput, error) {
	if s.sessions == nil {
		return ListOutput{}, errNone
	}
	all, err := s.sessions.List(ctx)
	if err != nil {
		return ListOutput{}, err
	}
	return ListOutput{Sessions: append([]browserapi.Session{}, all[:min(len(all), maxSessions)]...), Count: len(all)}, nil
}

func (s *Service) End(ctx context.Context, in EndRequest) (EndOutput, error) {
	if s.sessions == nil {
		return EndOutput{}, errNone
	}
	id := strings.TrimSpace(in.ID)
	if id == "" {
		return EndOutput{}, errors.New("args.id required")
	}
	if err := s.sessions.End(ctx, id); err != nil {
		return EndOutput{}, err
	}
	return EndOutput{Ended: id}, nil
}

// Operations declares the list and the audited end, both for the owner only.
func Operations(provider func(context.Context) *Service) ([]app.Operation, error) {
	if provider == nil {
		return nil, errors.New("browser sessions provider required")
	}
	listOut, err := schema.FromType(reflect.TypeFor[ListOutput](), false)
	if err != nil {
		return nil, err
	}
	endOut, err := schema.FromType(reflect.TypeFor[EndOutput](), false)
	if err != nil {
		return nil, err
	}
	list, err := app.NewOperation(opapi.Spec{Name: opapi.BrowserSessions, ReadOnly: true, OutputSchema: listOut, Authz: opapi.PrimaryOnly, Tenancy: opapi.Primary, AllowUnknownInput: true}, func(ctx context.Context, in ListRequest) (ListOutput, error) {
		return provider(ctx).List(ctx, in)
	})
	if err != nil {
		return nil, err
	}
	end, err := app.NewOperation(opapi.Spec{Name: opapi.BrowserSessionEnd, OutputSchema: endOut, Authz: opapi.PrimaryOnly, Tenancy: opapi.Primary, AllowUnknownInput: true, InputSchema: json.RawMessage(`{"type":"object","additionalProperties":true,"required":["id"],"properties":{"id":{"type":"string"}}}`)}, func(ctx context.Context, in EndRequest) (EndOutput, error) {
		return provider(ctx).End(ctx, in)
	})
	if err != nil {
		return nil, err
	}
	return []app.Operation{list, end}, nil
}
