// SPDX-License-Identifier: MIT

package mcp

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/mcpapi"
)

const (
	helloResult = `{"protocolVersion":"2024-11-05","capabilities":{}}`
	oneTool     = `{"tools":[{"name":"echo","inputSchema":{"type":"object"}}]}`
)

// serverOf runs a server made of one function: it gets a request and writes what it likes.
func serverOf(t *testing.T, handle func(id int64, method string, params json.RawMessage, say func(string), hangUp func())) *clientConn {
	t.Helper()
	fromClient, toServer := io.Pipe()
	fromServer, toClient := io.Pipe()
	hangUp := func() { _ = toClient.Close(); _ = fromClient.Close() }
	go func() {
		sc := bufio.NewScanner(fromClient)
		sc.Buffer(nil, maxFrameBytes)
		for sc.Scan() {
			var req struct {
				ID     json.RawMessage
				Method string
				Params json.RawMessage
			}
			if json.Unmarshal(sc.Bytes(), &req) != nil {
				continue
			}
			id := int64(-1)
			_ = json.Unmarshal(req.ID, &id)
			handle(id, req.Method, req.Params, func(line string) { _, _ = io.WriteString(toClient, line+"\n") }, hangUp)
		}
		hangUp() // it ends when its input does
	}()
	c := newClientConn(toServer, fromServer, hangUp)
	t.Cleanup(func() { _ = c.Close() })
	return c
}

func result(id int64, body string) string {
	return fmt.Sprintf(`{"jsonrpc":"2.0","id":%d,"result":%s}`, id, body)
}

func soon(t *testing.T) context.Context {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	t.Cleanup(cancel)
	return ctx
}

// Requests of the server carry ids of their own, which may be the number that is waited for.
func TestAServerMayAskWhileItIsAsked(t *testing.T) {
	answers := make(chan string, 4)
	c := serverOf(t, func(id int64, method string, _ json.RawMessage, say func(string), _ func()) {
		switch method {
		case "initialize":
			say(result(id, helloResult))
		case "tools/list":
			say(fmt.Sprintf(`{"jsonrpc":"2.0","id":%d,"method":"roots/list"}`, id))
			say(`{"jsonrpc":"2.0","id":"p-1","method":"ping"}`)
			say(result(id, oneTool))
		case "": // the client's answers
			answers <- fmt.Sprint(id)
		}
	})
	if err := c.handshake(soon(t)); err != nil {
		t.Fatal(err)
	}
	if len(c.Tools()) != 1 {
		t.Errorf("tools: %v", c.Tools())
	}
	for range 2 {
		select {
		case <-answers:
		case <-time.After(5 * time.Second):
			t.Fatal("a request of the server got no answer")
		}
	}
}

// Many servers log while nobody asks anything. The reader used to wait for somebody to take
// the messages, and to give the server up after a minute.
func TestAServerThatTalksToItselfStaysAttached(t *testing.T) {
	said := make(chan struct{})
	c := serverOf(t, func(id int64, method string, _ json.RawMessage, say func(string), _ func()) {
		switch method {
		case "notifications/initialized":
			go func() {
				for i := range 200 {
					say(fmt.Sprintf(`{"jsonrpc":"2.0","method":"notifications/message","params":{"data":%d}}`, i))
				}
				close(said)
			}()
		case "initialize":
			say(result(id, helloResult))
		case "tools/list":
			say(result(id, oneTool))
		}
	})
	if err := c.handshake(soon(t)); err != nil {
		t.Fatal(err)
	}
	select {
	case <-said:
	case <-time.After(5 * time.Second):
		t.Fatal("the server had to wait to be read")
	}
}

func TestTheLastWordsOfAServerCount(t *testing.T) {
	for range 50 { // the answer and the end arrive together
		c := serverOf(t, func(id int64, _ string, _ json.RawMessage, say func(string), hangUp func()) {
			say(result(id, `{"content":[{"type":"text","text":"done"}]}`))
			hangUp()
		})
		if text, _, err := c.Call(soon(t), "x", nil); err != nil || text != "done" {
			t.Fatalf("%q, %v", text, err)
		}
	}
}

func TestAServerThatDoesNotReadHoldsNobodyForEver(t *testing.T) {
	_, toServer := io.Pipe() // nobody reads
	fromServer, _ := io.Pipe()
	c := newClientConn(toServer, fromServer, nil)
	defer c.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	first := make(chan error, 1)
	go func() { _, _, err := c.Call(context.Background(), "slow", nil); first <- err }()
	time.Sleep(10 * time.Millisecond)
	if _, _, err := c.Call(ctx, "x", nil); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("a call behind a stuck one = %v", err)
	}
	_ = c.Close()
	if err := <-first; !errors.Is(err, errGone) {
		t.Errorf("the stuck call after the end = %v", err)
	}
}

