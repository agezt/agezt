// SPDX-License-Identifier: MIT

package mcp

// client_conn.go owns the clientConn implementation: the child-process /
// pipe-paired Conn that speaks the JSON-RPC wire format, plus every Conn
// method. The public Conn surface lives in client.go, what both transports
// share (the tool list, the shape of an answer) in wire.go.

import (
	"bufio"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"os/exec"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/agezt/agezt/kernel/platform/sandbox"
)

// goodbye is how long a server may take to end by itself.
const goodbye = 2 * time.Second

// clientConn is the production Conn: one child process, one goroutine that
// reads it and one that writes to it. Neither of them ever waits for a caller,
// and a caller never waits longer than its context allows.
type clientConn struct {
	stdin io.WriteCloser
	out   chan []byte   // lines for the server
	turn  chan struct{} // holds the call that is under way: one at a time

	nextID atomic.Int64
	mu     sync.Mutex
	waitID int64            // the request that is waited for
	answer chan rpcResponse // gets its response

	dead    chan struct{} // closed when the server is gone; why says how
	dieOnce sync.Once
	why     error

	stop      func() // ends the child
	closeOnce sync.Once

	tools []ToolDef
}

// Dial spawns command args... and completes the MCP handshake + tool
// discovery. The child gets a SCRUBBED environment — PATH and friends, never
// AGEZT_* or secret-shaped variables — so a registered server can't read the
// daemon's keys out of its env. The optional env map (M898) is the operator's
// explicit per-server opt-in (e.g. an API token); those entries are injected on
// top of the scrubbed base, so a credentialed server gets exactly what it needs
// without un-scrubbing the daemon's ambient secrets.
func Dial(ctx context.Context, command string, args []string, env map[string]string) (Conn, error) {
	cmd := sandbox.Command(command, args...)
	cmd.Env = appendEnv(sandbox.IsolatedEnv(), env)
	sandbox.OwnTree(cmd)
	cmd.WaitDelay = goodbye // a program it left behind may hold stderr open
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, fmt.Errorf("mcp: stdin: %w", err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, fmt.Errorf("mcp: stdout: %w", err)
	}
	said := &tail{}
	cmd.Stderr = said // its log; only what it said before it failed to start is used
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("mcp: start %s: %w", command, err)
	}
	gone := make(chan struct{})
	c := newClientConn(stdin, stdout, func() {
		select {
		case <-gone: // it ended by itself
		case <-time.After(goodbye / 4):
			sandbox.KillTree(cmd)
			<-gone
		}
	})
	go func() { // reap it when it ends, whoever ended it
		<-c.dead
		late := time.AfterFunc(goodbye, func() { sandbox.KillTree(cmd) })
		_ = cmd.Wait()
		late.Stop()
		close(gone)
	}()

	hctx, cancel := context.WithTimeout(ctx, handshakeTimeout)
	defer cancel()
	if err := c.handshake(hctx); err != nil {
		_ = c.Close()
		return nil, startError(err, cmd, said.text(env))
	}
	return c, nil
}

// startError adds to err what the person needs to put it right: that the server
// did not answer or ended, and its last words. The server is gone by now.
func startError(err error, cmd *exec.Cmd, said string) error {
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		err = fmt.Errorf("mcp: the server did not answer within %s", handshakeTimeout)
	case errors.Is(err, errGone) && cmd.ProcessState != nil:
		err = fmt.Errorf("mcp: the server ended while it started (%s)", cmd.ProcessState)
	}
	if said != "" {
		err = fmt.Errorf("%w; it said:\n%s", err, said)
	}
	return err
}

// newClientConn wires a conn over arbitrary pipes — the testable core.
func newClientConn(stdin io.WriteCloser, stdout io.Reader, stop func()) *clientConn {
	c := &clientConn{
		stdin: stdin,
		out:   make(chan []byte, 64),
		turn:  make(chan struct{}, 1),
		dead:  make(chan struct{}),
		stop:  stop,
	}
	go c.readLoop(stdout)
	go c.writeLoop()
	return c
}

func (c *clientConn) die(why error) {
	c.dieOnce.Do(func() {
		c.why = why
		close(c.dead)
	})
}

// Gone reports whether the server ended, so that it can be started again.
func (c *clientConn) Gone() bool {
	select {
	case <-c.dead:
		return true
	default:
		return false
	}
}

// readLoop hands every message on until EOF or an oversized one. A server talks
// also when nobody asked it anything; what nobody waits for is dropped.
func (c *clientConn) readLoop(r io.Reader) {
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 64*1024), maxFrameBytes)
	for sc.Scan() {
		var msg rpcResponse
		if json.Unmarshal(sc.Bytes(), &msg) != nil {
			continue // a log line among the messages
		}
		if msg.Method != "" {
			c.serve(msg)
			continue
		}
		c.mu.Lock()
		if c.answer != nil && msg.is(c.waitID) {
			c.answer <- msg // has room for it
			c.answer = nil
		}
		c.mu.Unlock()
	}
	why := errGone
	if errors.Is(sc.Err(), bufio.ErrTooLong) {
		why = fmt.Errorf("%w: it sent a message larger than %d MB", errGone, maxFrameBytes>>20)
	}
	c.die(why)
}

