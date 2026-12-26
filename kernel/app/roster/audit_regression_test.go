// SPDX-License-Identifier: MIT

package roster

import (
	"context"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/agentapi"
)

func TestGraveyard_HugeOlderThanDaysStillFilters(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	svc := NewGraveyard(func() []agentapi.Profile {
		return []agentapi.Profile{{Slug: "r1", Retired: true, RetiredMS: now.UnixMilli() - 60_000}}
	}, func() time.Time { return now })
	out := svc.Graveyard(context.Background(), 36500)
	if out.Count != 0 {
		t.Fatalf("Count = %d, want 0 for just-retired agent", out.Count)
	}
}
