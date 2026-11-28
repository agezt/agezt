// SPDX-License-Identifier: MIT
package channels

import (
	"context"
	"errors"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

func AccountOperations(provider func(context.Context) *Accounts) ([]app.Operation, error) {
	if provider == nil {
		return nil, errors.New("channel account service provider required")
	}
	set, err := app.NewOperation(opapi.Spec{Name: opapi.ChannelAccountSet, Authz: opapi.PrimaryOnly, Tenancy: opapi.Primary, AllowUnknownInput: true}, func(ctx context.Context, in opapi.ChannelAccountSetRequest) (SetAccountOutput, error) {
		return provider(ctx).Set(ctx, SetAccountInput{Kind: in.Kind, Label: in.Label, Name: in.Name, Value: in.Value})
	})
	if err != nil {
		return nil, err
	}
	remove, err := app.NewOperation(opapi.Spec{Name: opapi.ChannelAccountRemove, Authz: opapi.PrimaryOnly, Tenancy: opapi.Primary, AllowUnknownInput: true}, func(ctx context.Context, in opapi.ChannelAccountRemoveRequest) (RemoveAccountOutput, error) {
		return provider(ctx).Remove(ctx, RemoveAccountInput{Kind: in.Kind, Label: in.Label})
	})
	if err != nil {
		return nil, err
	}
	return []app.Operation{set, remove}, nil
}
