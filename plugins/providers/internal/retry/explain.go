// SPDX-License-Identifier: MIT

package retry

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"github.com/agezt/agezt/internal/strutil"
	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/redact"
)

// ErrWebPage marks an answer that is a web page: the address belongs to a site or a
// login, not to a model.
var ErrWebPage = errors.New("the address answered with a web page and not as a model does; check the provider's URL")

func isWebPage(h http.Header) bool {
	return strings.HasPrefix(strings.ToLower(strings.TrimSpace(h.Get("Content-Type"))), "text/html")
}

// Unreachable words a failure to get any answer. The address is cut to its host: the
// rest is long and can hold a key.
func Unreachable(err error) error {
	var failed *url.Error
	if !errors.As(err, &failed) {
		return err
	}
	where := ""
	if u, perr := url.Parse(failed.URL); perr == nil && u.Host != "" {
		where = " at " + u.Host
	}
	return fmt.Errorf("the provider cannot be reached%s: %w", where, failed.Err)
}

// BrokeOff words a connection that failed after the answer had begun.
func BrokeOff(err error) error {
	if errors.Is(err, llm.ErrNoAnswer) || errors.Is(err, context.Canceled) {
		return err
	}
	return fmt.Errorf("the connection broke in the middle of the answer: %w", err)
}

// Explain words a refusal of a model provider: what its status means, then what the
// provider says itself, without the JSON around it.
func Explain(status int, body string) string {
	what := "the provider refused the request"
	switch {
	case strings.Contains(body, "subscription_sharing_usage_limit_exceeded"):
		return "the limit of your ChatGPT plan is reached; see https://chatgpt.com/settings/usage"
	case status == http.StatusUnauthorized:
		what = "the provider does not accept the key"
	case status == http.StatusPaymentRequired:
		what = "the account at the provider has no credit"
	case status == http.StatusForbidden:
		what = "the key may not use this"
	case status == http.StatusNotFound:
		what = "the provider does not know this model or address"
	case status == http.StatusRequestEntityTooLarge:
		what = "the request is too large for the provider"
	case status == http.StatusTooManyRequests:
		what = "too many requests, or the quota is used up"
	case status >= 500:
		what = "the provider has a problem of its own"
	}
	text := fmt.Sprintf("%s (status %d)", what, status)
	// Some providers repeat the key they refuse.
	if said := redact.New().Redact(saidBy(body)); said != "" {
		text += ": " + said
	}
	return text
}

// saidBy finds the message in the shapes providers use: {"error":{"message":…}},
// {"error":"…"}, {"message":…}, {"detail":…}, each also inside a list. Anything else
// is returned as it came, except a web page, which tells a person nothing.
func saidBy(body string) string {
	body = strings.TrimSpace(body)
	var v any
	if json.Unmarshal([]byte(body), &v) != nil {
		if strings.HasPrefix(body, "<") {
			return ""
		}
		return strutil.Ellipsis(body, 1000, "…")
	}
	if list, ok := v.([]any); ok && len(list) > 0 {
		v = list[0]
	}
	for range 2 {
		m, ok := v.(map[string]any)
		if !ok {
			break
		}
		for _, key := range []string{"error", "message", "Message", "detail"} {
			if s, ok := m[key].(string); ok && s != "" {
				return strutil.Ellipsis(s, 1000, "…")
			}
		}
		v = m["error"]
	}
	return strutil.Ellipsis(body, 1000, "…")
}
