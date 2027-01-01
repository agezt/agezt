// SPDX-License-Identifier: MIT

package channel

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/url"
	"regexp"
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

// Trouble is what keeps an account from working at the moment.
type Trouble struct {
	Reason string
	Since  time.Time
	// Stopped says that it gave up; otherwise it goes on trying.
	Stopped bool
	// Unsent says that messages arrive, but the last answer could not be delivered.
	Unsent bool
}

type linkState struct {
	Trouble
	connected  bool // since the last failure began, or ever
	told       bool
	unsent     Trouble
	unsentTold bool
	waiting    int // alerts and briefings to be sent again
	tell       func(problem, corr string)
}

// unsentFor is how long an answer that was not delivered counts, if no other follows.
const unsentFor = 24 * time.Hour

// ErrNotConnected is what sending fails with while there is no connection.
var ErrNotConnected = errors.New("not connected")

// links has an entry for each account that ever reported an attempt or stopped.
// Guarded by mu.
var links = map[string]*linkState{}

type attemptsCtxKey struct{}

// Watch gives the context to start the account key with. tell is called once each
// time the account has been cut off for longer than a moment, and for each answer
// that was lost, with the run it belongs to.
func Watch(ctx context.Context, key string, tell func(problem, corr string)) context.Context {
	mu.Lock()
	linkOf(key).tell = tell
	mu.Unlock()
	return context.WithValue(ctx, attemptsCtxKey{}, key)
}

// linkOf is called with mu held.
func linkOf(key string) *linkState {
	s := links[key]
	if s == nil {
		s = &linkState{}
		links[key] = s
	}
	return s
}

// ReportAttempt is what a channel calls with its Start context after each attempt
// to reach its service: nil when the service let it in, otherwise why not. The text
// is shown and journaled, so it must hold no secret. (Addresses are cut to the host.)
func ReportAttempt(ctx context.Context, err error) {
	key, ok := ctx.Value(attemptsCtxKey{}).(string)
	if !ok || ctx.Err() != nil {
		return
	}
	if reason, tell := noteAttempt(key, err, time.Now()); tell {
		tellOf(key)("not connected: "+reason, "")
	}
}

func tellOf(key string) func(problem, corr string) {
	mu.RLock()
	defer mu.RUnlock()
	if s := links[key]; s != nil && s.tell != nil {
		return s.tell
	}
	return func(string, string) {}
}

// deliverPauses are the waits before an answer is sent again.
var deliverPauses = []time.Duration{3 * time.Second, 20 * time.Second}

// Deliver sends the answer to a message with send, on the context the message is
// handled with, and says so when it is lost: whoever wrote does not know that there is
// one. It is sent again only if the service was not reached: otherwise it may have
// arrived. (Of a long answer in parts, the first ones can then arrive twice.)
//
// Nothing is sent for a message that AGEZT stops before its run began: it is worked on at
// the next start.
func Deliver(ctx context.Context, corr string, send func() error) {
	if ctx.Err() != nil && StillKept(ctx) {
		return
	}
	err := send()
	for _, pause := range deliverPauses {
		if !notReached(err) {
			break
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(pause):
		}
		err = send()
	}
	if key, ok := ctx.Value(attemptsCtxKey{}).(string); ok && ctx.Err() == nil {
		ReportAnswer(key, corr, err)
	}
}

// noticePauses are the waits before an alert or briefing is sent again. Nobody waits
// for it, and it still matters after a longer outage.
var noticePauses = []time.Duration{5 * time.Second, 30 * time.Second, 2 * time.Minute, 10 * time.Minute}

// maxWaiting is how many alerts and briefings of one account may wait to be sent again.
const maxWaiting = 32

// DeliverNotice sends an alert or briefing with send, on the account key. If the
// service was not reached, it is sent again in the background and nil is returned; one
// that is lost in the end is noted like a lost answer. Those that wait are gone when
// ctx ends.
func DeliverNotice(ctx context.Context, key string, send func() error) error {
	err := send()
	if notReached(err) && waitForTurn(key) {
		noteSent(key, err)
		go func() {
			defer func() { mu.Lock(); linkOf(key).waiting--; mu.Unlock() }()
			for _, pause := range noticePauses {
				select {
				case <-ctx.Done():
					return
				case <-time.After(pause):
				}
				if err = guarded(send); !notReached(err) {
					break
				}
			}
			if ctx.Err() == nil {
				ReportAnswer(key, "", err)
			}
		}()
		return nil
	}
	ReportAnswer(key, "", err) // no run: it is not the run's answer that was lost
	return err
}

