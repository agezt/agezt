// SPDX-License-Identifier: MIT

package fetch

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/agezt/agezt/kernel/contract/remoteapi"
)

type auditIndex struct{}

func (auditIndex) PutEntry(a remoteapi.Artifact, data []byte, _ int64) (remoteapi.Artifact, error) {
	a.ID = "id1"
	a.Size = int64(len(data))
	return a, nil
}

func TestFetch_ZeroValueNowDoesNotPanicAndRejectsDotDotName(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain")
		_, _ = w.Write([]byte("hello"))
	}))
	defer srv.Close()

	tool := &Tool{AllowAll: true, AllowLoopback: true}
	tool.SetIndex(auditIndex{})
	raw, _ := json.Marshal(map[string]string{"url": srv.URL + "/ok.txt"})
	res, err := tool.Invoke(context.Background(), raw)
	if err != nil || res.IsError {
		t.Fatalf("Invoke failed: res=%+v err=%v", res, err)
	}
	if got := nameFromURL("http://example.com/.."); got == ".." {
		t.Fatalf("nameFromURL returned %q, must not return ..", got)
	}
}
