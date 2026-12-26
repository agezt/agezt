// SPDX-License-Identifier: MIT

package chatwebhook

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
		Kind:      "mattermost",
		Token:     "tok",
		Allowlist: channel.NewAllowlist([]string{"alice"}),
		Handler: func(_ context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			ran.Add(1)
			return channel.Reply{}, nil
		},
	})
	ctx := context.Background()
	ch.dispatch(ctx, inbound{sender: "alice", id: "p-1", text: "hi"})
	ch.dispatch(ctx, inbound{sender: "alice", id: "p-1", text: "hi"})
	for i := 0; i < dedupCapacity+16; i++ {
		ch.dispatch(ctx, inbound{sender: "stranger", id: fmt.Sprintf("spam-%d", i), text: "flood"})
	}
	ch.dispatch(ctx, inbound{sender: "alice", id: "p-1", text: "hi"})
	if got := ran.Load(); got != 1 {
		t.Fatalf("handler ran %d times, want 1", got)
	}
}
