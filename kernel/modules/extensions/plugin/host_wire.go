// SPDX-License-Identifier: MIT

package plugin

// Plugin wire-format helpers: Invoke + InvokeWithProgress + startWaiter +
// Close + call + callWithProgress + writeRequest + writeFrame + readFrame.
// Carved out of host.go during the Day 33 god file split #1.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"strconv"
	"time"

	"github.com/agezt/agezt/kernel/platform/sandbox"
)

func (p *Plugin) Invoke(ctx context.Context, name string, input json.RawMessage) (InvokeResult, error) {
	return p.InvokeWithProgress(ctx, name, input, nil)
}

// InvokeWithProgress is Invoke + per-call progress streaming (M1.ss).
// onProgress is called once per `{"progress":"..."}` notification the
// plugin emits against this request's id. Pass nil to drop progress
// silently (equivalent to Invoke).
//
// **Ordering guarantees.** Progress callbacks fire in the order the
// plugin emitted them, and all are guaranteed to complete BEFORE
// InvokeWithProgress returns its terminal result. This is the
// natural shape for "show the operator what's happening while
// the tool runs."
//
// **Backpressure / blocking.** The callback runs on the host read
// loop. A slow callback throttles further reads from the plugin
// (which then blocks on its stdout write — natural backpressure).
// Callers MUST NOT block indefinitely in cb; do any heavy work
// asynchronously off a channel you populate from the callback.
func (p *Plugin) InvokeWithProgress(
	ctx context.Context,
	name string,
	input json.RawMessage,
	onProgress func(string),
) (InvokeResult, error) {
	params, err := json.Marshal(InvokeParams{Name: name, Input: input})
	if err != nil {
		return InvokeResult{}, fmt.Errorf("plugin: marshal invoke params: %w", err)
	}
	callCtx, cancel := context.WithTimeout(ctx, p.cfg.InvokeTimeout)
	defer cancel()
	raw, err := p.callWithProgress(callCtx, MethodInvoke, params, onProgress)
	if err != nil {
		return InvokeResult{}, err
	}
	var out InvokeResult
	if err := json.Unmarshal(raw, &out); err != nil {
		return InvokeResult{}, fmt.Errorf("plugin: parse invoke result: %w", err)
	}
	return out, nil
}

// startWaiter launches the single goroutine that owns cmd.Wait() for a started
// child, closing the returned channel once the process is reaped. It is what
// guarantees reaping on every death path — self-exit, crash, or kill — not only via
// Close (M422). Exactly one waiter exists per started process; nothing else may call
// cmd.Wait() (a second call would error/race).
func startWaiter(cmd *exec.Cmd) chan struct{} {
	done := make(chan struct{})
	go func() {
		_ = cmd.Wait()
		close(done)
	}()
	return done
}

// Close sends shutdown, gives the plugin DefaultShutdownGrace to
// exit, then kills it. Idempotent — Close on an already-dead
// plugin is a no-op.
func (p *Plugin) Close() error {
	p.closed.Store(true)
	return p.stop()
}

func (p *Plugin) stop() error {
	p.mu.Lock()
	cmd := p.cmd
	stdin := p.stdin
	waitDone := p.waitDone
	p.mu.Unlock()
	alreadyDead := p.dead.Load()

	// Best-effort shutdown notification to a still-live plugin. If the write fails,
	// the process is already gone or unreachable — proceed to kill. Guard a nil
	// stdin so Close is safe on a Plugin that never finished starting (M183).
	// The write is not waited for: a plugin that does not read would keep it for ever.
	if stdin != nil && !alreadyDead {
		if raw, err := frame(Request{ID: "end", Method: MethodShutdown}); err == nil {
			go func() { _ = p.writeTo(stdin, raw, "request") }()
		}
	}

	// Ensure the child is stopped AND reaped on every path (M422). The dedicated
	// per-process waiter owns cmd.Wait(); here we only wait for it (giving a live
	// plugin the grace period) or force it via a process-group kill. Idempotent: a
	// second Close, or a Close after an abnormal markDead, finds waitDone already
	// closed and the kill a no-op — never a double Wait. Skip when there is no
	// started process (half-initialized Plugin, M183).
	if cmd != nil && cmd.Process != nil && waitDone != nil {
		if alreadyDead {
			// markDead doesn't kill (it would race a concurrent Reload swapping
			// p.cmd), so a plugin marked dead for an abnormal reason may still be
			// alive — force teardown now, then let the waiter reap.
			select {
			case <-waitDone: // its number may belong to another program by now
			default:
				sandbox.KillTree(cmd)
			}
			<-waitDone
		} else {
			timer := time.NewTimer(DefaultShutdownGrace)
			defer timer.Stop()
			select {
			case <-waitDone:
			case <-timer.C:
				// Kill the whole process group (M184) so grandchildren are reaped too.
				sandbox.KillTree(cmd)
				<-waitDone
			}
		}
	}
	p.dead.Store(true)
	p.setDeathErr(errors.New("plugin: closed"))
	// Drain pending; readers see "plugin dead" via the death sentinel.
	p.mu.Lock()
	p.dropPending(p.deathError())
	p.mu.Unlock()
	return nil
}

