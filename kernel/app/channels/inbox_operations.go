// SPDX-License-Identifier: MIT
package channels

import (
	"context"
	"errors"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

// inboxInput reads the request row into the inbox's own vocabulary: the page
// size as a number the service can compare, and the channel and the cursor as
// texts.
//
// The page size is read only when it was asked for: a limit that was not sent
// and a limit of zero are different answers.
func inboxInput(in opapi.ChannelInboxRequest) InboxInput {
	out := InboxInput{Channel: in.Channel, Cursor: in.Cursor}
	if in.Limit.Present() {
		limit := int(in.Limit.Number())
		out.Limit = &limit
	}
	return out
}

func InboxOperations(provider func(context.Context) *Inbox) ([]app.Operation, error) {
	if provider == nil {
		return nil, errors.New("channel inbox service provider required")
	}
	op, err := app.NewOperation(opapi.Spec{Name: opapi.Inbox, ReadOnly: true, Authz: opapi.PrimaryOnly, Tenancy: opapi.Primary, AllowUnknownInput: true}, func(ctx context.Context, in opapi.ChannelInboxRequest) (InboxOutput, error) {
		return provider(ctx).List(ctx, inboxInput(in))
	})
	if err != nil {
		return nil, err
	}
	return []app.Operation{op}, nil
}
