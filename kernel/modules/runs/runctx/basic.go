// SPDX-License-Identifier: MIT

package runctx

import (
	"context"
	"time"

	"github.com/agezt/agezt/kernel/edict"
)

// RunStringSetting records whether a model/system value came from the named
// profile, which the boot resumer can reload, or an explicit per-run override.
// The source belongs to the value itself: a later setter replaces both.
type RunStringSetting struct {
	Value       string
	ProfileSlug string
}

func runStringSettingFromCtx(ctx context.Context, key ctxKey) RunStringSetting {
	v, _ := ctx.Value(key).(RunStringSetting)
	return v
}

// SystemSetting returns the run's system-prompt setting: the value and the
// profile it came from. An empty Value means the run carries no system
// override; an empty ProfileSlug means the value was an explicit per-run
// override (and cannot be reconstructed on restart).
func SystemSetting(ctx context.Context) RunStringSetting {
	return runStringSettingFromCtx(ctx, ctxKeySystem)
}

// ModelSetting returns the run's model setting: the value and the profile it
// came from, with the same reading as SystemSetting.
func ModelSetting(ctx context.Context) RunStringSetting {
	return runStringSettingFromCtx(ctx, ctxKeyModel)
}

// CloneStringMap copies a string map; nil for an empty one.
func CloneStringMap(in map[string]string) map[string]string {
	if len(in) == 0 {
		return nil
	}
	out := make(map[string]string, len(in))
	for key, value := range in {
		out[key] = value
	}
	return out
}

// RootFromCtx returns the correlation of the ROOT run of a delegation tree (the
// top-level lead), propagated to every descendant so a tree-wide cap can be
// attributed to the whole tree rather than a single spawner. Empty when not in
// a delegated context.
func RootFromCtx(ctx context.Context) string {
	if v, ok := ctx.Value(ctxKeyRoot).(string); ok {
		return v
	}
	return ""
}

// WithRoot stamps the root correlation of a delegation tree on the context, so
// every descendant can be attributed to the tree.
func WithRoot(ctx context.Context, root string) context.Context {
	return context.WithValue(ctx, ctxKeyRoot, root)
}

// WithTrustCeiling returns a context capping autonomous tool-use at `ceiling` for
// the run started with it (SPEC-16 §4 initiative.max_trust). The policy hook
// consults it so a normally auto-allowed capability is downgraded to Ask (or
// Deny) within this run. ceiling >= LevelAllow is a no-op (no clamp). Used by the
// standing-order runner to bound an order's autonomy.
//
// The ceiling is monotonically TIGHTENING down a delegation tree: if the context
// already carries a tighter (lower) ceiling, that one is kept. A child run (e.g. a
// delegated sub-agent whose profile declares a looser TrustCeiling) can therefore
// never loosen the bound its parent was started with — only narrow it. Without
// this, WithAgentProfile re-applying a target profile's higher ceiling would
// overwrite a standing-order initiative cap and let delegation escape it
// (CWE-269, security finding VULN-001).
func WithTrustCeiling(ctx context.Context, ceiling edict.TrustLevel) context.Context {
	if ceiling >= edict.LevelAllow {
		// "No clamp" must not erase an existing tighter ceiling: leave ctx as-is so
		// any inherited cap survives.
		return ctx
	}
	if existing, ok := TrustCeilingFromCtx(ctx); ok && existing < ceiling {
		ceiling = existing
	}
	return context.WithValue(ctx, ctxKeyTrustCeiling, ceiling)
}

// TrustCeilingFromCtx returns the run's trust ceiling and whether one was set.
func TrustCeilingFromCtx(ctx context.Context) (edict.TrustLevel, bool) {
	v, ok := ctx.Value(ctxKeyTrustCeiling).(edict.TrustLevel)
	return v, ok
}

// WithImages returns a context carrying image-attachment references for the run
// started with it (M93). They flow into the agent loop's initial user message.
// Empty is a no-op. The caller (control plane) only sets this after the M91
// vision gate confirms the active model is vision-capable.
func WithImages(ctx context.Context, images []string) context.Context {
	if len(images) == 0 {
		return ctx
	}
	return context.WithValue(ctx, ctxKeyImages, images)
}

// ImagesFromCtx returns the run's image references.
func ImagesFromCtx(ctx context.Context) []string {
	if v, ok := ctx.Value(ctxKeyImages).([]string); ok {
		return v
	}
	return nil
}

