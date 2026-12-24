// SPDX-License-Identifier: MIT

package discord

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
)

const ann = "100000000000000001"

type discordCall struct{ method, path, auth, body string }

func approvalDesk(t *testing.T) (press func(who, member, message, id string) string, calls chan discordCall, answers chan channel.ApprovalAnswer, desk *channel.ReplyApprovals) {
	t.Helper()
	priv, pub := keypair(t)
	calls, answers = make(chan discordCall, 20), make(chan channel.ApprovalAnswer, 4)
	var sent atomic.Int32
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		if r.URL.Path == "/users/@me/channels" {
			if !strings.Contains(string(b), ann) {
				t.Errorf("opened a chat with %s", b)
			}
			_, _ = io.WriteString(w, `{"id":"dm1"}`)
			return
		}
		calls <- discordCall{r.Method, r.URL.Path, r.Header.Get("Authorization"), string(b)}
		fmt.Fprintf(w, `{"id":"m%d"}`, sent.Add(1))
	}))
	t.Cleanup(api.Close)
	c := New(Config{PublicKey: pub, Token: "t", BaseURL: api.URL, HTTPClient: api.Client(),
		Allowlist: channel.NewAllowlist([]string{"C1"}),
		Handler: func(ctx context.Context, m channel.UnifiedMessage, _ string) (channel.Reply, error) {
			reply, taken := desk.Reply(ctx, m)
			if !taken {
				t.Errorf("the agent got %q", m.Text)
			}
			return channel.Reply{Text: reply}, nil
		}})
	desk = channel.NewReplyApprovals("discord", true, []string{ann}, c.Send)
	desk.AskWith(c)
	desk.BindApprovals(func(_ context.Context, a channel.ApprovalAnswer) error { answers <- a; return nil })
	return func(who, from, message, id string) string {
		user := fmt.Sprintf(`"user":{"id":%q}`, who)
		if from == "member" {
			user = `"member":{` + user + `}`
		}
		body := fmt.Sprintf(`{"type":3,"channel_id":"dm1","token":"x",%s,"message":{"id":%q,"content":"the text"},"data":{"component_type":2,"custom_id":%q}}`, user, message, id)
		rec := postInteraction(t, c, priv, []byte(body), false, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("status %d: %s", rec.Code, rec.Body)
		}
		return rec.Body.String()
	}, calls, answers, desk
}

func TestAnApproverPressesAButton(t *testing.T) {
	press, calls, answers, desk := approvalDesk(t)
	input := "echo ``` **b**\n" + strings.Repeat("0123456789 ", 300)
	if err := desk.PromptApproval(context.Background(), channel.ApprovalPrompt{ID: "ap-1", Capability: "shell", Input: input}); err != nil {
		t.Fatal(err)
	}
	var last, shown string
	n := len(calls)
	for range n {
		last = (<-calls).body
		var m struct{ Content string }
		_ = json.Unmarshal([]byte(last), &m)
		if len([]rune(m.Content)) > discordMaxChars || strings.Count(m.Content, "```") != 2 {
			t.Errorf("not one code block: %q", m.Content)
		}
		shown += m.Content
	}
	if n < 2 || strings.Count(shown, "0123456789") < 300-n || !strings.Contains(shown, "[part 2 of ") {
		t.Errorf("not all of the input is shown, in %d messages", n)
	}
	_, rest, _ := strings.Cut(last, `"custom_id":"yes `)
	if rest == "" || !strings.Contains(last, `"custom_id":"no `) {
		t.Fatal("no buttons:", last)
	}
	yes, message := "yes "+rest[:4], fmt.Sprintf("m%d", n)

	for name, got := range map[string]string{
		"somebody else": press("100000000000000002", "user", message, yes),
		"in a server":   press(ann, "member", message, yes),
		"another id":    press(ann, "user", message, "delete everything"),
	} {
		if !strings.Contains(got, "not authorized") {
			t.Errorf("%s: %s", name, got)
		}
	}
	if got := press(ann, "user", "m-old", yes); !strings.Contains(got, "No longer waiting") {
		t.Errorf("an old message's button: %s", got)
	}
	if len(answers) != 0 {
		t.Fatal("answered by someone who may not")
	}
	if got := press(ann, "user", message, yes); !strings.Contains(got, `"type":7`) || !strings.Contains(got, channel.ApprovalGranted) || !strings.Contains(got, "the text") {
		t.Errorf("after the press: %s", got)
	}
	if a := <-answers; !a.Grant || a.ID != "ap-1" || a.By != "discord:"+ann {
		t.Errorf("answer %+v", a)
	}
	if got := press(ann, "user", message, yes); !strings.Contains(got, "not waiting for you") {
		t.Errorf("a second press: %s", got)
	}
}

func TestARequestSettledElsewhereLosesItsButtons(t *testing.T) {
	_, calls, _, desk := approvalDesk(t)
	_ = desk.PromptApproval(context.Background(), channel.ApprovalPrompt{ID: "ap-1", Capability: "shell", InputHidden: true})
	if body := (<-calls).body; strings.Contains(body, `"yes `) || !strings.Contains(body, `"no `) {
		t.Errorf("a request that is not shown in full can be allowed: %s", body)
	}
	desk.CloseApproval(context.Background(), "ap-1", "Denied (console)")
	if c := <-calls; c.method != http.MethodPatch || c.path != "/channels/dm1/messages/m1" || !strings.Contains(c.body, "Denied (console)") {
		t.Errorf("%+v", c)
	}
}

// Discord takes the interaction's token for 15 minutes; an approval may take 30.
func TestALateAnswerIsWrittenAsTheBot(t *testing.T) {
	calls := make(chan discordCall, 4)
	api := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		calls <- discordCall{r.Method, r.URL.Path, r.Header.Get("Authorization"), ""}
	}))
	defer api.Close()
	now := time.Now()
	c := New(Config{Token: "t", ApplicationID: "app", BaseURL: api.URL, HTTPClient: api.Client()})
	c.now = func() time.Time { return now }
	for wait, want := range map[time.Duration]discordCall{
		time.Minute:      {"POST", "/webhooks/app/tok", "", ""},
		20 * time.Minute: {"POST", "/channels/C1/messages", "Bot t", ""},
	} {
		c.handler = func(context.Context, channel.UnifiedMessage, string) (channel.Reply, error) {
			now = now.Add(wait)
			return channel.Reply{Text: "done"}, nil
		}
		c.runAndFollowUp(context.Background(), discordInteraction{Token: "tok", ChannelID: "C1"}, channel.UnifiedMessage{}, "")
		if got := <-calls; got != want {
			t.Errorf("after %s: %+v", wait, got)
		}
	}
}
