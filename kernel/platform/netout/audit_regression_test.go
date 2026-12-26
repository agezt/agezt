// SPDX-License-Identifier: MIT

package netout

import (
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestGatewayGET_StripsKeyHeaderOnCrossOriginRedirect(t *testing.T) {
	var leaked atomic.Value
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		leaked.Store(r.Header.Get("X-Api-Key"))
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	}))
	defer target.Close()

	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, target.URL+"/next", http.StatusFound)
	}))
	defer origin.Close()

	_, status, _, err := GatewayGET(origin.URL, "X-Api-Key", "fixture-secret", 1024)
	if err != nil || status != http.StatusOK {
		t.Fatalf("GatewayGET = status %d err %v, want 200 nil", status, err)
	}
	if got, _ := leaked.Load().(string); got != "" {
		t.Fatalf("redirect leaked X-Api-Key=%q to different origin", got)
	}
}
