// SPDX-License-Identifier: MIT
package channels

import (
	"context"
	"errors"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

func OAuthOperations(provider func(context.Context) *OAuth) ([]app.Operation, error) {
	if provider == nil {
		return nil, errors.New("channel OAuth service provider required")
	}
	start, err := app.NewOperation(opapi.Spec{Name: opapi.ChannelOAuthStart, Authz: opapi.PrimaryOnly, Tenancy: opapi.Primary, AllowUnknownInput: true}, func(ctx context.Context, in opapi.ChannelOAuthStartRequest) (OAuthStartOutput, error) {
		return provider(ctx).Start(ctx, OAuthStartInput{Kind: in.Kind, Label: in.Label, ClientID: in.ClientID, ClientSecret: in.ClientSecret, RedirectURI: in.RedirectURI, InstanceURL: in.InstanceURL})
	})
	if err != nil {
		return nil, err
	}
	// The public GET callback is an existing Web UI page which forwards with its
	// own operator credential. This internal operation declares no public HTTP
	// route. Its request row is the callback's own: the code and the state the
	// provider sent, and the declared input is derived from that row.
	callback, err := app.NewOperation(opapi.Spec{Name: opapi.ChannelOAuthCallback, Authz: opapi.PrimaryOnly, Tenancy: opapi.Primary, AllowUnknownInput: true}, func(ctx context.Context, in opapi.ChannelOAuthCallbackRequest) (OAuthCallbackOutput, error) {
		return provider(ctx).Callback(ctx, OAuthCallbackInput{Code: in.Code, State: in.State})
	})
	if err != nil {
		return nil, err
	}
	status, err := app.NewOperation(opapi.Spec{Name: opapi.ChannelOAuthStatus, ReadOnly: true, Authz: opapi.PrimaryOnly, Tenancy: opapi.Primary, AllowUnknownInput: true}, func(ctx context.Context, in opapi.ChannelOAuthStatusRequest) (OAuthStatusOutput, error) {
		return provider(ctx).Status(ctx, OAuthStatusInput{State: in.State})
	})
	if err != nil {
		return nil, err
	}
	return []app.Operation{start, callback, status}, nil
}
