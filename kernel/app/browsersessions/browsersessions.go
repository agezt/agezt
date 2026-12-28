// SPDX-License-Identifier: MIT

// Package browsersessions lets the owner see the browser sessions that agents keep, with
// the sites a person signed in to, end one, and sign in before an agent needs it.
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
type Service struct {
	sessions browserapi.Sessions
	signIn   browserapi.OwnerSignIn
}

// New returns the service; both may be nil on a daemon without a browser tool.
func New(sessions browserapi.Sessions, signIn browserapi.OwnerSignIn) *Service {
	return &Service{sessions, signIn}
}

type ListRequest struct{}

type ListOutput struct {
	Sessions []browserapi.Session `json:"sessions"`
	Count    int                  `json:"count"` // of all, also when the list is cut
	// SignIn is where the owner can sign in without an agent asking for it.
	SignIn browserapi.SignInDesk `json:"sign_in"`
}

type SignInRequest struct {
	URL     string `json:"url"`
	Session string `json:"session"`
}

type SignInOutput struct {
	Window browserapi.SignInWindow `json:"window"`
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
	desk := browserapi.SignInDesk{Unavailable: errNone.Error()}
	if s.signIn != nil {
		desk = s.signIn.Desk()
	}
	return ListOutput{Sessions: append([]browserapi.Session{}, all[:min(len(all), maxSessions)]...), Count: len(all), SignIn: desk}, nil
}

// SignIn opens a window for the owner and does not wait for it.
func (s *Service) SignIn(ctx context.Context, in SignInRequest) (SignInOutput, error) {
	if s.signIn == nil {
		return SignInOutput{}, errNone
	}
	if strings.TrimSpace(in.URL) == "" {
		return SignInOutput{}, errors.New("args.url required")
	}
	w, err := s.signIn.Open(ctx, in.URL, in.Session)
	return SignInOutput{Window: w}, err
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

// Operations declares the list, the audited end and the audited sign-in, for the owner only.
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
	signInOut, err := schema.FromType(reflect.TypeFor[SignInOutput](), false)
	if err != nil {
		return nil, err
	}
	signIn, err := app.NewOperation(opapi.Spec{Name: opapi.BrowserSessionSignIn, OutputSchema: signInOut, Authz: opapi.PrimaryOnly, Tenancy: opapi.Primary, AllowUnknownInput: true, InputSchema: json.RawMessage(`{"type":"object","additionalProperties":true,"required":["url"],"properties":{"url":{"type":"string"},"session":{"type":"string"}}}`)}, func(ctx context.Context, in SignInRequest) (SignInOutput, error) {
		return provider(ctx).SignIn(ctx, in)
	})
	if err != nil {
		return nil, err
	}
	return []app.Operation{list, end, signIn}, nil
}
