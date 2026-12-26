// SPDX-License-Identifier: MIT

package sms

import (
	"context"
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sort"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/agezt/agezt/kernel/channel"
)

func auditTwilioSig(authToken, publicURL string, form url.Values) string {
	keys := make([]string, 0, len(form))
	for k := range form {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var b strings.Builder
	b.WriteString(publicURL)
	for _, k := range keys {
		b.WriteString(k)
		b.WriteString(form.Get(k))
	}
	mac := hmac.New(sha1.New, []byte(authToken))
	mac.Write([]byte(b.String()))
	return base64.StdEncoding.EncodeToString(mac.Sum(nil))
}

func TestSMS_StrangersDoNotEvictDedup(t *testing.T) {
	const token = "twilio-tok"
	const pubURL = "https://example.invalid/sms"
	var ran atomic.Int32
	ch := New(Config{
		AuthToken: token,
		PublicURL: pubURL,
		Allowlist: channel.NewAllowlist([]string{"+15550001111"}),
		Handler: func(_ context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			ran.Add(1)
			return channel.Reply{}, nil
		},
	})
	post := func(from, sid string) {
		form := url.Values{"From": {from}, "Body": {"hi"}, "MessageSid": {sid}}
		req := httptest.NewRequest(http.MethodPost, DefaultPath, strings.NewReader(form.Encode()))
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		req.Header.Set("X-Twilio-Signature", auditTwilioSig(token, pubURL, form))
		rec := httptest.NewRecorder()
		ch.Handler().ServeHTTP(rec, req)
	}
	post("+15550001111", "SM-1")
	post("+15550001111", "SM-1")
	for i := 0; i < 2*dedupCapacity+10; i++ {
		post("+19999999999", fmt.Sprintf("SM-spam-%d", i))
	}
	post("+15550001111", "SM-1")
	if got := ran.Load(); got != 1 {
		t.Fatalf("handler ran %d times, want 1", got)
	}
}
