// SPDX-License-Identifier: MIT

package retry

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
)

func TestExplainSaysWhatTheProviderSaid(t *testing.T) {
	for _, c := range []struct {
		status int
		body   string
		want   string
	}{
		{401, `{"error":{"message":"Incorrect API key","type":"x"}}`, "the provider does not accept the key (status 401): Incorrect API key"},
		{404, `{"error":"model 'x' not found"}`, "the provider does not know this model or address (status 404): model 'x' not found"},
		{400, `[{"error":{"message":"bad field"}}]`, "the provider refused the request (status 400): bad field"},
		{403, `{"message":"no access"}`, "the key may not use this (status 403): no access"},
		{500, `{"code":7}`, `the provider has a problem of its own (status 500): {"code":7}`},
		{502, "<html><h1>Bad gateway</h1></html>", "the provider has a problem of its own (status 502)"},
		{429, "slow down", "too many requests, or the quota is used up (status 429): slow down"},
		{429, "", "too many requests, or the quota is used up (status 429)"},
	} {
		if got := Explain(c.status, c.body); got != c.want {
			t.Errorf("%d %s:\n got %q\nwant %q", c.status, c.body, got, c.want)
		}
	}
}

// A login page with status 200 used to read as an answer that broke off.
func TestAWebPageIsNoAnswer(t *testing.T) {
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls++
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = io.WriteString(w, "<html>sign in</html>")
	}))
	defer srv.Close()
	build := func() (*http.Request, error) {
		return http.NewRequestWithContext(t.Context(), http.MethodPost, srv.URL, strings.NewReader("{}"))
	}
	if _, _, err := DoHTTP(t.Context(), srv.Client(), build, 1<<20); !errors.Is(err, ErrWebPage) {
		t.Errorf("DoHTTP: %v", err)
	}
	if resp, err := DoHTTPStream(t.Context(), srv.Client(), build, 1<<20); !errors.Is(err, ErrWebPage) {
		if resp != nil {
			resp.Body.Close()
		}
		t.Errorf("DoHTTPStream: %v", err)
	}
	if calls != 2 {
		t.Errorf("%d requests, want 2: asking again gives the same page", calls)
	}
}

func TestRetriesAreTold(t *testing.T) {
	var told []llm.Retry
	ctx := llm.WithRetryNotice(context.Background(), func(r llm.Retry) { told = append(told, r) })
	err := Do(ctx, Config{MaxRetries: 2, BaseDelay: 1, MaxDelay: 1}, func() error { return &HTTPError{StatusCode: 503, Body: "later"} })
	if err == nil || len(told) != 2 || told[1].Attempt != 2 || told[1].Of != 2 || told[1].Err == nil {
		t.Fatalf("err %v, told %+v", err, told)
	}
}

func TestUnreachableNamesTheHostOnly(t *testing.T) {
	_, err := http.Get("http://127.0.0.1:1/v1/chat?key=SECRET")
	got := Unreachable(&TransientError{Err: err})
	if !strings.HasPrefix(got.Error(), "the provider cannot be reached at 127.0.0.1:1: ") || strings.Contains(got.Error(), "SECRET") {
		t.Errorf("%v", got)
	}
	if err := Unreachable(llm.ErrNoAnswer); !errors.Is(err, llm.ErrNoAnswer) {
		t.Errorf("%v", err)
	}
	if err := BrokeOff(io.ErrUnexpectedEOF); !errors.Is(err, io.ErrUnexpectedEOF) {
		t.Errorf("%v", err)
	}
}

func TestExplainMasksARepeatedKey(t *testing.T) {
	key := "sk-" + strings.Repeat("Ab3dE5fG", 6) // joined here: scanners take it for a real one
	if got := Explain(401, `{"error":{"message":"Incorrect API key provided: `+key+`."}}`); strings.Contains(got, key) || !strings.Contains(got, "Incorrect API key") {
		t.Errorf("%s", got)
	}
}
