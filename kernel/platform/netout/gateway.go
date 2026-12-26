// SPDX-License-Identifier: MIT

package netout

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/netguard"
)

// GatewayGET performs the bounded guarded GET used by provider and gateway checks.
// It retains a fresh transport, a ten-second background timeout, local/LAN access
// and dial-time refusal of link-local, multicast and unspecified targets.
// The max parameter is the caller's positive body-size bound. Partial reads retain
// the legacy best-effort result; context-aware hosts use GatewayGETContext.
func GatewayGET(fullURL, keyHeader, key string, max int64) (body []byte, status int, contentType string, err error) {
	return GatewayGETContext(context.Background(), fullURL, keyHeader, key, max)
}

// GatewayGETContext preserves the guarded posture and ceiling with the caller context.
func GatewayGETContext(parent context.Context, fullURL, keyHeader, key string, max int64) (body []byte, status int, contentType string, err error) {
	u, perr := url.Parse(fullURL)
	if perr != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, 0, "", &url.Error{Op: "parse", URL: fullURL, Err: perr}
	}
	ctx, cancel := context.WithTimeout(parent, 10*time.Second)
	defer cancel()
	hreq, err := http.NewRequestWithContext(ctx, http.MethodGet, fullURL, nil)
	if err != nil {
		return nil, 0, "", err
	}
	if key != "" {
		hreq.Header.Set(keyHeader, key)
	}
	client := netguard.New(netguard.AllowLoopback(), netguard.AllowPrivate()).HTTPClient(10 * time.Second)
	defer client.CloseIdleConnections()
	if key != "" && keyHeader != "" {
		origin := hreq.URL
		prevRedirect := client.CheckRedirect
		client.CheckRedirect = func(r *http.Request, via []*http.Request) error {
			if r.URL.Scheme != origin.Scheme || !strings.EqualFold(r.URL.Host, origin.Host) {
				r.Header.Del(keyHeader)
			}
			if prevRedirect != nil {
				return prevRedirect(r, via)
			}
			if len(via) >= 10 {
				return http.ErrUseLastResponse
			}
			return nil
		}
	}
	resp, err := client.Do(hreq)
	if err != nil {
		return nil, 0, "", err
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, max))
	if err := parent.Err(); err != nil {
		return nil, 0, "", err
	}
	return b, resp.StatusCode, resp.Header.Get("Content-Type"), nil
}
