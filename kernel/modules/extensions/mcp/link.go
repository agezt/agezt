// SPDX-License-Identifier: MIT

package mcp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/agezt/agezt/kernel/contract/mcpapi"
)

// restartPause is how long a server that could not be started again is left alone. A run
// that keeps calling it would otherwise start it over and over.
const restartPause = 15 * time.Second

// link is an attachment that outlives its server: when the server ended, the next call
// starts it again. The person attached it and did not detach it, so a crash must not take
// its tools away until somebody looks.
type link struct {
	dial func(ctx context.Context) (mcpapi.Conn, error)

	starting chan struct{} // holds whoever starts it again
	failed   time.Time     // when that failed last, and why; held by starting
	failure  error

	mu     sync.Mutex
	conn   mcpapi.Conn
	closed bool
}

func newLink(conn mcpapi.Conn, dial func(context.Context) (mcpapi.Conn, error)) *link {
	return &link{dial: dial, conn: conn, starting: make(chan struct{}, 1)}
}

// current returns the connection, and whether its server ended.
func (l *link) current() (mcpapi.Conn, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	mortal, ok := l.conn.(interface{ Gone() bool })
	return l.conn, ok && !l.closed && mortal.Gone()
}

// Tools implements mcpapi.Conn.
func (l *link) Tools() []mcpapi.ToolDef {
	conn, _ := l.current()
	return conn.Tools()
}

// Call implements mcpapi.Conn. A call that the server took down with it is not made again:
// it may have taken effect.
func (l *link) Call(ctx context.Context, tool string, args json.RawMessage) (string, bool, error) {
	conn, gone := l.current()
	if gone {
		var err error
		if conn, err = l.restart(ctx); err != nil {
			return "", false, err
		}
	}
	return conn.Call(ctx, tool, args)
}

func (l *link) restart(ctx context.Context) (mcpapi.Conn, error) {
	select {
	case l.starting <- struct{}{}:
		defer func() { <-l.starting }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	old, gone := l.current()
	if !gone {
		return old, nil // another call has done it
	}
	if l.failure != nil && time.Since(l.failed) < restartPause {
		return nil, l.failure
	}
	conn, err := l.dial(ctx)
	if err != nil {
		if errors.Is(ctx.Err(), context.Canceled) {
			return nil, ctx.Err()
		}
		l.failed, l.failure = time.Now(), fmt.Errorf("the MCP server ended and could not be started again: %w", err)
		return nil, l.failure
	}
	l.failure = nil
	_ = old.Close()
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.closed { // detached meanwhile
		_ = conn.Close()
		return nil, errors.New("the MCP server was detached")
	}
	l.conn = conn
	return conn, nil
}

// Close implements mcpapi.Conn.
func (l *link) Close() error {
	l.mu.Lock()
	l.closed = true
	conn := l.conn
	l.mu.Unlock()
	return conn.Close()
}
