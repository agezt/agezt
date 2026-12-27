// SPDX-License-Identifier: MIT

package boot

// Provenance: Package boot: unconfiguredProvider stub + UnconfiguredName
//             const. This is the Provider the runtime falls back to when the catalog
//             has zero eligible entries — every completion attempt fails fast with
//             an actionable message telling the operator to add a provider + key +
//             model. Extracted from boot.go during the Day-211 god-file
//             split. Public API unchanged.

import (
	"context"
	"fmt"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/modules/providers/api"
)

// UnconfiguredName is the Name() of the sentinel primary registered when no
// LLM provider is configured. The reload path keys off it to swap in a real
// provider once the operator configures one, and the daemon's first-run nudge
// compares Result.Primary against it.
const UnconfiguredName = api.UnconfiguredName

// unconfiguredProvider is the daemon's primary when NO LLM provider is
// configured (AGEZT_PROVIDER unset). The daemon ships with no default provider
// or model (owner rule: "hiçbir default provider/model"), so a fresh install
// boots with this sentinel: the daemon, Web UI, and Setup all run, but any LLM
// call fails fast with an actionable message telling the operator to add a
// provider + key and a model (via AGEZT_MODEL or a routing/fallback chain). It
// is swapped for a real provider by the reload path once one is configured.
type unconfiguredProvider struct {
	why error // what is wrong with the provider that was chosen, if one was
}

func (unconfiguredProvider) Name() string { return UnconfiguredName }
func (p unconfiguredProvider) Complete(ctx context.Context, _ llm.CompletionRequest) (*llm.CompletionResponse, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if p.why != nil {
		return nil, fmt.Errorf("the model provider cannot be used: %w. Set it up again under Setup in the console, or with `%s provider creds set`", p.why, brand.CLI)
	}
	return nil, fmt.Errorf("no LLM provider configured — add a provider and API key (Setup → Providers, or set %sPROVIDER) and a model (%sMODEL, a per-task route, or a fallback chain)", brand.EnvPrefix, brand.EnvPrefix)
}
