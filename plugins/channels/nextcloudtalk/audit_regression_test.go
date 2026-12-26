// SPDX-License-Identifier: MIT

package nextcloudtalk

import (
	"context"
	"fmt"
	"sync/atomic"
	"testing"

	"github.com/agezt/agezt/kernel/channel"
)

func TestDispatch_StrangersDoNotEvictDedup(t *testing.T) {
	var ran atomic.Int32
	ch := New(Config{
		Allowlist: channel.NewAllowlist([]string{"tokOK"}),
		Handler: func(_ context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			ran.Add(1)
			return channel.Reply{}, nil
		},
	})
	ctx := context.Background()
	ch.dispatch(ctx, inbound{token: "tokOK", text: "ping", id: "m1"})
	ch.dispatch(ctx, inbound{token: "tokOK", text: "ping", id: "m1"})
	for i := 0; i < dedupCapacity+16; i++ {
		ch.dispatch(ctx, inbound{token: "tokNO", text: "spam", id: fmt.Sprintf("u%d", i)})
	}
	ch.dispatch(ctx, inbound{token: "tokOK", text: "ping", id: "m1"})
	if ran.Load() != 1 {
		t.Fatalf("ran = %d, want 1", ran.Load())
	}
}