func waitForTurn(key string) bool {
	mu.Lock()
	defer mu.Unlock()
	s := linkOf(key)
	if s.waiting >= maxWaiting {
		return false
	}
	s.waiting++
	return true
}

// guarded keeps a panic in send, which the caller's guard no longer sees, from ending
// the daemon.
func guarded(send func() error) (err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("panic: %v", r)
		}
	}()
	return send()
}

func notReached(err error) bool {
	var op *net.OpError
	return errors.Is(err, ErrNotConnected) || errors.As(err, &op) && op.Op == "dial"
}

// ReportAnswer notes whether an answer, alert or briefing of the account key was
// delivered; corr is the run it belongs to, if any.
func ReportAnswer(key, corr string, err error) {
	reason := noteSent(key, err)
	if err == nil {
		return
	}
	mu.Lock()
	s := linkOf(key)
	// The alert about a lost message goes out by the same channels: without a run to
	// name, a loss is told once until something arrives, or each alert would bring
	// another.
	tell := corr != "" || !s.unsentTold
	s.unsentTold = true
	mu.Unlock()
	if tell {
		tellOf(key)("a message was not delivered: "+reason, corr)
	}
}

// noteSent notes the outcome for whoever looks, and tells nobody.
func noteSent(key string, err error) (reason string) {
	mu.Lock()
	defer mu.Unlock()
	s := linkOf(key)
	if err == nil {
		s.unsent, s.unsentTold = Trouble{}, false
		return ""
	}
	s.unsent = Trouble{Reason: plainReason(err), Since: time.Now(), Unsent: true}
	return s.unsent.Reason
}

func noteAttempt(key string, err error, now time.Time) (reason string, tell bool) {
	mu.Lock()
	defer mu.Unlock()
	s := linkOf(key)
	if err == nil {
		s.Trouble, s.connected, s.told = Trouble{}, true, false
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

// TroubleOf reports why the account key receives nothing, or answers nobody. An account that never got
// in counts at once, one that was cut off after a moment.
func TroubleOf(key string) (Trouble, bool) { return troubleAt(key, time.Now()) }

func troubleAt(key string, now time.Time) (Trouble, bool) {
	mu.RLock()
	defer mu.RUnlock()
	s := links[key]
	switch {
	case s == nil:
		return Trouble{}, false
	case s.Reason != "" && (s.Stopped || !s.connected || now.Sub(s.Since) >= troubleGrace):
		return s.Trouble, true
	}
	return s.unsent, s.unsent.Reason != "" && now.Sub(s.unsent.Since) < unsentFor
}

// addresses matches a web or websocket address, which may hold userinfo, path, or query tokens.
var addresses = regexp.MustCompile(`(?:https?|wss?)://[^\s"']+`)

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
	text = addresses.ReplaceAllStringFunc(text, func(raw string) string {
		trimmed := strings.TrimRight(raw, ":,;.)]}>")
		suffix := raw[len(trimmed):]
		if u, perr := url.Parse(trimmed); perr == nil && u.Host != "" {
			return u.Scheme + "://" + u.Host + suffix
		}
		return trimmed[:strings.Index(trimmed, "://")+3] + "<redacted>" + suffix
	})
	text = strings.Join(strings.FieldsFunc(text, func(r rune) bool { return unicode.IsSpace(r) || !unicode.IsPrint(r) }), " ")
	switch {
	case text == "":
		text = "no reason given"
	case strings.HasSuffix(text, "status 401"):
		text = "the service refused the password or token (" + text + ")"
	case strings.HasSuffix(text, "status 403"):
		text = "the service does not allow it (" + text + ")"
	}
	return strutil.Ellipsis(text, 300, "…")
}
