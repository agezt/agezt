// SPDX-License-Identifier: MIT

package controlplane

// Provenance: Control-plane Client: NewClient + ProbeExisting + ErrServerError +
//             Call + CallRaw + Stream + StreamUntilCancel. Code extracted from
//             client.go during the Day-202 god-file split. Public API unchanged.

import (
	"bufio"
	"context"
	"fmt"
	"github.com/agezt/agezt/internal/atomicfile"
	"github.com/agezt/agezt/kernel/platform/filestore"
	"os"
	"strings"
	"time"

	"encoding/json"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/event"
	"path/filepath"
)

// Client connects to a running agezt daemon's control plane.
type Client struct {
	addr  string
	token string
}

// NewClient loads the address and token from <baseDir>/runtime/. Returns
// an error (with hint) if either file is absent — the daemon isn't running.
func NewClient(baseDir string) (*Client, error) {
	addrPath := filepath.Join(baseDir, "runtime", addrFile)
	tokenPath := filepath.Join(baseDir, "runtime", tokenFile)
	addrBytes, err := atomicfile.ReadFile(addrPath)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, fmt.Errorf("AGEZT is not running (home: %s)", baseDir)
		}
		return nil, fmt.Errorf("controlplane: read addr: %w", err)
	}
	// Token resolution: AGEZT_TOKEN overrides the on-disk primary token, so a
	// tenant operator can present their tenant token (M38) — `AGEZT_TOKEN=<tok>
	// agt --tenant X edict show` connects to the primary control plane but
	// authenticates as tenant X. Falls back to the daemon's primary token file
	// (the single-tenant default). A missing file is only an error when no env
	// override is set.
	token := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "TOKEN"))
	if token == "" {
		tokenBytes, rerr := atomicfile.ReadFile(tokenPath)
		if rerr != nil {
			return nil, fmt.Errorf("controlplane: read token: %w", rerr)
		}
		token = strings.TrimSpace(string(tokenBytes))
	}
	return &Client{
		addr:  strings.TrimSpace(string(addrBytes)),
		token: token,
	}, nil
}

// LockHome keeps a second daemon off a base directory for as long as the first one lives,
// also after that one stopped answering and while it writes its last events. The system
// frees the lock when the process ends, however it ends.
func LockHome(baseDir string, wait time.Duration) (unlock func(), err error) {
	return filestore.LockWithin(filepath.Join(baseDir, "runtime", "daemon"), wait)
}

// ErrHomeInUse: another daemon holds the base directory.
var ErrHomeInUse = filestore.ErrLocked

// ProbeExisting reports whether a live daemon is already serving at the
// address recorded in <baseDir>/runtime. It is the single-instance guard the
// daemon runs before claiming the runtime files: a second daemon on the same
// base dir would overwrite addr/token and silently split clients across two
// kernels writing the same journal — each `agt` call would reach whichever
// daemon wrote the addr file last.
//
// Returns:
//   - (addr, true)  — a daemon answered a status probe; do NOT start another.
//   - (addr, false) — an addr file exists but nothing live answers (a stale
//     leftover from a crash); safe to overwrite.
//   - ("",  false)  — no addr file; no daemon.
func ProbeExisting(baseDir string) (addr string, alive bool) {
	c, err := NewClient(baseDir)
	if err != nil {
		return "", false // no runtime files → no daemon recorded
	}
	ctx, cancel := context.WithTimeout(context.Background(), 1500*time.Millisecond)
	defer cancel()
	if _, err := c.Call(ctx, opapi.Status, nil); err != nil {
		return c.addr, false // recorded but unreachable → stale
	}
	return c.addr, true
}

// ErrServerError wraps a server-side error response.
type ErrServerError struct {
	Msg  string
	Code string // optional domain classification; empty for legacy responses
}

func (e *ErrServerError) Error() string { return e.Msg }

// Call sends a non-streaming command and returns the result map.
func (c *Client) Call(ctx context.Context, cmd string, args map[string]any) (map[string]any, error) {
	conn, err := c.dial(ctx)
	if err != nil {
		return nil, err
	}
	defer conn.Close()

	if err := writeRequest(conn, cmd, args, c.token); err != nil {
		return nil, err
	}
	// Context-aware read: propagate cancellation to the blocking read so
	// Call returns promptly when ctx is done (CWE-666, M992). Without this
	// the read blocks indefinitely on a silent server and Call never
	// returns even after the context expires.
	if err := setReadDeadlineFromCtx(conn, ctx); err != nil {
		return nil, err
	}
	resp, err := readOneResponse(conn)
	if err != nil {
		return nil, mapNetTimeoutToCtxError(ctx, err)
	}
	if resp.Type == RespError {
		return nil, &ErrServerError{Msg: resp.Error, Code: resp.ErrorCode}
	}
	if resp.Type != RespResult {
		return nil, fmt.Errorf("controlplane: unexpected response type %q", resp.Type)
	}
	return resp.Result, nil
}