// call sends a request and waits for the matching response. The
// id is minted from nextID. Returns the result bytes (or an error
// derived from a non-empty Response.Error). Equivalent to
// callWithProgress with a nil callback.
func (p *Plugin) call(ctx context.Context, method string, params json.RawMessage) (json.RawMessage, error) {
	return p.callWithProgress(ctx, method, params, nil)
}

// callWithProgress is call + optional per-request progress callback
// (M1.ss). onProgress is invoked once per `{"progress":"..."}`
// notification from the plugin matching this request's id. The
// callback is unregistered in the same defer that drops the
// pending channel, so a slow progress line that arrives after the
// terminal response is dropped (rather than racing the next call's
// re-used id).
func (p *Plugin) callWithProgress(
	ctx context.Context,
	method string,
	params json.RawMessage,
	onProgress func(string),
) (json.RawMessage, error) {
	if p.dead.Load() {
		return nil, fmt.Errorf("plugin: dead: %w", p.deathError())
	}
	id := "q-" + strconv.FormatInt(p.nextID.Add(1), 10)
	ch := make(chan *Response, 1)
	p.mu.Lock()
	// Re-check liveness under the lock. The check above is lock-free, so a Close or
	// markDead could mark the plugin dead and drain `pending` between it and here —
	// and a registration that lands AFTER that drain would never be closed, leaving
	// this caller blocked until its ctx deadline instead of failing fast (M464).
	// markDead/Close set dead and drain under this same lock, so checking here makes
	// registration and teardown mutually exclusive: either we register before the
	// drain (and the drain then closes our channel), or we see dead and bail.
	if p.dead.Load() {
		p.mu.Unlock()
		return nil, fmt.Errorf("plugin: dead: %w", p.deathError())
	}
	p.pending[id] = ch
	said, waitDone := p.said, p.waitDone // of the child that gets this call
	if onProgress != nil {
		p.progress[id] = onProgress
	}
	p.mu.Unlock()

	defer func() {
		p.mu.Lock()
		delete(p.pending, id)
		delete(p.progress, id)
		delete(p.taken, id)
		p.mu.Unlock()
	}()

	if err := p.writeRequest(ctx, Request{ID: id, Method: method, Params: params}); err != nil {
		return nil, err
	}
	p.mu.Lock()
	if p.taken == nil {
		p.taken = map[string]bool{}
	}
	p.taken[id] = true
	p.mu.Unlock()
	select {
	case resp, ok := <-ch:
		if !ok || resp.gone != nil {
			cause := errors.New("it was closed")
			if ok {
				cause = resp.gone
			}
			return nil, p.lost(method, cause, said, waitDone)
		}
		if resp.Error != "" {
			return nil, errors.New(resp.Error)
		}
		return resp.Result, nil
	case <-ctx.Done():
		return nil, fmt.Errorf("plugin: %s: %w", method, ctx.Err())
	}
}

// dropPending ends every call that waits for the child. The caller holds mu.
func (p *Plugin) dropPending(cause error) {
	if cause == nil {
		cause = errors.New("it was closed") // without one it would read as an empty answer
	}
	for id, ch := range p.pending {
		select {
		case ch <- &Response{ID: id, gone: cause}:
		default: // it has its answer
		}
		close(ch)
		delete(p.pending, id)
	}
}

