// SPDX-License-Identifier: MIT

package mastodon

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestPrime_ComparesNotificationIDsNumerically(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode([]map[string]any{
			{"id": "1000000", "type": "mention", "status": map[string]any{"content": "<p>new</p>", "account": map[string]any{"acct": "a"}}},
			{"id": "999999", "type": "mention", "status": map[string]any{"content": "<p>old</p>", "account": map[string]any{"acct": "a"}}},
		})
	}))
	defer srv.Close()

	ch := New(Config{Server: srv.URL, Token: "tok"})
	if !ch.prime(context.Background()) {
		t.Fatal("prime failed")
	}
	if ch.since != "1000000" {
		t.Fatalf("since = %q, want %q", ch.since, "1000000")
	}
}
