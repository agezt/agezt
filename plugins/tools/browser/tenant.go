// SPDX-License-Identifier: MIT

package browser

import (
	"context"
	"path/filepath"

	"github.com/agezt/agezt/kernel/tenantctx"
)

// forTenant returns the tool as the run may use it. One tool serves every tenant, and a
// session acts as whoever signed in there: a tenant has its own sessions, and neither the
// owner's nor the owner's own browser. The names of sessions are easy to guess.
func (t *ActionTool) forTenant(ctx context.Context) *ActionTool {
	id := tenantctx.Tenant(ctx)
	if id == "" {
		return t
	}
	own := *t
	own.AllowUserProfile, own.AllowRemoteCDP = false, false
	if own.SessionRoot = ""; t.TenantsDir != "" {
		own.SessionRoot = filepath.Join(t.TenantsDir, id, "browser-sessions")
	}
	return &own
}
