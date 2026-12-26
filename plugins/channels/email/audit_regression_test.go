// SPDX-License-Identifier: MIT

package email

import (
	"bufio"
	"context"
	"net"
	"net/smtp"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/journal"
)

// TestActedOn_DoesNotPoisonSeenOnRangeBackError verifies F1: a transient
// journal read error in actedOn must not record the mail ref in c.seen and
// silently drop subsequent redeliveries.
func TestActedOn_DoesNotPoisonSeenOnRangeBackError(t *testing.T) {
	dir := t.TempDir()
	j, err := journal.Open(dir, journal.Options{})
	if err != nil {
		t.Fatal(err)
	}
	b := bus.New(j)
	t.Cleanup(func() { b.Close(); _ = j.Close() })

	var ran int
	c := New(Config{
		Addr:      "smtp.example.org:587",
		From:      "agent@example.org",
		Allowlist: channel.NewFoldedAllowlist([]string{"boss@example.com"}),
		Bus:       b,
		Send:      func(string, smtp.Auth, string, []string, []byte) error { return nil },
		Verify:    VerifyOff,
		Handler: func(_ context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			ran++
			return channel.Reply{}, nil
		},
	})

	raw := "From: boss@example.com\r\nSubject: retry\r\nMessage-Id: <retry-reg-1@example.com>\r\n\r\nplease run\r\n"
	m, ok := parseMail([]byte(raw))
	if !ok {
		t.Fatal("parseMail failed")
	}
	ref := mailRef(m)
	badSeg := filepath.Join(dir, "999999.jsonl")
	if err := os.WriteFile(badSeg, []byte(`NOT_JSON "`+ref+`"`+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	// Attempt 1 fails RangeBack -> must not invoke handler and must not poison c.seen.
	c.dispatchInbound(context.Background(), m)
	if ran != 0 {
		t.Fatalf("attempt 1 with RangeBack error ran=%d, want 0", ran)
	}

	// Clear the transient journal error and redeliver -> must run once.
	if err := os.Remove(badSeg); err != nil {
		t.Fatal(err)
	}
	c.dispatchInbound(context.Background(), m)
	if ran != 1 {
		t.Fatalf("redelivery after RangeBack recovery ran=%d, want 1", ran)
	}

	// Subsequent duplicate after success must be deduplicated.
	c.dispatchInbound(context.Background(), m)
	if ran != 1 {
		t.Fatalf("duplicate after successful delivery ran=%d, want 1", ran)
	}
}

// TestSend_EnvelopeFromUsesBareAddressForDisplayNameFrom verifies F2: Config.From
// with an RFC 5322 display name transmits a bare RFC 5321 MAIL FROM envelope
// address while preserving the full display name in the RFC 5322 From header.
func TestSend_EnvelopeFromUsesBareAddressForDisplayNameFrom(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()

	var (
		mu       sync.Mutex
		mailFrom string
		dataBody string
	)
	done := make(chan struct{})
	go func() {
		defer close(done)
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		r := bufio.NewReader(conn)
		w := bufio.NewWriter(conn)
		writeLine := func(s string) { _, _ = w.WriteString(s + "\r\n"); _ = w.Flush() }
		writeLine("220 strict-smtp")
		inData := false
		var data strings.Builder
		for {
			line, err := r.ReadString('\n')
			if err != nil {
				return
			}
			trimmed := strings.TrimRight(line, "\r\n")
			if inData {
				if trimmed == "." {
					inData = false
					mu.Lock()
					dataBody = data.String()
					mu.Unlock()
					writeLine("250 OK")
					continue
				}
				data.WriteString(line)
				continue
			}
			switch {
			case strings.HasPrefix(trimmed, "EHLO"), strings.HasPrefix(trimmed, "HELO"):
				writeLine("250 strict-smtp")
			case strings.HasPrefix(trimmed, "MAIL FROM:"):
				mu.Lock()
				mailFrom = trimmed
				mu.Unlock()
				arg := strings.TrimPrefix(trimmed, "MAIL FROM:")
				inner := strings.TrimSuffix(strings.TrimPrefix(arg, "<"), ">")
				if !strings.HasPrefix(arg, "<") || !strings.HasSuffix(arg, ">") || strings.ContainsAny(inner, "<> \t") {
					writeLine("501 5.1.7 Bad sender address syntax")
					continue
				}
				writeLine("250 OK")
			case strings.HasPrefix(trimmed, "RCPT TO:"):
				writeLine("250 OK")
			case trimmed == "DATA":
				writeLine("354 end with .")
				inData = true
			case trimmed == "QUIT":
				writeLine("221 bye")
				return
			default:
				writeLine("250 OK")
			}
		}
	}()

	c := New(Config{
		Addr:      ln.Addr().String(),
		From:      "Agent <agent@example.org>",
		Allowlist: channel.NewAllowlist([]string{"ops@example.com"}),
	})
	if err := c.Send(context.Background(), channel.Outbound{ChannelID: "ops@example.com", Text: "hi"}); err != nil {
		t.Fatalf("Send failed: %v", err)
	}
	<-done

	mu.Lock()
	defer mu.Unlock()
	if mailFrom != "MAIL FROM:<agent@example.org>" {
		t.Errorf("envelope = %q, want MAIL FROM:<agent@example.org>", mailFrom)
	}
	if !strings.Contains(dataBody, "From: Agent <agent@example.org>\r\n") {
		t.Errorf("RFC 5322 From header missing display name in %q", dataBody)
	}
}

// TestPOP3_RespectsContextCancelOnStalledServer verifies F3: cancelling ctx
// while a POP3 server stalls unblocks Start/popUIDLs promptly instead of
// waiting for popSessionTime.
func TestPOP3_RespectsContextCancelOnStalledServer(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()

	accepted := make(chan struct{})
	release := make(chan struct{})
	defer close(release)
	go func() {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		close(accepted)
		<-release
	}()

	c := New(Config{
		Addr:          "smtp.test:25",
		From:          "bot@example.com",
		Allowlist:     channel.NewAllowlist([]string{"alice@example.com"}),
		Send:          func(string, smtp.Auth, string, []string, []byte) error { return nil },
		InboxAddr:     ln.Addr().String(),
		InboxProtocol: "pop3",
		InboxTLS:      "none",
		InboxUsername: "u",
		InboxPassword: "p",
		PollSecs:      60,
		Verify:        VerifyOff,
		Handler: func(context.Context, channel.UnifiedMessage, string) (channel.Reply, error) {
			return channel.Reply{}, nil
		},
	})

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- c.Start(ctx) }()

	<-accepted
	cancel()

	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("Start returned error: %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("Start did not exit promptly when ctx cancelled during stalled POP3 session")
	}

	// Also verify already-cancelled context fails immediately on pollPOP3.
	cancelledCtx, c2 := context.WithCancel(context.Background())
	c2()
	if _, err := c.pollPOP3(cancelledCtx); err == nil {
		t.Fatal("pollPOP3 with cancelled ctx expected error, got nil")
	}
}
