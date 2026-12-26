// SPDX-License-Identifier: MIT

package irc

import (
	"context"
	"net"
	"runtime"
	"testing"
	"time"
)

func TestSession_DoesNotLeakCloseGoroutine(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			_ = c.Close()
		}
	}()

	ch := New(Config{Server: ln.Addr().String(), Nick: "bot"})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// Warm up once, then measure goroutine growth over 15 failed sessions.
	_ = ch.session(ctx)
	runtime.GC()
	time.Sleep(20 * time.Millisecond)
	base := runtime.NumGoroutine()

	for i := 0; i < 15; i++ {
		_ = ch.session(ctx)
	}
	runtime.GC()
	time.Sleep(50 * time.Millisecond)
	after := runtime.NumGoroutine()
	if after > base+3 {
		t.Fatalf("goroutines grew from %d to %d across 15 sessions", base, after)
	}
}
