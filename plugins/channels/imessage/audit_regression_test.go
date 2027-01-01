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
	ch.dispatch(ctx, inbound{Sender: "+15550001", ChatGUID: "+15550001", ID: "G1", Text: "hi"})
	ch.dispatch(ctx, inbound{Sender: "+15550001", ChatGUID: "+15550001", ID: "G1", Text: "hi"})
	for i := 0; i < dedupCapacity+16; i++ {
		ch.dispatch(ctx, inbound{Sender: "+15559999", ChatGUID: "+15559999", ID: fmt.Sprintf("S-%d", i), Text: "x"})
	}
	ch.dispatch(ctx, inbound{Sender: "+15550001", ChatGUID: "+15550001", ID: "G1", Text: "hi"})
	if ran.Load() != 1 {
		t.Fatalf("ran = %d, want 1", ran.Load())
	}
}