// serve answers a request of the server. Some end the connection when a ping has
// no answer. This client offers nothing else, and says so.
func (c *clientConn) serve(msg rpcResponse) {
	if len(msg.ID) == 0 || string(msg.ID) == "null" || len(msg.ID) > maxIDBytes {
		return // a notification, or an id that is there to be sent back at length
	}
	reply := map[string]any{"jsonrpc": "2.0", "id": msg.ID}
	if msg.Method == "ping" {
		reply["result"] = map[string]any{}
	} else {
		reply["error"] = map[string]any{"code": -32601, "message": "method not found"}
	}
	c.offer(reply)
}

// offer queues a message that may be lost: the reader must not wait for the writer.
func (c *clientConn) offer(v any) {
	if b, err := json.Marshal(v); err == nil {
		select {
		case c.out <- append(b, '\n'):
		default:
		}
	}
}

// writeLoop is the only one that writes: a server that stopped reading blocks this
// goroutine, and not the call, which has a deadline.
func (c *clientConn) writeLoop() {
	for {
		select {
		case b := <-c.out:
			if _, err := c.stdin.Write(b); err != nil {
				c.die(errGone)
				return
			}
		case <-c.dead:
			return
		}
	}
}

// handshake: initialize → initialized notification → tools/list.
func (c *clientConn) handshake(ctx context.Context) error {
	var initRes json.RawMessage
	err := c.roundTrip(ctx, "initialize", initParams(protocolVersion), &initRes)
	if err != nil {
		return fmt.Errorf("mcp: initialize: %w", err)
	}
	if err := c.send(ctx, rpcRequest{JSONRPC: "2.0", Method: "notifications/initialized"}); err != nil {
		return fmt.Errorf("mcp: initialized notification: %w", err)
	}
	if c.tools, err = listTools(ctx, c.roundTrip); err != nil {
		return fmt.Errorf("mcp: tools/list: %w", err)
	}
	return nil
}

// Tools implements Conn.
func (c *clientConn) Tools() []ToolDef {
	out := make([]ToolDef, len(c.tools))
	copy(out, c.tools)
	return out
}

// Call implements Conn: one tools/call, content flattened to text.
func (c *clientConn) Call(ctx context.Context, tool string, args json.RawMessage) (string, bool, error) {
	return callTool(ctx, c.roundTrip, tool, args)
}

// Close implements Conn.
func (c *clientConn) Close() error {
	c.closeOnce.Do(func() {
		_ = c.stdin.Close() // polite: EOF lets a well-behaved server exit
		timer := time.NewTimer(goodbye)
		defer timer.Stop()
		select {
		case <-c.dead:
		case <-timer.C:
			c.die(errGone)
		}
		if c.stop != nil {
			c.stop()
		}
	})
	return nil
}

// roundTrip sends one request and waits for ITS response. One is under way at a
// time: many servers handle no more.
func (c *clientConn) roundTrip(ctx context.Context, method string, params any, out any) error {
	select {
	case c.turn <- struct{}{}:
		defer func() { <-c.turn }()
	case <-ctx.Done():
		return ctx.Err()
	case <-c.dead:
		return c.why
	}
	id := c.nextID.Add(1)
	answer := make(chan rpcResponse, 1)
	c.mu.Lock()
	c.waitID, c.answer = id, answer
	c.mu.Unlock()
	if err := c.send(ctx, rpcRequest{JSONRPC: "2.0", ID: &id, Method: method, Params: params}); err != nil {
		return err
	}
	select {
	case resp := <-answer:
		return resp.into(method, out)
	case <-ctx.Done():
		c.offer(rpcRequest{JSONRPC: "2.0", Method: "notifications/cancelled", Params: map[string]any{"requestId": id}})
		return ctx.Err()
	case <-c.dead:
		select {
		case resp := <-answer: // its last words
			return resp.into(method, out)
		default:
		}
		return c.why
	}
}

func (c *clientConn) send(ctx context.Context, req rpcRequest) error {
	b, err := json.Marshal(req)
	if err != nil {
		return err
	}
	select {
	case c.out <- append(b, '\n'):
		return nil
	case <-ctx.Done():
		return ctx.Err()
	case <-c.dead:
		return c.why
	}
}

// maxIDBytes is the longest id of a request that is answered.
const maxIDBytes = 200

// tail keeps the end of what is written to it.
type tail struct {
	mu  sync.Mutex
	buf []byte
	cut bool // something before buf is gone
}

const (
	tailBytes  = 1000     // what is shown
	tailBuffer = 64 << 10 // what is kept, so that a secret is found whole before the cut
)

func (t *tail) Write(p []byte) (int, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.buf = append(t.buf, p...)
	if extra := len(t.buf) - tailBuffer; extra > 0 {
		t.buf = append(t.buf[:0], t.buf[extra:]...)
		t.cut = true
	}
	return len(p), nil
}

// text is the end of it, without the secrets that the server was given.
func (t *tail) text(env map[string]string) string {
	t.mu.Lock()
	defer t.mu.Unlock()
	out := string(t.buf)
	names := slices.Collect(maps.Keys(env))
	// The longest first: a short value may be a part of a long one.
	slices.SortFunc(names, func(a, b string) int {
		return cmp.Or(len(env[b])-len(env[a]), strings.Compare(a, b))
	})
	for _, name := range names {
		if len(env[name]) >= 4 {
			out = strings.ReplaceAll(out, env[name], "("+name+")")
		}
	}
	if t.cut && len(names) > 0 { // it may begin with the end of a secret
		out = out[min(len(out), len(env[names[0]])):]
	}
	out = strings.TrimSpace(out)
	if extra := len(out) - tailBytes; extra > 0 {
		out = out[extra:]
	}
	return strings.ToValidUTF8(out, "")
}
