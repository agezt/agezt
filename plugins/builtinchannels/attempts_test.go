// SPDX-License-Identifier: MIT

package builtinchannels

import (
	"bufio"
	"context"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/emersion/go-imap/v2/imapserver"
	"github.com/emersion/go-imap/v2/imapserver/imapmemserver"

	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/plugins/channels/email"
	"github.com/agezt/agezt/plugins/channels/irc"
	"github.com/agezt/agezt/plugins/channels/mastodon"
	"github.com/agezt/agezt/plugins/channels/matrix"
	"github.com/agezt/agezt/plugins/channels/nostr"
	"github.com/agezt/agezt/plugins/channels/signal"
	"github.com/agezt/agezt/plugins/channels/telegram"
)

const secret = "s3cret-word"

// web is a server that refuses, and repeats the secret, until it is open.
func web(t *testing.T, open *atomic.Bool, answer http.HandlerFunc) string {
	t.Helper()
	return webWith(t, func(w http.ResponseWriter, r *http.Request) {
		if !open.Load() {
			w.WriteHeader(http.StatusUnauthorized)
			fmt.Fprintf(w, `{"ok":false,"description":"Unauthorized %s"}`, secret)
			return
		}
		answer(w, r)
	})
}

func webWith(t *testing.T, answer http.HandlerFunc) string {
	t.Helper()
	srv := httptest.NewServer(answer)
	t.Cleanup(srv.Close)
	return srv.URL
}

func say(text string) func(http.ResponseWriter, *http.Request) {
	return func(w http.ResponseWriter, _ *http.Request) {
		time.Sleep(20 * time.Millisecond)
		fmt.Fprint(w, text)
	}
}

// lines is a server that answers lines of text.
func lines(t *testing.T, greeting string, answer func(line string) string) string {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = ln.Close() })
	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go func() {
				defer conn.Close()
				fmt.Fprint(conn, greeting)
				for r := bufio.NewScanner(conn); r.Scan(); {
					text := answer(r.Text())
					fmt.Fprint(conn, text)
					if strings.Contains(text, "ERROR") {
						return
					}
				}
			}()
		}
	}()
	return ln.Addr().String()
}

// Every channel that goes out to its service says why it cannot get in, without
// giving its secret away, and is well again once it can.
func TestChannelsReportTheirAttempts(t *testing.T) {
	nobody := func(context.Context, channel.UnifiedMessage, string) (channel.Reply, error) {
		return channel.Reply{}, nil
	}
	for name, tc := range map[string]struct {
		start func(open *atomic.Bool) channel.Channel
		want  string
	}{
		"telegram": {func(open *atomic.Bool) channel.Channel {
			return telegram.New(telegram.Config{Token: secret, BaseURL: web(t, open, say(`{"ok":true,"result":[]}`)), Handler: nobody})
		}, "Unauthorized"},
		"matrix": {func(open *atomic.Bool) channel.Channel {
			return matrix.New(matrix.Config{Token: secret, Homeserver: web(t, open, say(`{"user_id":"@bot:x","next_batch":"1"}`)), Handler: nobody})
		}, "401"},
		"signal": {func(open *atomic.Bool) channel.Channel {
			return signal.New(signal.Config{Token: secret, Number: "+1", APIURL: web(t, open, say(`[]`)), Handler: nobody})
		}, "401"},
		"mastodon": {func(open *atomic.Bool) channel.Channel {
			return mastodon.New(mastodon.Config{Token: secret, Server: web(t, open, say(`[]`)), Handler: nobody, PollSecs: 1})
		}, "401"},
		"nostr": {func(open *atomic.Bool) channel.Channel {
			relay := web(t, open, func(w http.ResponseWriter, r *http.Request) {
				if conn, err := websocket.Accept(w, r, nil); err == nil {
					_, _, _ = conn.Read(r.Context())
					_, _, _ = conn.Read(r.Context())
				}
			})
			c, err := nostr.New(nostr.Config{PrivKeyHex: strings.Repeat("1", 64), Relays: []string{strings.Replace(relay, "http", "ws", 1)}, Handler: nobody})
			if err != nil {
				t.Fatal(err)
			}
			return c
		}, "401"},
		"irc": {func(open *atomic.Bool) channel.Channel {
			return irc.New(irc.Config{Password: secret, Nick: "bot", Handler: nobody, Server: lines(t, "", func(line string) string {
				switch {
				case !strings.HasPrefix(line, "USER"):
					return ""
				case open.Load():
					return ":srv 001 bot :welcome\r\n"
				}
				return ":srv 464 bot :Password incorrect " + secret + "\r\nERROR :Closing Link\r\n"
			})})
		}, "Password incorrect"},
		"email": {func(open *atomic.Bool) channel.Channel {
			return email.New(email.Config{Addr: "127.0.0.1:1", From: "a@b.c", InboxProtocol: "pop3", InboxTLS: "none", InboxUsername: "u", InboxPassword: secret, PollSecs: 1, Handler: nobody,
				InboxAddr: lines(t, "+OK\r\n", func(line string) string {
					switch {
					case strings.HasPrefix(line, "PASS") && !open.Load():
						return "-ERR login refused for " + secret + "\r\n"
					case line == "UIDL" || line == "LIST":
						return "+OK\r\n.\r\n"
					}
					return "+OK\r\n"
				})})
		}, "login refused"},
		"email over IMAP": {func(open *atomic.Bool) channel.Channel {
			closed, opened := imapmemserver.New(), imapmemserver.New()
			user := imapmemserver.NewUser("u", secret)
			if err := user.Create("INBOX", nil); err != nil {
				t.Fatal(err)
			}
			opened.AddUser(user)
			srv := imapserver.New(&imapserver.Options{InsecureAuth: true, NewSession: func(*imapserver.Conn) (imapserver.Session, *imapserver.GreetingData, error) {
				if open.Load() {
					return opened.NewSession(), nil, nil
				}
				return closed.NewSession(), nil, nil
			}})
			ln, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			go func() { _ = srv.Serve(ln) }()
			t.Cleanup(func() { _ = srv.Close() })
			return email.New(email.Config{Addr: "127.0.0.1:1", From: "a@b.c", InboxTLS: "none", InboxUsername: "u", InboxPassword: secret, PollSecs: 1, Handler: nobody, InboxAddr: ln.Addr().String()})
		}, "uthentication failed"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			key := fmt.Sprintf("zzattempt#%s-%d", name, time.Now().UnixNano()) // what is noted stays
			open := &atomic.Bool{}
			c := tc.start(open)
			ctx, cancel := context.WithCancel(channel.Watch(context.Background(), key, func(string, string) {}))
			ended := make(chan struct{})
			go func() { defer close(ended); _ = c.Start(ctx) }()
			defer func() { cancel(); <-ended }()

			until := func(what string, done func(channel.Trouble, bool) bool) {
				t.Helper()
				var tr channel.Trouble
				var bad bool
				for end := time.Now().Add(20 * time.Second); time.Now().Before(end); time.Sleep(10 * time.Millisecond) {
					if tr, bad = channel.TroubleOf(key); done(tr, bad) {
						return
					}
				}
				t.Fatalf("%s: %+v %v", what, tr, bad)
			}
			until("refused", func(tr channel.Trouble, bad bool) bool {
				if strings.Contains(tr.Reason, secret) {
					t.Fatalf("the reason gives the secret away: %q", tr.Reason)
				}
				return bad && strings.Contains(tr.Reason, tc.want)
			})
			open.Store(true)
			until("let in", func(_ channel.Trouble, bad bool) bool { return !bad })
		})
	}
}

