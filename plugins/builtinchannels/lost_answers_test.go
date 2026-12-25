// SPDX-License-Identifier: MIT

package builtinchannels

import (
	"context"
	"crypto/ed25519"
	"crypto/hmac"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/plugins/channels/chatwebhook"
	"github.com/agezt/agezt/plugins/channels/dingtalk"
	"github.com/agezt/agezt/plugins/channels/discord"
	"github.com/agezt/agezt/plugins/channels/slack"
	"github.com/agezt/agezt/plugins/channels/sms"
	"github.com/agezt/agezt/plugins/channels/telegram"
	"github.com/agezt/agezt/plugins/channels/whatsapp"
)

// Whichever way a channel takes a message in, an answer that the service refuses is
// noted for the account, and the note holds no secret. Nor does the error of a service
// that cannot be reached, which must still be known as that, to be tried again.
func TestALostAnswerIsNoted(t *testing.T) {
	hmac256 := func(text string) []byte {
		mac := hmac.New(sha256.New, []byte(secret))
		mac.Write([]byte(text))
		return mac.Sum(nil)
	}
	now := strconv.FormatInt(time.Now().Unix(), 10)
	pub, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	allow := channel.NewAllowlist([]string{"42"})
	form := "application/x-www-form-urlencoded"

	for name, tc := range map[string]struct {
		build func(api, addr string, h channel.InboundHandler) channel.Channel
		// The message as the platform delivers it; none for a channel that polls.
		path, body string
		header     map[string]string
	}{
		"telegram": {build: func(api, _ string, h channel.InboundHandler) channel.Channel {
			return telegram.New(telegram.Config{Token: secret, BaseURL: api, Allowlist: allow, Handler: h})
		}},
		"chatwebhook": {
			build: func(api, addr string, h channel.InboundHandler) channel.Channel {
				return chatwebhook.New(chatwebhook.Config{Kind: "mattermost", Token: secret, WebhookURL: api + "/hooks/" + secret, Addr: addr, Allowlist: allow, Handler: h})
			},
			path: "/mattermost", header: map[string]string{"Content-Type": form},
			body: url.Values{"token": {secret}, "user_name": {"42"}, "channel_name": {"c"}, "text": {"hi"}, "post_id": {"1"}}.Encode(),
		},
		"dingtalk": {
			build: func(api, addr string, h channel.InboundHandler) channel.Channel {
				return dingtalk.New(dingtalk.Config{Secret: secret, WebhookURL: api + "/robot/send?access_token=" + secret, Addr: addr, Allowlist: allow, Handler: h})
			},
			path:   dingtalk.DefaultPath,
			body:   `{"msgtype":"text","text":{"content":"hi"},"senderStaffId":"42","msgId":"1"}`,
			header: map[string]string{"timestamp": now + "000", "sign": base64.StdEncoding.EncodeToString(hmac256(now + "000\n" + secret))},
		},
		"slack": {
			build: func(api, addr string, h channel.InboundHandler) channel.Channel {
				return slack.New(slack.Config{Token: secret, SigningSecret: secret, BaseURL: api, Addr: addr, Allowlist: allow, Handler: h})
			},
			path: slack.EventsPath, body: slackMessage,
			header: map[string]string{"X-Slack-Request-Timestamp": now, "X-Slack-Signature": "v0=" + hex.EncodeToString(hmac256("v0:"+now+":"+slackMessage))},
		},
		"discord": {
			build: func(api, addr string, h channel.InboundHandler) channel.Channel {
				return discord.New(discord.Config{Token: secret, PublicKey: hex.EncodeToString(pub), ApplicationID: "app", BaseURL: api, Addr: addr, Allowlist: allow, Handler: h})
			},
			path: discord.InteractionsPath, body: discordCommand,
			header: map[string]string{"X-Signature-Timestamp": now, "X-Signature-Ed25519": hex.EncodeToString(ed25519.Sign(priv, []byte(now+discordCommand)))},
		},
		"whatsapp": {
			build: func(api, addr string, h channel.InboundHandler) channel.Channel {
				return whatsapp.New(whatsapp.Config{AccessToken: secret, AppSecret: secret, PhoneNumberID: "7", GraphBase: api, Addr: addr, Path: "/in", Allowlist: allow, Handler: h})
			},
			path: "/in", body: whatsappMessage,
			header: map[string]string{"Content-Type": "application/json", "X-Hub-Signature-256": "sha256=" + hex.EncodeToString(hmac256(whatsappMessage))},
		},
		// Its answer goes into the response, unless that is no longer waited for.
		"sms": {
			build: func(api, addr string, h channel.InboundHandler) channel.Channel {
				return sms.New(sms.Config{AccountSID: "AC1", AuthToken: secret, From: "+1", PublicURL: "https://x.example/in", APIBase: api, Addr: addr, Path: "/in", Allowlist: allow, Handler: h})
			},
			path: "/in", body: url.Values{"From": {"42"}, "Body": {"hi"}, "MessageSid": {"1"}}.Encode(),
			header: map[string]string{"Content-Type": form, "X-Twilio-Signature": twilioSign("https://x.example/inBodyhiFrom42MessageSid1")},
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			var asked, polled atomic.Bool
			api := web(t, &atomic.Bool{}, nil) // refuses everything, except to hand out one message
			if name == "telegram" {
				api = webWith(t, func(w http.ResponseWriter, r *http.Request) {
					switch {
					case !strings.HasSuffix(r.URL.Path, "/getUpdates"):
						w.WriteHeader(http.StatusForbidden)
						fmt.Fprintf(w, `{"ok":false,"description":"Forbidden %s"}`, secret)
					case polled.Swap(true):
						time.Sleep(50 * time.Millisecond)
						fmt.Fprint(w, `{"ok":true,"result":[]}`)
					default:
						fmt.Fprint(w, `{"ok":true,"result":[{"update_id":1,"message":{"message_id":1,"text":"hi","chat":{"id":42},"from":{"id":42}}}]}`)
					}
				})
			}
			ln, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			addr := ln.Addr().String()
			_ = ln.Close()
			handler := func(context.Context, channel.UnifiedMessage, string) (channel.Reply, error) {
				asked.Store(true)
				if name == "sms" {
					time.Sleep(700 * time.Millisecond)
				}
				return channel.Reply{Text: "pong"}, nil
			}
			c := tc.build(api, addr, handler)
			key := fmt.Sprintf("zzlost#%s-%d", name, time.Now().UnixNano())
			told := make(chan string, 8)
			ctx, cancel := context.WithCancel(channel.Watch(context.Background(), key, func(problem, corr string) { told <- corr + " " + problem }))
			ended := make(chan struct{})
			go func() { defer close(ended); _ = c.Start(ctx) }()
			defer func() { cancel(); <-ended }()

			client := &http.Client{Timeout: 400 * time.Millisecond}
			for end := time.Now().Add(10 * time.Second); tc.path != "" && !asked.Load() && time.Now().Before(end); time.Sleep(50 * time.Millisecond) {
				req, _ := http.NewRequest(http.MethodPost, "http://"+addr+tc.path, strings.NewReader(tc.body))
				for k, v := range tc.header {
					req.Header.Set(k, v)
				}
				if resp, err := client.Do(req); err == nil {
					_ = resp.Body.Close()
				}
			}
			select {
			case text := <-told:
				if !strings.HasPrefix(text, "chan-") || !strings.Contains(text, "an answer was not delivered: ") || strings.Contains(text, secret) {
					t.Errorf("told %q", text)
				}
				t.Log(text)
			case <-time.After(15 * time.Second):
				t.Fatalf("nobody was told (the agent was asked: %v)", asked.Load())
			}
			if tr, bad := channel.TroubleOf(key); !bad || !tr.Unsent || strings.Contains(tr.Reason, secret) {
				t.Errorf("trouble %+v %v", tr, bad)
			}

			err = tc.build("http://127.0.0.1:1", "", handler).Send(context.Background(), channel.Outbound{ChannelID: "42", Text: "pong"})
			var dial *net.OpError
			if !errors.As(err, &dial) || dial.Op != "dial" {
				t.Errorf("a service that was not reached is not known as that: %v", err)
			}
			channel.ReportAnswer(key, "", err)
			if tr, _ := channel.TroubleOf(key); tr.Reason == "" || strings.Contains(tr.Reason, secret) {
				t.Errorf("reason %q", tr.Reason)
			}
		})
	}
}

const (
	slackMessage    = `{"type":"event_callback","event":{"type":"message","channel":"42","user":"U1","text":"hi","ts":"1700000000.000100"}}`
	discordCommand  = `{"type":2,"id":"I1","token":"tok-` + secret + `","channel_id":"42","member":{"user":{"id":"U1"}},"data":{"name":"agezt","options":[{"name":"prompt","type":3,"value":"hi"}]}}`
	whatsappMessage = `{"entry":[{"changes":[{"value":{"messages":[{"from":"42","id":"1","type":"text","text":{"body":"hi"}}]}}]}]}`
)

func twilioSign(text string) string {
	mac := hmac.New(sha1.New, []byte(secret))
	mac.Write([]byte(text))
	return base64.StdEncoding.EncodeToString(mac.Sum(nil))
}
