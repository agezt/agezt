// SPDX-License-Identifier: MIT

package boot

import (
	"fmt"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/governor"
	"github.com/agezt/agezt/kernel/modules/providers/catalog"
)

func Boot(d Deps) (*Result, error) {
	ports, err := d.ports()
	if err != nil {
		return nil, err
	}
	cat := d.Catalog
	reg := governor.NewRegistry()
	// M997: opt-in; empty by default → providers registered unwrapped. The
	// stack is built ONCE per boot cycle and applied to the primary and every
	// alternate alike.
	wrap := ports.Wrap(d.get)
	if wrap == nil {
		return nil, fmt.Errorf("provider boot: the middleware wrapper is nil (wiring error)")
	}
	primary, primaryDesc, model, authMode, err := SelectPrimary(d)
	if err != nil {
		// A key that is gone, such as after a restore, must not keep the daemon down: the
		// place to give it a new one is the console.
		fmt.Fprintf(d.stderr(), "%s: the model provider cannot be used: %v\n", brand.Binary, err)
		primary, primaryDesc, model = unconfiguredProvider{why: err}, "unconfigured ("+err.Error()+")", d.get(brand.EnvPrefix+"MODEL")
		authMode = governor.AuthLocal
	}
	primaryName := primary.Name()
	if err := reg.Register(&governor.ProviderInfo{
		Name:     primaryName,
		Provider: wrap(primary),
		AuthMode: authMode,
		Models:   catalogModelIDs(cat, primaryName),
	}); err != nil {
		return nil, fmt.Errorf("register primary: %w", err)
	}

	// Track which catalog providers actually got registered — the eligible
	// set for cross-provider down-routing (M40). Keyed by catalog provider id,
	// so it matches catalog lookups. (For the "unconfigured" sentinel this is a
	// non-catalog name that simply won't match, which is fine.) The set is
	// mutex-guarded and REFRESHED by Reload — the altFinder closure below reads
	// it live instead of freezing the boot-time snapshot.
	registered := registerAlternates(reg, d, primaryName, wrap, false)
	extraProviders := len(registered) - 1 // everything but the primary
	es := &eligibleSet{m: registered}
	liveEligible.Store(reg, es)

	// No offline mock fallback: the daemon never silently answers with a mock
	// (owner rule). When the primary fails and no fallback chain / alternate
	// serves the request, the governor surfaces the real error.
	fallbackDesc := ""

	// A limit that cannot be read must neither stop the daemon nor lift the limit.
	ceiling, cerr := governor.ParseDailyCeiling(d.get(brand.EnvPrefix + "DAILY_CEILING"))
	if cerr != nil {
		ceiling = governor.DefaultDailyCeilingMicrocents
		fmt.Fprintf(d.stderr(), "agezt: AGEZT_DAILY_CEILING: %v; using $%s\n", cerr, governor.FormatDailyCeiling(ceiling))
	}

	ec, err := governorConfigFromEnv(d.Get)
	if err != nil {
		return nil, err
	}

	// The alternative finder: same-provider by default, cross-provider (among
	// the actually-registered providers, read from the LIVE eligibility set)
	// when enabled.
	altFinder := cat.ToolCapableAlternative
	if ec.crossDownRoute {
		altFinder = func(model string) (string, bool) {
			return cat.ToolCapableAlternativeAmong(model, es.has)
		}
	}

	gov, err := governor.New(governor.Config{
		Registry:                reg,
		ResponseCacheTTL:        ec.respCacheTTL,
		DailyCeilingMicrocents:  ceiling,
		RateLimitPerMin:         ec.ratePerMin,
		TaskRoutes:              ec.taskRoutes,
		TaskRouteRequires:       ec.taskRequires,
		TaskModelOverrides:      ec.taskModels,
		TaskModelChains:         ec.taskModelChains,
		FallbackChains:          ec.fallbackChains,
		DefaultChain:            ec.defaultChain,
		TaskBudgets:             ec.taskBudgets,
		StrictModelCapabilities: ec.strictCaps,
		StrictPricing:           ec.strictPricing,
		DownRouteToolModels:     ec.downRoute,
		ModelToolCapable: func(model string) (bool, bool) {
			_, m := cat.FindModel(model)
			if m == nil {
				return false, false
			}
			return m.ToolCall, true
		},
		ToolCapableAlternative: altFinder,
		ModelJSONNative: func(model string) (bool, bool) {
			p, m := cat.FindModel(model)
			if p == nil || m == nil {
				return false, false
			}
			return catalog.FamilySupportsNativeJSONMode(p.Family()), true
		},
		ModelStrictToolArgsNative: cat.StrictToolArgsNative,
	})
	if err != nil {
		return nil, err
	}
	desc := fmt.Sprintf("primary=%s%s, daily_ceiling=$%.2f",
		primaryDesc, fallbackDesc, float64(ceiling)/1e9)
	if ec.strictCaps {
		desc += ", strict-capabilities"
	}
	if ec.downRoute {
		if ec.crossDownRoute {
			desc += ", tool-downrouting(cross)"
		} else {
			desc += ", tool-downrouting"
		}
	}
	if extraProviders > 0 {
		desc += fmt.Sprintf(", model-routable_alternates=%d", extraProviders)
	}
	if len(ec.taskRoutes) > 0 {
		desc += fmt.Sprintf(", task_routes=%d", len(ec.taskRoutes))
	}
	if len(ec.taskBudgets) > 0 {
		desc += fmt.Sprintf(", task_budgets=%d", len(ec.taskBudgets))
	}
	return &Result{
		Governor: gov,
		Primary:  primaryName,
		Model:    model,
		Desc:     desc,
		AuthMode: authMode,
		Eligible: es.has,
	}, nil
}

