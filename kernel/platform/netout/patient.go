// SPDX-License-Identifier: MIT

package netout

import (
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// ChannelClient is OperatorClient for the messaging services. They limit how fast one may
// write, and a long answer goes out in several messages: when a service says 429 and how
// long to wait, the client waits and sends the request again. Such a request was not
// carried out, so nothing arrives twice. The wait counts against timeout.
func ChannelClient(timeout time.Duration) *http.Client {
	client := OperatorClient(timeout)
	client.Transport = patient{client.Transport}
	return client
}

type patient struct{ next http.RoundTripper }

const (
	maxTries = 4
	maxWait  = time.Minute // without a deadline
)

func (p patient) RoundTrip(req *http.Request) (*http.Response, error) {
	for try := 1; ; try++ {
		resp, err := p.next.RoundTrip(req)
		if err != nil || resp.StatusCode != http.StatusTooManyRequests || try == maxTries {
			return resp, err
		}
		wait, told := retryAfter(resp.Header.Get("Retry-After"), time.Now())
		left := maxWait
		if end, ok := req.Context().Deadline(); ok {
			left = time.Until(end)
		}
		if !told || wait >= left {
			return resp, nil
		}
		again := req.Clone(req.Context())
		if req.Body != nil && req.Body != http.NoBody {
			if req.GetBody == nil {
				return resp, nil
			}
			if again.Body, err = req.GetBody(); err != nil {
				return resp, nil
			}
		}
		_, _ = io.CopyN(io.Discard, resp.Body, 64<<10) // so that the connection is used again
		_ = resp.Body.Close()
		select {
		case <-req.Context().Done():
			return nil, req.Context().Err()
		case <-time.After(wait):
		}
		req = again
	}
}

// retryAfter reads how long a service asks to wait: seconds, or a date.
func retryAfter(header string, now time.Time) (time.Duration, bool) {
	header = strings.TrimSpace(header)
	if s, err := strconv.ParseFloat(header, 64); err == nil && s >= 0 && s < 1e6 {
		return max(time.Duration(s*float64(time.Second)), 100*time.Millisecond), true
	}
	if at, err := http.ParseTime(header); err == nil {
		return max(at.Sub(now), 100*time.Millisecond), true
	}
	return 0, false
}
