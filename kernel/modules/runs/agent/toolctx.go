// SPDX-License-Identifier: MIT

package agent

import (
	"context"
	"sync/atomic"

	"github.com/agezt/agezt/kernel/contract/policyapi"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/platform/policyctx"
)

// PolicyToolDefFromContext forwards the resolved tool metadata context contract.
func PolicyToolDefFromContext(ctx context.Context) (toolapi.ToolDef, bool) {
	return policyctx.PolicyToolDefFromContext(ctx)
}

// UntrustedObservationTaint retains the observation provenance type identity.
type UntrustedObservationTaint = policyapi.UntrustedObservationTaint

// WithUntrustedObservationTaint forwards the observation provenance contract.
func WithUntrustedObservationTaint(ctx context.Context, t UntrustedObservationTaint) context.Context {
	return policyctx.WithUntrustedObservationTaint(ctx, t)
}

// UntrustedObservationTaintFromContext forwards the observation provenance contract.
func UntrustedObservationTaintFromContext(ctx context.Context) (UntrustedObservationTaint, bool) {
	return policyctx.UntrustedObservationTaintFromContext(ctx)
}

type helperReadKey struct{}

// helperRead is where the agents and tools that a tool starts report that they read text
// from outside: once for the call, whose result then may hold a page's words, and once for
// the run, for a helper that goes on in the background after its call is over.
type helperRead struct{ call, run *atomic.Bool }

func withHelperRead(ctx context.Context, call, run *atomic.Bool) context.Context {
	return context.WithValue(ctx, helperReadKey{}, helperRead{call, run})
}

// TellRead reports to the tool call on whose behalf ctx works, if any, that text from
// outside was read.
func TellRead(ctx context.Context) {
	if read, ok := ctx.Value(helperReadKey{}).(helperRead); ok {
		read.call.Store(true)
		read.run.Store(true)
	}
}
