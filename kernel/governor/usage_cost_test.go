// SPDX-License-Identifier: MIT

package governor

import (
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
)

// The limit of a run must count like the ledger: what comes from the cache costs less.
func TestUsageMicrocentsCountsTheCache(t *testing.T) {
	const model = "claude-sonnet-4-6"
	u := llm.Usage{InputTokens: 100_000, CachedInputTokens: 90_000, CacheWriteInputTokens: 10_000, OutputTokens: 1000}
	if got, want := UsageMicrocents(model, u), costMicrocentsCached(model, 100_000, 90_000, 10_000, 1000); got != want {
		t.Errorf("%d, want %d", got, want)
	}
	if full := CostMicrocents(model, 100_000, 1000); UsageMicrocents(model, u)*3 > full {
		t.Errorf("cached: %d, full price: %d", UsageMicrocents(model, u), full)
	}
}
