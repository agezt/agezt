// SPDX-License-Identifier: MIT

package email

import (
	"context"
	"net"
	"path/filepath"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
)

// A mail that is cut off before its run starts is in the journal already. It must not be
// taken for a copy of itself after the restart, and a real copy must still be.
func TestAMailThatWaitedIsNotItsOwnCopy(t *testing.T) {
	p := newPost(t, "")
	dir := t.TempDir()
	mail, ok := parseMail([]byte(p.signed("example.com", bossMail)))
	if !ok {
		t.Fatal("unreadable")
	}
	handler, cut := p.c.handler, make(chan struct{}, 1)
	serve := func() (stop func()) { return p.serve(dir) }
	files := func() int { return keptMails(dir) }

	p.c.handler = func(ctx context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
		cut <- struct{}{}
		<-ctx.Done()
		return channel.Reply{}, ctx.Err()
	}
	stop := serve()
	p.c.work.Wait(t.Context(), p.c.job(mail))
	<-cut
	p.c.work.Wait(t.Context(), p.c.job(mail)) // somebody sends the same mail again
	stop()
	if files() != 2 || len(p.sent) != 0 {
		t.Fatalf("%d mails are kept, sent %q", files(), p.sent)
	}

	p.c.handler = handler
	stop = serve()
	for deadline := time.Now().Add(10 * time.Second); files() != 0 && time.Now().Before(deadline); {
		time.Sleep(10 * time.Millisecond)
	}
	stop()
	if files() != 0 || len(p.ran) != 1 || len(p.sent) != 1 {
		t.Errorf("%d kept, ran %q, sent %q", files(), p.ran, p.sent)
	}
}

// serve starts the channel as AGEZT does, without a mailbox.
func (p *post) serve(dir string) (stop func()) {
	p.c.work = channel.Dispatcher{}
	p.c.seen = map[string]struct{}{}
	ctx, cancel := context.WithCancel(p.t.Context())
	wait := channel.StartWork(channel.Watch(channel.WithWaiting(ctx, dir, nil), "email", nil), &p.c.work, p.c.job)
	return func() { cancel(); wait() }
}

func keptMails(dir string) int {
	f, _ := filepath.Glob(filepath.Join(dir, "*", "*.json"))
	return len(f)
}

// Neither a stop during the check nor a network that is not there yet says anything about
// who wrote a mail.
func TestAMailThatCouldNotBeCheckedYet(t *testing.T) {
	old := keyLookupPause
	keyLookupPause = time.Millisecond
	defer func() { keyLookupPause = old }()
	p := newPost(t, "")
	dir := t.TempDir()
	mail, _ := parseMail([]byte(p.signed("example.com", bossMail)))
	lookup, asked := p.c.lookupTXT, make(chan struct{}, 1)
	p.c.lookupTXT = func(ctx context.Context, name string) ([]string, error) {
		asked <- struct{}{}
		<-ctx.Done()
		return nil, ctx.Err()
	}
	stop := p.serve(dir)
	p.c.work.Wait(t.Context(), p.c.job(mail))
	<-asked
	stop()
	if keptMails(dir) != 1 || len(p.sent) != 0 {
		t.Fatalf("%d kept, sent %q", keptMails(dir), p.sent)
	}

	failures := 0
	p.c.lookupTXT = func(ctx context.Context, name string) ([]string, error) {
		if failures++; failures < 2*keyLookupTries {
			return nil, &net.DNSError{Err: "no such host", Name: name, IsNotFound: true}
		}
		return lookup(ctx, name)
	}
	stop = p.serve(dir)
	for deadline := time.Now().Add(10 * time.Second); keptMails(dir) != 0 && time.Now().Before(deadline); {
		time.Sleep(10 * time.Millisecond)
	}
	stop()
	if len(p.ran) != 1 || len(p.sent) != 1 || keptMails(dir) != 0 {
		t.Errorf("ran %q, sent %q, %d kept", p.ran, p.sent, keptMails(dir))
	}
}
