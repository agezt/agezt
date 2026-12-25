// SPDX-License-Identifier: MIT

package controlplane_test

import (
	"context"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/plugins/providers/mock"
)

// The checks read what the daemon's operations really answer: a number that is read
// wrongly is a zero, and a zero is "nothing happened", so "OK".
func TestHealthReadsTheRealAnswers(t *testing.T) {
	k, _, c, _ := startPair(t, mock.New(mock.FinalText("ok")))
	ctx := context.Background()
	check := func() map[string]map[string]any {
		t.Helper()
		res, err := c.Call(ctx, opapi.HealthCheck, nil)
		if err != nil {
			t.Fatal(err)
		}
		out := map[string]map[string]any{}
		for _, raw := range res["checks"].([]any) {
			row := raw.(map[string]any)
			out[row["name"].(string)] = row
		}
		return out
	}
	for name, row := range check() {
		if name != "budget" && strings.Contains(row["detail"].(string), "could not be checked") { // the test provider keeps no budget
			t.Errorf("%s: %v", name, row["detail"])
		}
	}

	publish := func(kind event.Kind, payload map[string]any) {
		t.Helper()
		if _, err := k.Bus().Publish(event.Spec{Subject: "test", Kind: kind, Actor: "test", Payload: payload}); err != nil {
			t.Fatal(err)
		}
	}
	publish(event.KindProviderFallback, map[string]any{"failed": "acme"})
	publish(event.KindApprovalRequested, map[string]any{"approval_id": "a1", "capability": "shell"})
	publish(event.KindApprovalTimeout, map[string]any{"approval_id": "a1"})
	publish(event.KindWebhookFailed, map[string]any{"url": "http://hook"})
	publish(event.KindNetguardBlocked, map[string]any{"ip": "10.0.0.5", "tool": "http"})
	publish(event.KindRateLimited, map[string]any{"used": 9, "limit_per_min": 5})
	publish(event.KindMeshLoopRefused, map[string]any{})
	got := check()
	for name, word := range map[string]string{
		"provider routing": "a backup had to answer 1", "approvals (HITL)": "nobody answered 1 of 1", "webhooks": "1 of 1",
		"netguard": "1 connection blocked", "ratelimit": "5 a minute are allowed, 9 came", "mesh-loops": "stopped 1 time",
	} {
		if row := got[name]; row["status"] != "WARN" || !strings.Contains(row["detail"].(string), word) {
			t.Errorf("%s = %v, want a warning with %q", name, row, word)
		}
	}
}
