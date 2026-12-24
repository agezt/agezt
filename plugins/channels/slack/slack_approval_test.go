// SPDX-License-Identifier: MIT

package slack

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
)

// approvalDesk is a channel whose approver is U1ANN, wired as the daemon wires it.
func approvalDesk(t *testing.T) (c *Channel, posted chan string, answers chan channel.ApprovalAnswer, desk *channel.ReplyApprovals) {
	t.Helper()
	posted, answers = make(chan string, 20), make(chan channel.ApprovalAnswer, 4)
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		if strings.HasSuffix(r.URL.Path, "/conversations.open") {
			if !strings.Contains(string(b), `"U1ANN"`) {
				t.Errorf("opened a chat with %s", b)
			}
			_, _ = io.WriteString(w, `{"ok":true,"channel":{"id":"D9"}}`)
			return
		}
		posted <- string(b)
		_, _ = io.WriteString(w, `{"ok":true}`)
	}))
	t.Cleanup(api.Close)
	c = New(Config{SigningSecret: secret, Token: "t", BaseURL: api.URL, HTTPClient: api.Client(),
		Allowlist: channel.NewAllowlist([]string{"C1"}),
		Handler: func(ctx context.Context, m channel.UnifiedMessage, _ string) (channel.Reply, error) {
			if reply, taken := desk.Reply(ctx, m); taken {
				return channel.Reply{Text: reply}, nil
			}
			return channel.Reply{Text: "agent: " + m.Text}, nil
		}})
	desk = channel.NewReplyApprovals("slack", true, []string{"U1ANN"}, c.Send)
	desk.AskWith(c)
	desk.BindApprovals(func(_ context.Context, a channel.ApprovalAnswer) error { answers <- a; return nil })
	return c, posted, answers, desk
}

func next(t *testing.T, posted chan string) string {
	t.Helper()
	select {
	case s := <-posted:
		return s
	case <-time.After(10 * time.Second):
		t.Fatal("nothing was posted")
		return ""
	}
}

func ask(t *testing.T, posted chan string, desk *channel.ReplyApprovals) (code string) {
	t.Helper()
	input := "echo <https://a.example|safe> *b* :x:"
	if err := desk.PromptApproval(context.Background(), channel.ApprovalPrompt{ID: "ap-1", Capability: "shell", Input: input}); err != nil {
		t.Fatal(err)
	}
	var shown struct {
		Channel string `json:"channel"`
		Text    string `json:"text"`
		Blocks  []struct {
			Elements []struct {
				Type     string `json:"type"`
				Elements []struct{ Type, Text string }
			}
		}
	}
	if err := json.Unmarshal([]byte(next(t, posted)), &shown); err != nil {
		t.Fatal(err)
	}
	block := shown.Blocks[0].Elements[0]
	if shown.Channel != "D9" || strings.Contains(shown.Text, "echo") || block.Type != "rich_text_preformatted" || !strings.Contains(block.Elements[0].Text, input) {
		t.Fatalf("the request is not shown as it is: %+v", shown)
	}
	_, after, _ := strings.Cut(next(t, posted), "write: yes ")
	return after[:4]
}

func TestAnApproverAnswersInTheDirectMessage(t *testing.T) {
	c, posted, answers, desk := approvalDesk(t)
	code := ask(t, posted, desk)
	n := 0
	say := func(chat, kind, user, thread, text string) string {
		n++
		body := fmt.Sprintf(`{"type":"event_callback","event":{"type":"message","channel":%q,"channel_type":%q,"user":%q,"text":%q,"ts":"17.%d","thread_ts":%q}}`, chat, kind, user, text, n, thread)
		if rec := postEvent(t, c, []byte(body), false, ""); rec.Code != http.StatusOK {
			t.Fatal(rec.Code)
		}
		return next(t, posted)
	}
	for name, tc := range map[string][5]string{
		"somebody else":                {"D8", "im", "U2BOB", "", "not authorized"},
		"in a channel":                 {"C1", "channel", "U1ANN", "", "private chat"},
		"somebody else in a channel":   {"C1", "channel", "U2BOB", "", "Only an approver"},
		"a channel that is not listed": {"C7", "channel", "U1ANN", "", "not authorized"},
	} {
		if got := say(tc[0], tc[1], tc[2], tc[3], "yes "+code); !strings.Contains(got, tc[4]) {
			t.Errorf("%s: %s", name, got)
		}
	}
	if got := say("D9", "im", "U1ANN", "", "hello"); !strings.Contains(got, "not authorized") {
		t.Errorf("being an approver opened the agent: %s", got)
	}
	if len(answers) != 0 {
		t.Fatal("answered by someone who may not")
	}
	if got := say("D9", "im", "U1ANN", "17.0", "Yes "+code); !strings.Contains(got, channel.ApprovalGranted) || !strings.Contains(got, `"thread_ts":"17.0"`) {
		t.Errorf("under the request: %s", got)
	}
	if a := <-answers; !a.Grant || a.ID != "ap-1" || a.By != "slack:U1ANN" {
		t.Errorf("answer %+v", a)
	}
}

// Without an approver nothing opens the way past the allowlist to the agent.
func TestNobodyAnswersWhereNobodyIsNamed(t *testing.T) {
	c, posted, _, _ := approvalDesk(t)
	channel.NewReplyApprovals("slack", true, nil, c.Send).AskWith(c)
	body := `{"type":"event_callback","event":{"type":"message","channel":"D9","channel_type":"im","user":"U1ANN","text":"yes 1234","ts":"1.1"}}`
	postEvent(t, c, []byte(body), false, "")
	if got := next(t, posted); !strings.Contains(got, "not authorized") {
		t.Error(got)
	}
}

func TestTheApproverHearsHowARequestEnded(t *testing.T) {
	_, posted, _, desk := approvalDesk(t)
	code := ask(t, posted, desk)
	desk.CloseApproval(context.Background(), "ap-1", "Denied (console)")
	if got := next(t, posted); !strings.Contains(got, "Request "+code+": Denied (console)") || !strings.Contains(got, `"D9"`) {
		t.Error(got)
	}
}