// A start while the service cannot be reached does not make what came before it new.
func TestOldMessagesStayOldAfterABadStart(t *testing.T) {
	for name, start := range map[string]func(open, more *atomic.Bool, h channel.InboundHandler) channel.Channel{
		"mastodon": func(open, more *atomic.Bool, h channel.InboundHandler) channel.Channel {
			mention := func(id string) string {
				return `{"id":"` + id + `","type":"mention","status":{"id":"` + id + `","content":"message ` + id + `","account":{"acct":"boss"}}}`
			}
			return mastodon.New(mastodon.Config{Token: secret, Handler: h, PollSecs: 1, Allowlist: channel.NewAllowlist([]string{"boss"}),
				Server: web(t, open, func(w http.ResponseWriter, r *http.Request) {
					switch since := r.URL.Query().Get("since_id"); {
					case r.Method != http.MethodGet || since == "2" || since == "1" && !more.Load():
						fmt.Fprint(w, `[]`)
					case since == "1":
						fmt.Fprint(w, `[`+mention("2")+`]`)
					case more.Load():
						fmt.Fprint(w, `[`+mention("2")+`,`+mention("1")+`]`)
					default:
						fmt.Fprint(w, `[`+mention("1")+`]`)
					}
				})})
		},
		"email": func(open, more *atomic.Bool, h channel.InboundHandler) channel.Channel {
			return email.New(email.Config{Addr: "127.0.0.1:1", From: "a@b.c", InboxProtocol: "pop3", InboxTLS: "none", InboxUsername: "u", InboxPassword: secret, PollSecs: 1, Handler: h,
				Verify: email.VerifyOff, Allowlist: channel.NewAllowlist([]string{"boss@b.c"}),
				InboxAddr: lines(t, "+OK\r\n", func(line string) string {
					switch {
					case strings.HasPrefix(line, "PASS") && !open.Load():
						return "-ERR\r\n"
					case line == "UIDL" && more.Load():
						return "+OK\r\n1 a\r\n2 b\r\n.\r\n"
					case line == "UIDL":
						return "+OK\r\n1 a\r\n.\r\n"
					case line == "LIST":
						return "+OK\r\n.\r\n"
					case strings.HasPrefix(line, "RETR "):
						return "+OK\r\nFrom: boss@b.c\r\n\r\nmessage " + line[5:] + "\r\n.\r\n"
					}
					return "+OK\r\n"
				})})
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			var open, more atomic.Bool
			got := make(chan string, 8)
			c := start(&open, &more, func(_ context.Context, m channel.UnifiedMessage, _ string) (channel.Reply, error) {
				got <- m.Text
				return channel.Reply{}, nil
			})
			key := fmt.Sprintf("zzbacklog#%s-%d", name, time.Now().UnixNano())
			ctx, cancel := context.WithCancel(channel.Watch(context.Background(), key, func(string, string) {}))
			ended := make(chan struct{})
			go func() { defer close(ended); _ = c.Start(ctx) }()
			defer func() { cancel(); <-ended }()
			wait := func(bad bool) {
				for end := time.Now().Add(20 * time.Second); time.Now().Before(end); time.Sleep(10 * time.Millisecond) {
					if _, is := channel.TroubleOf(key); is == bad {
						return
					}
				}
				t.Fatalf("trouble never became %v", bad)
			}
			wait(true)
			open.Store(true)
			wait(false)
			more.Store(true)
			select {
			case text := <-got:
				if !strings.Contains(text, "message 2") {
					t.Errorf("handled %q first, which was there before", text)
				}
			case <-time.After(20 * time.Second):
				t.Error("the new message was not handled")
			}
		})
	}
}
