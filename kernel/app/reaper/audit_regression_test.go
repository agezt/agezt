// SPDX-License-Identifier: MIT

package reaper

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	agentsapi "github.com/agezt/agezt/kernel/modules/agents/api"
)

func TestScan_ClampsHugeIdleAndStaleDays(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	var gotIdle, gotStale int64
	svc := New(func(idle, stale int64) agentsapi.ReaperReport {
		gotIdle, gotStale = idle, stale
		return agentsapi.ReaperReport{}
	}, func() time.Time { return now })
	if _, err := svc.Scan(context.Background(), ScanRequest{
		IdleDays:  json.RawMessage("106752"),
		StaleDays: json.RawMessage("106752"),
	}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	if gotIdle >= now.UnixMilli() || gotStale >= now.UnixMilli() {
		t.Fatalf("cutoffs wrapped to future: idle=%d stale=%d now=%d", gotIdle, gotStale, now.UnixMilli())
	}
}
