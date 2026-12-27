// SPDX-License-Identifier: MIT

package chrome

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sync"

	"github.com/coder/websocket"
)

// conn is a connection to the browser's DevTools protocol.
type conn struct {
	ws      *websocket.Conn
	onEvent func(session, method string, params json.RawMessage) // must not call the browser

	mu      sync.Mutex
	nextID  int64
	waiting map[int64]chan reply
	gone    chan struct{}
}

type reply struct {
	Result json.RawMessage
	Error  *protocolError
}

type protocolError struct {
	Message string `json:"message"`
	Data    string `json:"data"`
}

func (e *protocolError) Error() string {
	if e.Data != "" {
		return e.Message + ": " + e.Data
	}
	return e.Message
}

var errGone = errors.New("the browser has closed")

// maxMessage bounds one message of the browser. A picture of a long page is the largest.
const maxMessage = 128 << 20

func dialBrowser(ctx context.Context, url string, onEvent func(session, method string, params json.RawMessage)) (*conn, error) {
	ws, _, err := websocket.Dial(ctx, url, nil)
	if err != nil {
		return nil, err
	}
	ws.SetReadLimit(maxMessage)
	c := &conn{ws: ws, onEvent: onEvent, waiting: map[int64]chan reply{}, gone: make(chan struct{})}
	go c.read()
	return c, nil
}

func (c *conn) read() {
	defer close(c.gone)
	for {
		_, data, err := c.ws.Read(context.Background())
		if err != nil {
			return
		}
		var m struct {
			ID        int64           `json:"id"`
			Result    json.RawMessage `json:"result"`
			Error     *protocolError  `json:"error"`
			Method    string          `json:"method"`
			Params    json.RawMessage `json:"params"`
			SessionID string          `json:"sessionId"`
		}
		if json.Unmarshal(data, &m) != nil {
			continue
		}
		if m.ID == 0 {
			c.onEvent(m.SessionID, m.Method, m.Params)
			continue
		}
		c.mu.Lock()
		ch := c.waiting[m.ID]
		delete(c.waiting, m.ID)
		c.mu.Unlock()
		if ch != nil {
			ch <- reply{m.Result, m.Error}
		}
	}
}

// call sends a command and reads its answer into out, which may be nil.
func (c *conn) call(ctx context.Context, session, method string, params, out any) error {
	if params == nil {
		params = map[string]any{}
	}
	ch := make(chan reply, 1)
	c.mu.Lock()
	c.nextID++
	id := c.nextID
	c.waiting[id] = ch
	c.mu.Unlock()
	defer func() {
		c.mu.Lock()
		delete(c.waiting, id)
		c.mu.Unlock()
	}()
	msg := map[string]any{"id": id, "method": method, "params": params}
	if session != "" {
		msg["sessionId"] = session
	}
	data, err := json.Marshal(msg)
	if err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	// The write has a context of its own: the library closes the connection when the
	// context of a write ends, and the page must still be read after a step ran out of time.
	if err := c.ws.Write(context.WithoutCancel(ctx), websocket.MessageText, data); err != nil {
		return errGone
	}
	select {
	case r := <-ch:
		if r.Error != nil {
			return fmt.Errorf("%s: %w", method, r.Error)
		}
		if out != nil {
			return json.Unmarshal(r.Result, out)
		}
		return nil
	case <-c.gone:
		return errGone
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (c *conn) close() { _ = c.ws.CloseNow() }