// CallRaw is Call's byte-preserving sibling: it returns the response's
// "result" object as raw JSON instead of a decoded map[string]any. Use it
// when the result carries data whose exact byte form matters — notably
// journaled events, whose BLAKE3 hash is computed over the canonical payload
// bytes and would NOT survive a round-trip through map[string]any (which
// reorders object keys and renumbers integers). The journal-export bundle
// (M101) relies on this so the exported events still re-verify offline.
func (c *Client) CallRaw(ctx context.Context, cmd string, args map[string]any) (json.RawMessage, error) {
	conn, err := c.dial(ctx)
	if err != nil {
		return nil, err
	}
	defer conn.Close()

	if err := writeRequest(conn, cmd, args, c.token); err != nil {
		return nil, err
	}
	if err := setReadDeadlineFromCtx(conn, ctx); err != nil {
		return nil, err
	}
	reader := bufio.NewReader(conn)
	line, err := reader.ReadBytes('\n')
	if err != nil {
		return nil, mapNetTimeoutToCtxError(ctx, err)
	}
	var resp struct {
		Type      string          `json:"type"`
		Result    json.RawMessage `json:"result"`
		Error     string          `json:"error"`
		ErrorCode string          `json:"error_code"`
	}
	if err := json.Unmarshal(line, &resp); err != nil {
		return nil, fmt.Errorf("controlplane: parse response: %w", err)
	}
	if resp.Type == RespError {
		return nil, &ErrServerError{Msg: resp.Error, Code: resp.ErrorCode}
	}
	if resp.Type != RespResult {
		return nil, fmt.Errorf("controlplane: unexpected response type %q", resp.Type)
	}
	return resp.Result, nil
}

// Stream sends a streaming command (currently only "run"). onEvent is
// called for every event before the final result is returned.
func (c *Client) Stream(ctx context.Context, cmd string, args map[string]any, onEvent func(*event.Event)) (map[string]any, error) {
	conn, err := c.dial(ctx)
	if err != nil {
		return nil, err
	}
	defer conn.Close()

	if err := writeRequest(conn, cmd, args, c.token); err != nil {
		return nil, err
	}
	if err := setReadDeadlineFromCtx(conn, ctx); err != nil {
		return nil, err
	}
	reader := bufio.NewReader(conn)
	for {
		line, err := reader.ReadBytes('\n')
		if err != nil {
			return nil, mapNetTimeoutToCtxError(ctx, err)
		}
		var resp Response
		if err := json.Unmarshal(line, &resp); err != nil {
			return nil, fmt.Errorf("controlplane: parse response: %w", err)
		}
		switch resp.Type {
		case RespEvent:
			if onEvent != nil && resp.Event != nil {
				onEvent(resp.Event)
			}
		case RespResult:
			return resp.Result, nil
		case RespError:
			return nil, &ErrServerError{Msg: resp.Error, Code: resp.ErrorCode}
		default:
			return nil, fmt.Errorf("controlplane: unexpected response type %q", resp.Type)
		}
	}
}

// StreamUntilCancel is Stream's open-ended sibling for commands
// like opapi.PulseSubscribe that never send RespResult — the server
// keeps streaming events until either side closes the connection.
//
// Lifecycle: the call returns when:
//
//   - ctx is cancelled (clean shutdown — returns nil),
//   - the server sends RespError (returns *ErrServerError),
//   - the server closes the conn (returns the wrapped read error).
//
// The ctx-cancelled path needs help: net.Conn reads ignore ctx, so
// we spawn a watcher that closes the conn when ctx is done. The
// subsequent Read returns an error, ctx.Err() is non-nil, and we
// return nil to distinguish operator-Ctrl+C from real failure.
func (c *Client) StreamUntilCancel(ctx context.Context, cmd string, args map[string]any, onEvent func(*event.Event)) error {
	conn, err := c.dial(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()

	if err := writeRequest(conn, cmd, args, c.token); err != nil {
		return err
	}
	done := make(chan struct{})
	defer close(done)
	go func() {
		select {
		case <-ctx.Done():
			_ = conn.Close()
		case <-done:
		}
	}()

	reader := bufio.NewReader(conn)
	for {
		line, err := reader.ReadBytes('\n')
		if err != nil {
			if ctx.Err() != nil {
				return nil // operator cancellation; not a failure
			}
			return fmt.Errorf("%w: %w", ErrConnectionLost, err)
		}
		var resp Response
		if err := json.Unmarshal(line, &resp); err != nil {
			return fmt.Errorf("controlplane: parse response: %w", err)
		}
		switch resp.Type {
		case RespEvent:
			if onEvent != nil && resp.Event != nil {
				onEvent(resp.Event)
			}
		case RespResult:
			// Server-initiated terminus. Pulse doesn't send this, but
			// future commands sharing the helper might.
			return nil
		case RespError:
			return &ErrServerError{Msg: resp.Error, Code: resp.ErrorCode}
		default:
			return fmt.Errorf("controlplane: unexpected response type %q", resp.Type)
		}
	}
}
