// SPDX-License-Identifier: MIT
package channels

import (
	"context"
	"errors"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

func GatewayOperations(provider func(context.Context) *Gateway) ([]app.Operation, error) {
	if provider == nil {
		return nil, errors.New("channel gateway service provider required")
	}
	spec := func(name string) opapi.Spec {
		return opapi.Spec{Name: name, ReadOnly: true, Authz: opapi.PrimaryOnly, Tenancy: opapi.Primary, AllowUnknownInput: true}
	}
	status, err := app.NewOperation(spec(opapi.WhatsAppGatewayStatus), func(ctx context.Context, in opapi.ChannelGatewayRequest) (GatewayStatusOutput, error) {
		return provider(ctx).Status(ctx, GatewayInput{URL: in.URL, Backend: in.Backend, Session: in.Session, Key: in.Key})
	})
	if err != nil {
		return nil, err
	}
	qr, err := app.NewOperation(spec(opapi.WhatsAppGatewayQR), func(ctx context.Context, in opapi.ChannelGatewayRequest) (GatewayQROutput, error) {
		return provider(ctx).QR(ctx, GatewayInput{URL: in.URL, Backend: in.Backend, Session: in.Session, Key: in.Key})
	})
	if err != nil {
		return nil, err
	}
	return []app.Operation{status, qr}, nil
}
