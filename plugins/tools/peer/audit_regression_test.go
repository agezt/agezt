// SPDX-License-Identifier: MIT

package peer

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestInvoke_RejectsInvalidJSONOn200(t *testing.T) {
	tool := NewWithTenants(map[string]Peer{"p1": {Name: "p1", URL: "http://example.invalid"}}, nil)
	tool.post = func(context.Context, string, string, []byte) (int, []byte, error) {
		return 200, []byte(`<html>error</html>`), nil
	}
	raw, _ := json.Marshal(map[string]string{"task": "hello"})
	res, err := tool.Invoke(context.Background(), raw)
	if err != nil {
		t.Fatalf("unexpected go error: %v", err)
	}
	if !res.IsError {
		t.Fatalf("expected IsError=true on invalid JSON 200 response, got %+v", res)
	}
}

// A peer that answered may have done the task: another one must not do it again.
func TestInvoke_ABrokenAnswerIsNotRunOnAnotherPeer(t *testing.T) {
	var runs atomic.Int32
	node := func() *httptest.Server {
		return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.HasSuffix(r.URL.Path, "/models") {
				_, _ = w.Write([]byte(`{"data":[{"id":"m"}],"models":["m"]}`))
				return
			}
			runs.Add(1)
			w.Header().Set("Content-Length", "1000")
			_, _ = w.Write([]byte(`{"answer":`)) // and then the connection ends
		}))
	}
	a, b := node(), node()
	defer a.Close()
	defer b.Close()
	tool := NewWithTenants(map[string]Peer{"a": {Name: "a", URL: a.URL}, "b": {Name: "b", URL: b.URL}}, nil)
	tool.list = func(context.Context, Peer) ([]string, error) { return []string{"m"}, nil }
	raw, _ := json.Marshal(map[string]string{"task": "send the invoice", "model": "m"})
	res, err := tool.Invoke(context.Background(), raw)
	if err != nil || !res.IsError || !strings.Contains(res.Output, "broke off") {
		t.Fatalf("got %+v, %v", res, err)
	}
	if n := runs.Load(); n != 1 {
		t.Fatalf("the task ran on %d peers, want 1", n)
	}
}
