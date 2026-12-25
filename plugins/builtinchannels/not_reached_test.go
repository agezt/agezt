// SPDX-License-Identifier: MIT

package builtinchannels

import (
	"context"
	"errors"
	"net"
	"net/http"
	"testing"

	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/plugins/channels/email"
	"github.com/agezt/agezt/plugins/channels/feishu"
	"github.com/agezt/agezt/plugins/channels/homeassistant"
	"github.com/agezt/agezt/plugins/channels/imessage"
	"github.com/agezt/agezt/plugins/channels/irc"
	"github.com/agezt/agezt/plugins/channels/line"
	"github.com/agezt/agezt/plugins/channels/mastodon"
	"github.com/agezt/agezt/plugins/channels/matrix"
	"github.com/agezt/agezt/plugins/channels/nextcloudtalk"
	"github.com/agezt/agezt/plugins/channels/onebot"
	"github.com/agezt/agezt/plugins/channels/push"
	"github.com/agezt/agezt/plugins/channels/signal"
	"github.com/agezt/agezt/plugins/channels/teams"
	"github.com/agezt/agezt/plugins/channels/webhook"
	"github.com/agezt/agezt/plugins/channels/wecom"
	"github.com/agezt/agezt/plugins/channels/whatsappgw"
	"github.com/agezt/agezt/plugins/channels/zalo"
)

// A message is sent again only when the error says that the service was not reached, so
// each channel must pass that on. (TestALostAnswerIsNoted looks at the others.)
func TestNotReachedIsPassedOn(t *testing.T) {
	const url = "http://service.example"
	client := &http.Client{Transport: &http.Transport{DialContext: func(context.Context, string, string) (net.Conn, error) {
		return nil, &net.OpError{Op: "dial", Net: "tcp", Err: errors.New("no route to host")}
	}}}
	allow := channel.NewAllowlist([]string{"42", "ops"})
	ntfy, err := push.New(push.Config{Kind: "ntfy", Server: url, Topic: "t", HTTPClient: client})
	if err != nil {
		t.Fatal(err)
	}
	for to, channels := range map[string][]channel.Channel{
		"42": {
			signal.New(signal.Config{APIURL: url, Number: "+1", HTTPClient: client}),
			matrix.New(matrix.Config{Homeserver: url, Token: "tok-1234", HTTPClient: client}),
			mastodon.New(mastodon.Config{Server: url, Token: "tok-1234", HTTPClient: client}),
			line.New(line.Config{AccessToken: "tok-1234", Allowlist: allow, HTTPClient: client}),
			zalo.New(zalo.Config{AccessToken: "tok-1234", Allowlist: allow, HTTPClient: client}),
			feishu.New(feishu.Config{AppID: "a", AppSecret: "s", Allowlist: allow, HTTPClient: client}),
			wecom.New(wecom.Config{CorpID: "c", CorpSecret: "s", AgentID: "1", Allowlist: allow, HTTPClient: client}),
			whatsappgw.New(whatsappgw.Config{Backend: "waha", BaseURL: url, Session: "s", Allowlist: allow, HTTPClient: client}),
			imessage.New(imessage.Config{BaseURL: url, Password: "p", Allowlist: allow, HTTPClient: client}),
			nextcloudtalk.New(nextcloudtalk.Config{ServerURL: url, Secret: "s", Allowlist: allow, HTTPClient: client}),
			homeassistant.New(homeassistant.Config{BaseURL: url, Token: "tok-1234", Allowlist: allow, HTTPClient: client}),
			webhook.New(webhook.Config{OutboundURL: url, Secret: "s", Allowlist: allow, HTTPClient: client}),
			irc.New(irc.Config{Nick: "bot"}),
			ntfy,
		},
		"private:42": {onebot.New(onebot.Config{Kind: "qq", APIBase: url, Allowlist: allow, HTTPClient: client})},
		"ops":        {teams.New(teams.Config{Webhooks: map[string]string{"ops": url}, HTTPClient: client})},
		"boss@b.c":   {email.New(email.Config{Addr: "127.0.0.1:1", From: "a@b.c", Allowlist: channel.NewAllowlist([]string{"boss@b.c"})})},
	} {
		for _, c := range channels {
			err := c.Send(context.Background(), channel.Outbound{ChannelID: to, Text: "hi"})
			var op *net.OpError
			if !errors.Is(err, channel.ErrNotConnected) && (!errors.As(err, &op) || op.Op != "dial") {
				t.Errorf("%s: %T %v", c.Name(), err, err)
			}
		}
	}
}
