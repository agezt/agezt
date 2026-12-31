// SPDX-License-Identifier: MIT

package netout

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestChannelClientWaitsWhenAServiceAsksForIt(t *testing.T) {
	for _, tc := range []struct {
		name, header string
		refusals     int32
		tries        int32
		status       int
	}{
		{"it waits and sends again", "0.05", 2, 3, 200},
		{"not without being told how long", "", 1, 1, 429},
		{"not longer than the request may take", "3600", 1, 1, 429},
		{"not for ever", "0.01", 99, maxTries, 429},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			var tries atomic.Int32
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				body, _ := io.ReadAll(r.Body)
				if string(body) != "hello" || r.Header.Get("Authorization") != "Bot x" {
					t.Errorf("try %d sent %q with %q", tries.Load()+1, body, r.Header.Get("Authorization"))
				}
				if tries.Add(1) <= tc.refusals {
					if tc.header != "" {
						w.Header().Set("Retry-After", tc.header)
					}
					w.WriteHeader(http.StatusTooManyRequests)
				}
			}))
			defer srv.Close()
			req, err := http.NewRequest(http.MethodPost, srv.URL, strings.NewReader("hello"))
			if err != nil {
				t.Fatal(err)
			}
			req.Header.Set("Authorization", "Bot x")
			resp, err := ChannelClient(10 * time.Second).Do(req)
			if err != nil {
				t.Fatal(err)
			}
			defer resp.Body.Close()
			if resp.StatusCode != tc.status || tries.Load() != tc.tries {
				t.Errorf("status %d after %d tries, want %d after %d", resp.StatusCode, tries.Load(), tc.status, tc.tries)
			}
		})
	}
}

func TestRetryAfterReadsADate(t *testing.T) {
	now := time.Date(2026, 12, 31, 12, 0, 0, 0, time.UTC)
	if d, ok := retryAfter("Thu, 31 Dec 2026 12:00:07 GMT", now); !ok || d != 7*time.Second {
		t.Errorf("%v, %v", d, ok)
	}
	if _, ok := retryAfter("soon", now); ok {
		t.Error("a word was taken for a time")
	}
}
