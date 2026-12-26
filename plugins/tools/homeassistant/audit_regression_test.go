// SPDX-License-Identifier: MIT

package homeassistant

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestCallService_NullDataDoesNotPanic(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`[]`))
	}))
	defer srv.Close()

	tool := New()
	tool.BaseURL = srv.URL
	tool.Token = "tok"
	tool.AllowedServices = []string{"light.turn_on"}
	tool.HTTP = srv.Client()
	raw, _ := json.Marshal(map[string]any{
		"operation": "call_service",
		"domain":    "light",
		"service":   "turn_on",
		"entity_id": "light.living_room",
		"data":      nil,
	})
	res, err := tool.Invoke(context.Background(), raw)
	if err != nil || res.IsError {
		t.Fatalf("Invoke failed: res=%+v err=%v", res, err)
	}
}