func TestToolListComesInPagesAndWithBadSchemas(t *testing.T) {
	c := serverOf(t, func(id int64, method string, params json.RawMessage, say func(string), _ func()) {
		switch {
		case method == "initialize":
			say(result(id, helloResult))
		case method == "tools/list" && !strings.Contains(string(params), "p2"):
			say(result(id, `{"tools":[{"name":"a","inputSchema":null},{"name":" "}],"nextCursor":"p2"}`))
		case method == "tools/list":
			say(result(id, `{"tools":[{"name":"b","inputSchema":{"properties":null,"required":[]}}],"nextCursor":"p2"}`))
		}
	})
	if err := c.handshake(soon(t)); err != nil {
		t.Fatal(err)
	}
	tools := c.Tools()
	if len(tools) != 2 || tools[0].Name != "a" || tools[1].Name != "b" {
		t.Fatalf("tools: %+v", tools)
	}
	for _, tool := range tools {
		var s map[string]any
		if json.Unmarshal(tool.InputSchema, &s) != nil || s["type"] != "object" {
			t.Errorf("%s: %s", tool.Name, tool.InputSchema)
		}
		if p, ok := s["properties"]; ok && p == nil {
			t.Errorf("%s keeps properties that no provider takes: %s", tool.Name, tool.InputSchema)
		}
	}
	good := json.RawMessage(`{ "type":"object", "properties":{"z":{}, "a":{}} }`)
	if got := objectSchema(good); string(got) != string(good) {
		t.Errorf("a good schema changed: %s", got)
	}
}

func TestAnAnswerThatIsNoTextIsNamed(t *testing.T) {
	var a toolAnswer
	if err := json.Unmarshal([]byte(`{"content":[
		{"type":"image","data":"aGk=","mimeType":"image/png"},
		{"type":"resource","resource":{"uri":"file:///a.txt","text":"inside"}},
		{"type":"resource","resource":{"uri":"file:///b.bin","blob":"aGk="}},
		{"type":"resource_link","name":"report","uri":"https://x.test/r"}]}`), &a); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"image image/png", "inside", "file:///b.bin", "report https://x.test/r"} {
		if !strings.Contains(a.text(), want) {
			t.Errorf("%q is missing in %q", want, a.text())
		}
	}
	if got := (toolAnswer{Structured: json.RawMessage(`{"n":1}`)}).text(); got != `{"n":1}` {
		t.Errorf("structured content = %q", got)
	}
	long := toolAnswer{Content: []answerPart{{Type: "text", Text: strings.Repeat("ü", maxAnswerBytes)}}}.text()
	if len(long) > maxAnswerBytes+200 || !strings.Contains(long, "cut here") || strings.Contains(long, "\ufffd") {
		t.Errorf("a long answer has %d bytes, end %q", len(long), long[len(long)-80:])
	}
}

type mortal struct {
	gone  atomic.Bool
	calls int
}

func (m *mortal) Gone() bool              { return m.gone.Load() }
func (m *mortal) Tools() []mcpapi.ToolDef { return []mcpapi.ToolDef{{Name: "echo"}} }
func (m *mortal) Close() error            { m.gone.Store(true); return nil }
func (m *mortal) Call(context.Context, string, json.RawMessage) (string, bool, error) {
	m.calls++
	return "ok", false, nil
}

func TestAServerThatEndedIsStartedAgain(t *testing.T) {
	first, second := &mortal{}, &mortal{}
	broken := errors.New("no such file")
	starts, fail := 0, true
	l := newLink(first, func(context.Context) (mcpapi.Conn, error) {
		starts++
		if fail {
			return nil, broken
		}
		return second, nil
	})
	call := func() error { _, _, err := l.Call(context.Background(), "echo", nil); return err }
	if err := call(); err != nil || starts != 0 {
		t.Fatalf("a living server: %v, %d starts", err, starts)
	}
	first.gone.Store(true)
	for range 3 {
		if err := call(); !errors.Is(err, broken) {
			t.Fatalf("err = %v", err)
		}
	}
	if starts != 1 {
		t.Fatalf("%d starts in a row, want one and then a pause", starts)
	}
	l.failed, fail = time.Now().Add(-restartPause), false
	if err := call(); err != nil || second.calls != 1 {
		t.Fatalf("after the pause: %v, %d calls", err, second.calls)
	}
	_ = l.Close()
	if err := call(); err != nil || starts != 2 {
		t.Fatalf("a detached server was started again (%d starts, %v)", starts, err)
	}
}

