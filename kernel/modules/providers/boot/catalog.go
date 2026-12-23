// SPDX-License-Identifier: MIT

package boot

// Catalog-driven provider construction: catalogModelIDs + BuildFromCatalog.
// Carved out of runtime.go during the Day 189 god-file split so the main file
// can stay focused on Boot/Reload and the register file can stay focused on
// registration.
// Public API unchanged.

import (
	"fmt"
	"sort"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/governor"
	"github.com/agezt/agezt/kernel/modules/providers/catalog"
)

func catalogModelIDs(cat *catalog.Catalog, providerID string) []string {
	if cat == nil {
		return nil
	}
	entry, ok := cat.Providers[providerID]
	if !ok || len(entry.Models) == 0 {
		return nil
	}
	ids := make([]string, 0, len(entry.Models))
	for m := range entry.Models {
		ids = append(ids, m)
	}
	sort.Strings(ids)
	return ids
}

// BuildFromCatalog finalises a catalog entry into a wire Provider.
// Shared by both the explicit-id path and the alternate-registration path.
// Credentials resolve through d.Lookup (the chained vault+env resolver); the
// wire itself is built by the adapter in d.Ports.
func BuildFromCatalog(d Deps, entry *catalog.Provider, modelOverride string) (llm.Provider, string, string, governor.AuthMode, error) {
	ports, err := d.ports()
	if err != nil {
		return nil, "", "", "", err
	}
	lookup := d.Lookup
	// The daemon has NO default run model. AGEZT_MODEL, when set, is the model
	// every run uses unless per-task routing or a fallback chain overrides it.
	// When AGEZT_MODEL is empty the returned run model stays "" — so cfg.Model is
	// empty and the governor refuses any run that doesn't resolve a model via
	// routing/chain (ErrNoModelConfigured), per the owner's no-default rule.
	//
	// The adapter still needs *a* concrete, catalog-valid model id to construct
	// the provider wire, so when AGEZT_MODEL is empty we fall back to the first
	// catalog model as an INERT construction placeholder. It is never surfaced as
	// a run default (cfg.Model stays "") and is never reached at call time (the
	// governor guard + per-provider model-required errors fire first).
	runModel := modelOverride
	constructModel := modelOverride
	if constructModel == "" {
		constructModel = ports.FirstModelID(entry)
	}
	if constructModel == "" {
		return nil, "", "", "", fmt.Errorf("provider %q in catalog has no models; set %sMODEL", entry.ID, brand.EnvPrefix)
	}
	// Auto-repair a cross-provider default model (don't hard-fail the boot):
	// AGEZT_MODEL may name a model this provider's catalog doesn't serve because
	// it is resolved per-run through routing / a fallback chain on a DIFFERENT
	// provider (e.g. AGEZT_PROVIDER=minimax-coding-plan + AGEZT_MODEL=gpt-5.4,
	// where gpt-5.4 rides @new-chain). The adapter only needs a concrete,
	// catalog-valid id to construct the wire, so fall back to the inert
	// placeholder for CONSTRUCTION while keeping runModel as the override — the
	// governor still resolves the real model per run (or fails that one run with
	// an actionable error), instead of the whole daemon refusing to start.
	//
	// A provider that lists no models at all is one the operator registered by
	// hand (`agt provider connect` writes no model list). There the named model
	// is all anyone knows about it, so it is the one to use.
	if modelOverride != "" && len(entry.Models) == 0 {
		named := *entry
		named.Models = map[string]*catalog.Model{modelOverride: {ID: modelOverride, Name: modelOverride, ToolCall: true}}
		entry = &named
	}
	if modelOverride != "" {
		if _, ok := entry.Models[modelOverride]; !ok {
			placeholder := ports.FirstModelID(entry)
			fmt.Fprintf(d.stderr(),
				"%s: %sMODEL %q is not in provider %q's catalog — treating it as a routing/fallback-chain model and constructing %q with placeholder %q (set %sMODEL to one of this provider's models to silence)\n",
				brand.Binary, brand.EnvPrefix, modelOverride, entry.ID, entry.ID, placeholder, brand.EnvPrefix)
			constructModel = placeholder
		}
	}
	prov, _, err := ports.Build(entry, constructModel, lookup)
	if err != nil {
		return nil, "", "", "", err
	}
	auth := governor.AuthAPIKey
	if len(entry.Env) == 0 {
		auth = governor.AuthLocal
	}
	modelDesc := runModel
	if modelDesc == "" {
		modelDesc = "(unset — resolved from routing/fallback chain per run)"
	}
	desc := fmt.Sprintf("%s(catalog; family=%s, model=%s)", entry.ID, entry.Family(), modelDesc)
	return prov, desc, runModel, auth, nil
}
