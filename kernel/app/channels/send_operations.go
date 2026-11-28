// SPDX-License-Identifier: MIT
package channels

import (
	"context"
	"errors"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

func SendOperations(provider func(context.Context) *Outbound) ([]app.Operation, error) {
	if provider == nil {
		return nil, errors.New("channel sender service provider required")
	}
	op, err := app.NewOperation(opapi.Spec{Name: opapi.Send, Authz: opapi.PrimaryOnly, Tenancy: opapi.Primary, AllowUnknownInput: true}, func(ctx context.Context, in opapi.ChannelSendRequest) (output SendOutput, cause error) {
		// Retain native panic opacity; Send releases sender resources on unwind.
		defer func() {
			if recover() != nil {
				output = SendOutput{}
				cause = errors.New("internal error")
			}
		}()
		provider(ctx).Send(ctx, SendInput{Channel: in.Channel, To: in.To, Text: in.Text}, func(out SendOutput, err error) { output, cause = out, err })
		return output, cause
	})
	if err != nil {
		return nil, err
	}
	return []app.Operation{op}, nil
}