// WithJSONMode returns a context requesting structured (JSON) output for the run
// started with it (M314). It flows into the agent loop's CompletionRequest.JSONMode,
// so a provider with a native JSON mode constrains its output. false is a no-op.
// Used by the OpenAI-compatible API to honour a client's response_format.
func WithJSONMode(ctx context.Context, jsonMode bool) context.Context {
	if !jsonMode {
		return ctx
	}
	return context.WithValue(ctx, ctxKeyJSONMode, true)
}

// JSONModeFromCtx reports whether the run asked for structured output.
func JSONModeFromCtx(ctx context.Context) bool {
	v, _ := ctx.Value(ctxKeyJSONMode).(bool)
	return v
}

// WithModel returns a context that overrides the model for the run started with
// it. Empty model is a no-op (the kernel's configured Model is used). The
// override flows into the agent loop's CompletionRequest.Model, so the selected
// provider serves exactly the requested model — the basis for per-request model
// selection from the OpenAI-compatible API.
func WithModel(ctx context.Context, model string) context.Context {
	if model == "" {
		return ctx
	}
	return context.WithValue(ctx, ctxKeyModel, RunStringSetting{Value: model})
}

// ModelFromCtx returns the run's model override, or "" when it has none.
func ModelFromCtx(ctx context.Context) string {
	return runStringSettingFromCtx(ctx, ctxKeyModel).Value
}

// WithSystem returns a context that overrides the base system prompt for the run
// started with it (M148-sibling). Empty is a no-op (the kernel's configured System
// is used). The override REPLACES the configured System; memory/world/skill
// injection still layer on top, so a one-off identity/instruction override can
// be set per run without losing what Agezt knows.
func WithSystem(ctx context.Context, system string) context.Context {
	if system == "" {
		return ctx
	}
	return context.WithValue(ctx, ctxKeySystem, RunStringSetting{Value: system})
}

// SystemFromCtx returns the run's system-prompt override, or "" when it has none.
func SystemFromCtx(ctx context.Context) string {
	return runStringSettingFromCtx(ctx, ctxKeySystem).Value
}

// WithRunTimeout returns a context that overrides the per-run wall-clock budget
// for the run started with it (a per-run counterpart to Config.MaxDuration / M31).
// d <= 0 is a no-op (the configured MaxDuration, if any, applies). Lets a single
// run be bounded without a daemon-wide cap (`agt run --timeout`).
func WithRunTimeout(ctx context.Context, d time.Duration) context.Context {
	if d <= 0 {
		return ctx
	}
	return context.WithValue(ctx, ctxKeyRunTimeout, d)
}

// RunTimeoutFromCtx returns the run's wall-clock budget, or 0 when it has none.
func RunTimeoutFromCtx(ctx context.Context) time.Duration {
	if v, ok := ctx.Value(ctxKeyRunTimeout).(time.Duration); ok {
		return v
	}
	return 0
}

// WithAnswerWanted says that a person waits for this run's answer, so an empty one is
// asked for again. A run that wakes by itself may end in silence on purpose.
func WithAnswerWanted(ctx context.Context) context.Context {
	return context.WithValue(ctx, ctxKeyAnswerWanted, true)
}

// AnswerWanted reports whether WithAnswerWanted marked ctx.
func AnswerWanted(ctx context.Context) bool {
	wanted, _ := ctx.Value(ctxKeyAnswerWanted).(bool)
	return wanted
}

// WithMaxCost returns a context that caps the cumulative provider spend (in
// USD-microcents) for the run started with it (M166) — the per-run cost analogue
// of WithRunTimeout. mc <= 0 is a no-op (uncapped). Lets a single run be bounded
// by money (`agt run --max-cost`) without a daemon-wide ceiling; the Governor's
// daily ceiling still applies on top.
func WithMaxCost(ctx context.Context, mc int64) context.Context {
	if mc <= 0 {
		return ctx
	}
	return context.WithValue(ctx, ctxKeyMaxCost, mc)
}

// MaxCostFromCtx returns the run's spend cap, or 0 when it has none.
func MaxCostFromCtx(ctx context.Context) int64 {
	if v, ok := ctx.Value(ctxKeyMaxCost).(int64); ok {
		return v
	}
	return 0
}