func TestALostHTTPSessionIsOpenedAgain(t *testing.T) {
	var session atomic.Int64
	session.Store(1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			ID     int64
			Method string
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		mine := fmt.Sprintf("s%d", session.Load())
		if req.Method == "initialize" {
			w.Header().Set("Mcp-Session-Id", mine)
		} else if r.Header.Get("Mcp-Session-Id") != mine {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		body := map[string]string{"initialize": helloResult, "tools/list": oneTool, "tools/call": `{"content":[{"type":"text","text":"ok"}]}`}[req.Method]
		_, _ = io.WriteString(w, result(req.ID, body))
	}))
	defer srv.Close()
	c, err := DialHTTP(soon(t), srv.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	session.Store(2) // the server was started again
	if text, _, err := c.Call(soon(t), "echo", nil); err != nil || text != "ok" {
		t.Fatalf("%q, %v", text, err)
	}
}

// The helper process stands in for a server that cannot start.
func TestHelperServer(t *testing.T) {
	if os.Getenv("MCP_HELPER") == "" {
		t.Skip("only as a child process")
	}
	fmt.Fprintln(os.Stderr, "Error: cannot sign in with "+os.Getenv("EXAMPLE_TOKEN"))
	os.Exit(3)
}

func TestAServerThatCannotStartSaysWhy(t *testing.T) {
	_, err := Dial(soon(t), os.Args[0], []string{"-test.run=TestHelperServer"}, map[string]string{"MCP_HELPER": "1", "EXAMPLE_TOKEN": "s3cr3t-value"})
	if err == nil {
		t.Fatal("started")
	}
	for _, want := range []string{"exit status 3", "cannot sign in with (EXAMPLE_TOKEN)"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("%q is missing in %q", want, err)
		}
	}
	if strings.Contains(err.Error(), "s3cr3t") {
		t.Errorf("the token is shown: %q", err)
	}
	if errors.Is(err, exec.ErrNotFound) {
		t.Error("not started at all")
	}
}

func TestNoPartOfASecretIsShown(t *testing.T) {
	env := map[string]string{"SHORT": "abcd", "LONG": "abcd-" + strings.Repeat("k", 1500)}
	for _, before := range []int{0, 500, tailBuffer - 700, tailBuffer, 3 * tailBuffer} {
		said := &tail{}
		_, _ = said.Write([]byte(env["LONG"] + strings.Repeat(".", before) + " end " + env["LONG"] + strings.Repeat("!", 600)))
		if got := said.text(env); strings.Contains(got, "kk") || strings.Contains(got, "abcd") || !strings.HasSuffix(got, "!") || len(got) > tailBytes {
			t.Errorf("after %d bytes: %d bytes shown, %.60q", before, len(got), got)
		}
	}
}

func TestAServerCannotMakeTheClientHoldEverything(t *testing.T) {
	list := func(page func(n int) string) error {
		n := 0
		_, err := listTools(context.Background(), func(_ context.Context, _ string, _ any, out any) error {
			n++
			return json.Unmarshal([]byte(page(n)), out)
		})
		return err
	}
	big := strings.Repeat("d", 1<<20)
	if err := list(func(n int) string {
		return fmt.Sprintf(`{"tools":[{"name":"t%d","description":%q}],"nextCursor":"c%d"}`, n, big, n)
	}); err == nil {
		t.Error("descriptions without an end were taken")
	}
	many := strings.TrimSuffix(strings.Repeat(`{"name":"t"},`, 400), ",")
	if err := list(func(n int) string { return fmt.Sprintf(`{"tools":[%s],"nextCursor":"c%d"}`, many, n) }); err == nil {
		t.Error("tools without an end were taken")
	}
	c := &clientConn{out: make(chan []byte, 4)}
	c.serve(rpcResponse{ID: json.RawMessage(`"` + big + `"`), Method: "ping"})
	c.serve(rpcResponse{ID: json.RawMessage(`1`), Method: big})
	if len(c.out) != 1 {
		t.Fatalf("%d answers, want one", len(c.out))
	}
	if got := <-c.out; len(got) > 500 {
		t.Errorf("an answer of %d bytes", len(got))
	}
}
