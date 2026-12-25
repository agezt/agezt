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

	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/plugins/channels/email"
	"github.com/agezt/agezt/plugins/channels/irc"
	"github.com/agezt/agezt/plugins/channels/mastodon"
	"github.com/agezt/agezt/plugins/channels/matrix"
	"github.com/agezt/agezt/plugins/channels/nostr"
	"github.com/agezt/agezt/plugins/channels/signal"
	"github.com/agezt/agezt/plugins/channels/telegram"
)

// Every channel that goes out to its service says why it cannot get in, without
// giving its secret away, and is well again once it can.
func TestChannelsReportTheirAttempts(t *testing.T) {
	const secret = "s3cret-word"
	nobody := func(context.Context, channel.UnifiedMessage, string) (channel.Reply, error) {
		return channel.Reply{}, nil
	}
	web := func(open *atomic.Bool, answer func(w http.ResponseWriter, r *http.Request)) string {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !open.Load() {
				w.WriteHeader(http.StatusUnauthorized)
				fmt.Fprintf(w, `{"ok":false,"description":"Unauthorized %s"}`, secret)
				return
			}
			answer(w, r)
		}))
		t.Cleanup(srv.Close)
		return srv.URL
	}
	say := func(text string) func(http.ResponseWriter, *http.Request) {
		return func(w http.ResponseWriter, _ *http.Request) {
			time.Sleep(20 * time.Millisecond)
			fmt.Fprint(w, text)
		}
	}
	// lines is a server that answers lines of text.
	lines := func(greeting string, answer func(line string) string) string {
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

	for name, tc := range map[string]struct {
		start func(open *atomic.Bool) channel.Channel
		want  string
	}{
		"telegram": {func(open *atomic.Bool) channel.Channel {
			return telegram.New(telegram.Config{Token: secret, BaseURL: web(open, say(`{"ok":true,"result":[]}`)), Handler: nobody})
		}, "Unauthorized"},
		"matrix": {func(open *atomic.Bool) channel.Channel {
			return matrix.New(matrix.Config{Token: secret, Homeserver: web(open, say(`{"user_id":"@bot:x","next_batch":"1"}`)), Handler: nobody})
		}, "401"},
		"signal": {func(open *atomic.Bool) channel.Channel {
			return signal.New(signal.Config{Token: secret, Number: "+1", APIURL: web(open, say(`[]`)), Handler: nobody})
		}, "401"},
		"mastodon": {func(open *atomic.Bool) channel.Channel {
			return mastodon.New(mastodon.Config{Token: secret, Server: web(open, say(`[]`)), Handler: nobody, PollSecs: 1})
		}, "401"},
		"nostr": {func(open *atomic.Bool) channel.Channel {
			relay := web(open, func(w http.ResponseWriter, r *http.Request) {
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
			return irc.New(irc.Config{Password: secret, Nick: "bot", Handler: nobody, Server: lines("", func(line string) string {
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
				InboxAddr: lines("+OK\r\n", func(line string) string {
					switch {
					case strings.HasPrefix(line, "PASS") && !open.Load():
						return "-ERR login refused for " + secret + "\r\n"
					case line == "UIDL" || line == "LIST":
						return "+OK\r\n.\r\n"
					}
					return "+OK\r\n"
				})})
		}, "login refused"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			key := fmt.Sprintf("zzattempt#%s-%d", name, time.Now().UnixNano()) // what is noted stays
			open := &atomic.Bool{}
			c := tc.start(open)
			ctx, cancel := context.WithCancel(channel.WatchAttempts(context.Background(), key, func(string) {}))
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
