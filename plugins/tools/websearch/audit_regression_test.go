// SPDX-License-Identifier: MIT

package websearch

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestWebSearch_SurfacesBodyReadError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hj, ok := w.(http.Hijacker)
		if !ok {
			t.Error("hijack unsupported")
			return
		}
		conn, buf, err := hj.Hijack()
		if err != nil {
			return
		}
		_, _ = buf.WriteString("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 1000\r\n\r\n<html>partial")
		_ = buf.Flush()
		_ = conn.Close()
	}))
	defer srv.Close()

	tool := New()
	tool.Endpoint = srv.URL
	tool.AllowLoopback = true
	raw, _ := json.Marshal(map[string]string{"query": "test"})
	res, err := tool.Invoke(context.Background(), raw)
	if err != nil {
		t.Fatalf("unexpected go error: %v", err)
	}
	if !strings.Contains(res.Output, "read failed") {
		t.Fatalf("expected read failed note, got %s", res.Output)
	}
}