// lost is the error of a call whose child ended before it answered.
func (p *Plugin) lost(method string, cause error, said *sandbox.Tail, waitDone chan struct{}) error {
	words := ""
	if said != nil && waitDone != nil {
		select { // its last words may still be on the way
		case <-waitDone:
		case <-time.After(outputGrace):
		}
		if words = said.Text(given(p.cfg.Env)); words != "" {
			words = "; it said:\n" + words
		}
	}
	if method != MethodInvoke {
		return fmt.Errorf("the plugin ended (%w)%s", cause, words)
	}
	return fmt.Errorf("the plugin ended and gave no answer (%w); if this call changes or sends something, check whether it was done before you repeat it%s", cause, words)
}

func frame(v any) ([]byte, error) {
	raw, err := json.Marshal(v)
	if err != nil {
		return nil, fmt.Errorf("plugin: marshal frame: %w", err)
	}
	return append(raw, '\n'), nil
}

// writeRequest sends req, and waits no longer than ctx: a plugin that stopped reading keeps
// a write for ever. One that has not taken it when the time of the call is over is ended,
// and the next call starts it again, unless it is at work on another call.
func (p *Plugin) writeRequest(ctx context.Context, req Request) error {
	if err := ctx.Err(); err != nil {
		return fmt.Errorf("plugin: %s: %w", req.Method, err)
	}
	raw, err := frame(req)
	if err != nil {
		return err
	}
	p.mu.Lock()
	w, cmd, waitDone := p.stdin, p.cmd, p.waitDone
	p.mu.Unlock()
	written := make(chan error, 1)
	go func() { written <- p.writeTo(w, raw, "request") }()
	select {
	case err := <-written:
		return err
	case <-ctx.Done():
	}
	p.mu.Lock()
	busy := len(p.taken) > 0 // calls that wait for the same pipe do not count
	p.mu.Unlock()
	if busy || !errors.Is(ctx.Err(), context.DeadlineExceeded) || cmd == nil || cmd.Process == nil {
		return fmt.Errorf("plugin: %s: the plugin did not read its input in time; it may still do so, so check whether it was done before you repeat it: %w", req.Method, ctx.Err())
	}
	select {
	case <-written: // it did, at the last moment
	case <-waitDone:
	default:
		sandbox.KillTree(cmd)
	}
	return fmt.Errorf("plugin: %s: the plugin did not read its input in time and was ended: %w", req.Method, ctx.Err())
}

// writeTo serializes a single newline-framed write to a child's stdin on writeMu so frames
// never interleave, but does NOT hold mu across the blocking pipe write — otherwise a plugin
// that floods stdout without draining its stdin would wedge the read loop (deliver needs mu)
// against the stuck writer (M460). The caller names the pipe, because a write that had to wait
// must not go to the child that was started meanwhile.
func (p *Plugin) writeTo(w io.Writer, raw []byte, kind string) error {
	p.writeMu.Lock()
	defer p.writeMu.Unlock()
	if w == nil {
		return fmt.Errorf("plugin: write %s: stdin closed", kind)
	}
	if _, err := w.Write(raw); err != nil {
		return fmt.Errorf("plugin: write %s: %w", kind, err)
	}
	return nil
}

// inboundFrame is the union of Request and Response wire shapes.
// Each line on the plugin's stdout is parsed into this struct;
// the presence of `method` distinguishes a plugin→host callback
// (M1.cb) from a normal response to a host-initiated call.
type inboundFrame struct {
	ID       string          `json:"id"`
	Method   string          `json:"method,omitempty"`
	Params   json.RawMessage `json:"params,omitempty"`
	Result   json.RawMessage `json:"result,omitempty"`
	Error    string          `json:"error,omitempty"`
	Progress string          `json:"progress,omitempty"`

	from io.Writer // the stdin of the child that sent it
}

// readFrame reads one newline-delimited frame from r, bounding the
// total to max bytes (M177). It reads in buffer-sized chunks via
// ReadSlice (which returns bufio.ErrBufferFull when a line is longer
// than the reader's internal buffer); each chunk is copied out before
// the next read, so the returned slice is stable. Once the accumulated
// frame would exceed max, it returns errFrameTooLarge instead of
// allocating further — so an untrusted plugin that never emits '\n'
// (or emits a giant line) can't OOM the daemon. A trailing chunk with
// io.EOF (stream ended mid-line) is returned with that error, matching
// the prior ReadBytes('\n') behavior (the caller treats it as fatal).
