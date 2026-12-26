// SPDX-License-Identifier: MIT

package imessage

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
		Allowlist: channel.NewAllowlist([]string{"+15550001"}),
		Handler: func(_ context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			ran.Add(1)
			return channel.Reply{}, nil
		},
	})
	ctx := context.Background()
	ch.dispatch(ctx, inbound{sender: "+15550001", chatGUID: "+15550001", id: "G1", text: "hi"})
	ch.dispatch(ctx, inbound{sender: "+15550001", chatGUID: "+15550001", id: "G1", text: "hi"})
	for i := 0; i < dedupCapacity+16; i++ {
		ch.dispatch(ctx, inbound{sender: "+15559999", chatGUID: "+15559999", id: fmt.Sprintf("S-%d", i), text: "x"})
	}
	ch.dispatch(ctx, inbound{sender: "+15550001", chatGUID: "+15550001", id: "G1", text: "hi"})
	if ran.Load() != 1 {
		t.Fatalf("ran = %d, want 1", ran.Load())
	}
}
