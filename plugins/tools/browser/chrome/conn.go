// SPDX-License-Identifier: MIT

package chrome

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"sync"

	"github.com/coder/websocket"
)

// conn is a connection to the browser's DevTools protocol.
type conn struct {
	pipe    transport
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

// transport carries messages to and from the browser.
type transport interface {
	read() ([]byte, error)
	write(msg []byte) error
	close()
}

type eventFunc = func(session, method string, params json.RawMessage)

func newConn(t transport, onEvent eventFunc) *conn {
	c := &conn{pipe: t, onEvent: onEvent, waiting: map[int64]chan reply{}, gone: make(chan struct{})}
	go c.readAll()
	return c
}

// socket is the connection to a browser that already runs.
type socket struct{ ws *websocket.Conn }

func (s socket) read() ([]byte, error) {
	_, b, err := s.ws.Read(context.Background())
	return b, err
}
func (s socket) write(b []byte) error {
	return s.ws.Write(context.Background(), websocket.MessageText, b)
}
func (s socket) close() { _ = s.ws.CloseNow() }

func dialBrowser(ctx context.Context, url string, onEvent eventFunc) (*conn, error) {
	ws, _, err := websocket.Dial(ctx, url, nil)
	if err != nil {
		return nil, err
	}
	ws.SetReadLimit(maxMessage)
	return newConn(socket{ws}, onEvent), nil
}

// pipes are the connection to a browser that this package started: nobody else on the
// computer can reach it, as they could a port. Each message ends with a zero byte.
type pipes struct {
	in  *bufio.Reader
	out *os.File
	mu  sync.Mutex
	end func()
}

func (p *pipes) read() ([]byte, error) {
	var msg []byte
	for {
		part, err := p.in.ReadSlice(0)
		if len(msg)+len(part) > maxMessage {
			return nil, errors.New("the browser sent too much at once")
		}
		msg = append(msg, part...)
		if err == nil {
			return msg[:len(msg)-1], nil
		}
		if !errors.Is(err, bufio.ErrBufferFull) {
			return nil, err
		}
	}
}

func (p *pipes) write(msg []byte) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	_, err := p.out.Write(append(msg, 0))
	return err
}

func (p *pipes) close() { p.end() }

func (c *conn) readAll() {
	defer close(c.gone)
	for {
		data, err := c.pipe.read()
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
	return c.send(ctx, session, method, params)(out)
}

// send sends a command and returns how to wait for its answer, once. A page that stands
// still answers nothing until it may go on, but it does what it was told before that.
func (c *conn) send(ctx context.Context, session, method string, params any) (wait func(out any) error) {
	failed := func(err error) func(any) error { return func(any) error { return err } }
	if params == nil {
		params = map[string]any{}
	}
	ch := make(chan reply, 1)
	c.mu.Lock()
	c.nextID++
	id := c.nextID
	c.waiting[id] = ch
	c.mu.Unlock()
	forget := func() {
		c.mu.Lock()
		delete(c.waiting, id)
		c.mu.Unlock()
	}
	msg := map[string]any{"id": id, "method": method, "params": params}
	if session != "" {
		msg["sessionId"] = session
	}
	data, err := json.Marshal(msg)
	if err == nil {
		err = ctx.Err()
	}
	if err == nil && c.pipe.write(data) != nil {
		err = errGone
	}
	if err != nil {
		forget()
		return failed(err)
	}
	return func(out any) error {
		defer forget()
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
}

func (c *conn) close() { c.pipe.close() }