// Reload is the hot-reload path (`agt provider reload` / control plane
// provider_reload): it re-runs the same selection + registration logic Boot
// uses against fresh Deps (freshly loaded catalog + credential chain) and
// atomically swaps the Governor's primary. Ordering is LOAD-BEARING: every
// registry mutation (sentinel removal, alternate reconciliation) happens
// BEFORE gov.Replace(primary), because Replace rebuilds the governor's cached
// primary/fallback routing chains from the registry — alternates registered
// after Replace would be invisible to routing until the next reload.
//
// Returns the freshly-resolved run model so the caller can k.SetModel it
// (M816: without that, the governor routes to the new provider while runs
// still carry the OLD model id).
//
// DELIBERATE (survey decision, 2026-08): the governor env knobs
// (AGEZT_RATE_PER_MIN, TASK_ROUTES, MODEL_STRICT, PRICING_STRICT, DOWNROUTE,
// LLM_CACHE_TTL, ...) are NOT re-read here — a malformed live edit must not
// fail a provider reload. They remain boot-only until a follow-up ApplyConfig
// pass. Task-model chains already have their own live path (chainsSetter).
func Reload(gov *governor.Governor, d Deps) (string, error) {
	ports, err := d.ports()
	if err != nil {
		return "", err
	}
	// M997 middleware follows the current env, same as Boot — and is built once
	// per reload cycle, so the primary and the alternates share one stack.
	wrap := ports.Wrap(d.get)
	if wrap == nil {
		return "", fmt.Errorf("provider boot: the middleware wrapper is nil (wiring error)")
	}
	// Re-run the same selection logic the boot path uses. Errors are surfaced
	// to the operator rather than swallowed — a missing credential after
	// rotation should be visible immediately, not next time the daemon happens
	// to dispatch an LLM call.
	prov, _, model, auth, err := SelectPrimary(d)
	var unusable error
	if err != nil {
		// Without a provider that works there is nothing to keep, and a key that was
		// added for another one must count at once, as it would after a restart.
		if _, none := gov.Registry().Get(UnconfiguredName); !none {
			return "", fmt.Errorf("select primary: %w", err)
		}
		unusable = fmt.Errorf("the model provider cannot be used: %w", err)
		prov, auth = unconfiguredProvider{why: err}, governor.AuthLocal
	}
	// Demote the stale "unconfigured" sentinel before installing the real one
	// (M816). When the daemon booted with no AGEZT_PROVIDER, Boot registered
	// the unconfigured sentinel as the PRIMARY. Registry.Replace only swaps an
	// entry of the SAME name, so replacing "unconfigured" with "deepseek" would
	// APPEND deepseek behind the sentinel — leaving the sentinel at primary[0],
	// still refusing every run (the first-run-wizard case: add a key + set
	// AGEZT_PROVIDER, reload, but runs still error "no provider configured").
	// Remove the sentinel entirely — it has no fallback role. If the reload
	// still resolves to the sentinel (operator added a key but no
	// AGEZT_PROVIDER), we keep it.
	reg := gov.Registry()
	if prov.Name() != UnconfiguredName {
		reg.Remove(UnconfiguredName) // no-op when absent
	}
	// Reconcile alternates through the SAME path Boot uses (replace semantics +
	// stale-drop sweep), middleware-wrapped like Boot.
	eligible := registerAlternates(reg, d, prov.Name(), wrap, true)
	// Refresh the LIVE cross-provider down-route eligibility set the
	// governor's altFinder closure reads (drift fix: it used to stay frozen at
	// the boot-time snapshot).
	if v, ok := liveEligible.Load(reg); ok {
		v.(*eligibleSet).set(eligible)
	}
	// The primary is installed LAST via gov.Replace, which also rebuilds the
	// routing chains over the reconciled registry.
	chosen := &governor.ProviderInfo{
		Name:     prov.Name(),
		Provider: wrap(prov),
		AuthMode: auth,
		Models:   catalogModelIDs(d.Catalog, prov.Name()),
	}
	if err := reg.Replace(chosen); err != nil {
		return "", fmt.Errorf("registry replace: %w", err)
	}
	// The one that was first before may still be there, as one of the others.
	reg.Promote(chosen.Name)
	if err := gov.Replace(chosen); err != nil {
		return "", fmt.Errorf("registry replace: %w", err)
	}
	if unusable != nil {
		return "", unusable // the others are in place; still say it
	}
	return model, nil
}

// catalogModelIDs returns the sorted model ids the catalog lists for the given
// provider id, used to populate ProviderInfo.Models for per-request routing.
// Returns nil when the catalog or entry is absent (e.g. the mock primary).
