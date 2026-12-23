// SPDX-License-Identifier: MIT

package retry

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/llm"
)

// requests counts what the last stream call sent, on the client side: a loaded
// machine may give up before the server has even started the handler.
var requests int

// stream opens a stream to handler with a silence limit and reads it to its end.
func stream(t *testing.T, ctx context.Context, limit time.Duration, handler func(w http.ResponseWriter, flush func(), gone <-chan struct{})) (string, error) {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		handler(w, func() { w.(http.Flusher).Flush() }, r.Context().Done())
	}))
	defer srv.Close()
	requests = 0
	resp, err := DoHTTPStream(ctx, &http.Client{Timeout: limit}, func() (*http.Request, error) {
		requests++
		return http.NewRequestWithContext(ctx, http.MethodGet, srv.URL, nil)
	}, 1<<20)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(resp.Body)
	return string(b), err
}

func TestStream_ALongAnswerOutlivesOneTimeout(t *testing.T) {
	got, err := stream(t, context.Background(), 2*time.Second, func(w http.ResponseWriter, flush func(), _ <-chan struct{}) {
		for range 6 {
			_, _ = io.WriteString(w, "x")
			flush()
			time.Sleep(500 * time.Millisecond)
		}
	})
	if err != nil || got != "xxxxxx" {
		t.Fatalf("got %q, %v; want the whole 3 s answer", got, err)
	}
}

func TestStream_ASilentProviderIsGivenUpOnce(t *testing.T) {
	for name, first := range map[string]string{"before the first byte": "", "partway": "half"} {
		t.Run(name, func(t *testing.T) {
			got, err := stream(t, context.Background(), time.Second, func(w http.ResponseWriter, flush func(), gone <-chan struct{}) {
				if first != "" {
					_, _ = io.WriteString(w, first)
					flush()
				}
				<-gone
			})
			if !errors.Is(err, llm.ErrNoAnswer) || errors.Is(err, context.Canceled) {
				t.Errorf("error = %v, want ErrNoAnswer and not a cancel", err)
			}
			if got != first || requests != 1 {
				t.Errorf("read %q after %d request(s), want %q after 1", got, requests, first)
			}
		})
	}
}

func TestStream_KeepAlivesAloneDoNotLastForever(t *testing.T) {
	_, err := stream(t, context.Background(), 100*time.Millisecond, func(w http.ResponseWriter, flush func(), gone <-chan struct{}) {
		for {
			select {
			case <-gone:
				return
			case <-time.After(20 * time.Millisecond):
				_, _ = io.WriteString(w, ":\n")
				flush()
			}
		}
	})
	if !errors.Is(err, llm.ErrNoAnswer) {
		t.Errorf("error = %v, want ErrNoAnswer", err)
	}
}

func TestStream_TheUsersCancelStaysACancel(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	_, err := stream(t, ctx, time.Minute, func(w http.ResponseWriter, flush func(), gone <-chan struct{}) {
		flush()
		cancel()
		<-gone
	})
	if !errors.Is(err, context.Canceled) || errors.Is(err, llm.ErrNoAnswer) {
		t.Errorf("error = %v, want the cancel", err)
	}
}
