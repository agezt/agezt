// SPDX-License-Identifier: MIT

package channel

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"time"
	"unicode"

	"github.com/agezt/agezt/internal/strutil"
)

// A channel that goes out to its service (a mailbox, a long poll, a chat server)
// tries again when that fails, for ever and by itself. Each attempt's outcome is
// reported here, so that a refused password does not look like a quiet channel.

// troubleGrace is how long a channel that was connected may be cut off before it
// counts: networks drop, and laptops sleep.
const troubleGrace = time.Minute

// Trouble is why an account does not receive messages at the moment.
type Trouble struct {
	Reason string
	Since  time.Time
	// Stopped says that it gave up; otherwise it goes on trying.
	Stopped bool
}

type linkState struct {
	Trouble
	connected bool // since the last failure began, or ever
	told      bool
}

// links has an entry for each account that ever reported an attempt or stopped.
// Guarded by mu.
var links = map[string]*linkState{}

type attemptsCtxKey struct{}

// WatchAttempts gives the context to start the account key with. onTrouble is
// called once each time the account has been cut off for longer than a moment.
func WatchAttempts(ctx context.Context, key string, onTrouble func(reason string)) context.Context {
	return context.WithValue(ctx, attemptsCtxKey{}, func(err error) {
		if reason, tell := noteAttempt(key, err, time.Now()); tell {
			onTrouble(reason)
		}
	})
}

// ReportAttempt is what a channel calls with its Start context after each attempt
// to reach its service: nil when the service let it in, otherwise why not. The text
// is shown and journaled, so it must hold no secret.
func ReportAttempt(ctx context.Context, err error) {
	if report, ok := ctx.Value(attemptsCtxKey{}).(func(error)); ok && ctx.Err() == nil {
		report(err)
	}
}

func noteAttempt(key string, err error, now time.Time) (reason string, tell bool) {
	mu.Lock()
	defer mu.Unlock()
	s := links[key]
	if s == nil {
		s = &linkState{}
		links[key] = s
	}
	if err == nil {
		*s = linkState{connected: true}
		return "", false
	}
	if s.Reason == "" {
		s.Since = now
	}
	s.Reason = plainReason(err)
	if s.told || now.Sub(s.Since) < troubleGrace {
		return "", false
	}
	s.told = true
	return s.Reason, true
}

// TroubleOf reports why the account key receives nothing. An account that never got
// in counts at once, one that was cut off after a moment.
func TroubleOf(key string) (Trouble, bool) { return troubleAt(key, time.Now()) }

func troubleAt(key string, now time.Time) (Trouble, bool) {
	mu.RLock()
	defer mu.RUnlock()
	s := links[key]
	if s == nil || s.Reason == "" || !s.Stopped && s.connected && now.Sub(s.Since) < troubleGrace {
		return Trouble{}, false
	}
	return s.Trouble, true
}

// plainReason is an error as one short line. A failed request names its whole
// address, which may hold a token; the host is enough.
func plainReason(err error) string {
	text := err.Error()
	var failed *url.Error
	if errors.As(err, &failed) {
		text = failed.Err.Error()
		if u, perr := url.Parse(failed.URL); perr == nil && u.Host != "" {
			text = u.Host + ": " + text
		}
	}
	text = strings.Join(strings.FieldsFunc(text, func(r rune) bool { return unicode.IsSpace(r) || !unicode.IsPrint(r) }), " ")
	switch {
	case text == "":
		text = "no reason given"
	case strings.HasSuffix(text, "status 401"), strings.HasSuffix(text, "status 403"):
		text = "the service refused the password or token (" + text + ")"
	}
	return strutil.Ellipsis(text, 300, "…")
}
