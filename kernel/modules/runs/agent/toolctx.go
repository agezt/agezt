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

// withHelperRead gives the tools of a run a place where the agents they start report that
// they read text from outside.
func withHelperRead(ctx context.Context, read *atomic.Bool) context.Context {
	return context.WithValue(ctx, helperReadKey{}, read)
}

// tellRead reports to the run that started this one, if any, that it read text from outside:
// its answer may hold a page's words.
func tellRead(ctx context.Context) {
	if read, _ := ctx.Value(helperReadKey{}).(*atomic.Bool); read != nil {
		read.Store(true)
	}
}
