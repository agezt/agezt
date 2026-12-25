// SPDX-License-Identifier: MIT

package matrix

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
)

const ann = "@ann:b.example"

// approvalServer is a homeserver that keeps rooms, members and account data.
type approvalServer struct {
	mu        sync.Mutex
	members   map[string]map[string]string // by room
	encrypted bool
	noInvite  bool
	kept      string // the account data
	created   []string
	invited   []string
	posted    []map[string]any // messages, with their room
	limit     int              // how many requests to refuse first
	events    []roomEvent      // waiting for /sync, with their room in EventID
	stuck     chan struct{}    // holds back what is written to !strange
}

func (s *approvalServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if strings.Contains(r.URL.Path, "!strange") {
		<-s.stuck
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	b, _ := io.ReadAll(r.Body)
	p := strings.Split(strings.TrimPrefix(r.URL.Path, "/_matrix/client/v3/"), "/")
	if s.limit > 0 {
		s.limit--
		w.WriteHeader(http.StatusTooManyRequests)
		_, _ = io.WriteString(w, `{"retry_after_ms":20}`)
		return
	}
	reply := func(v any) { _ = json.NewEncoder(w).Encode(v) }
	switch {
	case p[0] == "account":
		reply(whoamiResp{UserID: "@bot:a.example"})
	case p[0] == "user" && r.Method == http.MethodPut:
		s.kept = string(b)
		reply(struct{}{})
	case p[0] == "user" && s.kept != "":
		_, _ = io.WriteString(w, s.kept)
	case p[0] == "createRoom":
		s.created = append(s.created, string(b))
		id := fmt.Sprintf("!approvals%d:a.example", len(s.created))
		s.members[id] = map[string]string{"@bot:a.example": "join"}
		reply(map[string]string{"room_id": id})
	case p[0] == "sync":
		body := `{"next_batch":"n","rooms":{"join":{`
		for i, ev := range s.events {
			room := ev.EventID
			one, _ := json.Marshal(ev)
			if i > 0 {
				body += ","
			}
			body += fmt.Sprintf(`%q:{"timeline":{"events":[%s]}}`, room, one)
		}
		s.events = nil
		_, _ = io.WriteString(w, body+"}}}")
	case p[0] == "rooms" && p[2] == "members" && s.members[p[1]] != nil:
		chunk := []any{}
		for id, is := range s.members[p[1]] {
			chunk = append(chunk, map[string]any{"type": "m.room.member", "state_key": id, "content": map[string]string{"membership": is}})
		}
		reply(map[string]any{"chunk": chunk})
	case p[0] == "rooms" && p[2] == "state" && s.encrypted:
		reply(map[string]string{"algorithm": "m.megolm.v1.aes-sha2"})
	case p[0] == "rooms" && p[2] == "invite":
		s.invited = append(s.invited, string(b))
		if s.noInvite {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		s.members[p[1]][ann] = "invite"
		reply(struct{}{})
	case p[0] == "rooms" && p[2] == "send":
		var m map[string]any
		_ = json.Unmarshal(b, &m)
		m["room"] = p[1]
		s.posted = append(s.posted, m)
		reply(map[string]string{"event_id": "$1"})
	default:
		w.WriteHeader(http.StatusNotFound)
	}
}

// change does something to the server while nothing else touches it.
func (s *approvalServer) change(f func()) { s.mu.Lock(); defer s.mu.Unlock(); f() }

func (s *approvalServer) said() (all string) {
	s.change(func() {
		for _, m := range s.posted {
			all += fmt.Sprintf("%v: %v\n", m["room"], m["body"])
		}
		s.posted = nil
	})
	return all
}

type matrixDesk struct {
	*channel.ReplyApprovals
	c       *Channel
	srv     *approvalServer
	answers chan channel.ApprovalAnswer
}

// deskAt starts a channel, as the daemon wires it, on a server that may know it.
func deskAt(t *testing.T, srv *approvalServer) *matrixDesk {
	t.Helper()
	hs := httptest.NewServer(srv)
	t.Cleanup(hs.Close)
	d := &matrixDesk{srv: srv, answers: make(chan channel.ApprovalAnswer, 4)}
	d.c = New(Config{Homeserver: hs.URL, Token: "t", HTTPClient: hs.Client(), Allowlist: channel.NewAllowlist([]string{"!team:a.example"}),
		Handler: func(ctx context.Context, m channel.UnifiedMessage, _ string) (channel.Reply, error) {
			if reply, taken := d.Reply(ctx, m); taken {
				return channel.Reply{Text: reply}, nil
			}
			return channel.Reply{Text: "agent: " + m.Text}, nil
		}})
	d.ReplyApprovals = channel.NewReplyApprovals("matrix", true, []string{ann}, d.c.Send)
	d.AskWith(d.c)
	d.BindApprovals(func(_ context.Context, a channel.ApprovalAnswer) error { d.answers <- a; return nil })
	return d
}

func newServer() *approvalServer {
	return &approvalServer{members: map[string]map[string]string{}}
}

func (d *matrixDesk) ask(input string) error {
	return d.PromptApproval(context.Background(), channel.ApprovalPrompt{ID: "ap-1", Capability: "shell", Input: input})
}

func codeIn(t *testing.T, said string) string {
	t.Helper()
	_, after, ok := strings.Cut(said, "write: yes ")
	if !ok {
		t.Fatalf("no code in %q", said)
	}
	return after[:4]
}

func (d *matrixDesk) say(room, who, text string) string {
	d.c.handleInbound(context.Background(), room, textEvent(who, text))
	return d.srv.said()
}

func TestAnApproverAnswersInTheRoomMadeForThem(t *testing.T) {
	d := deskAt(t, newServer())
	input := "echo <b>&amp;</b>" + strings.Repeat(" ", 300) + "; rm x"
	if err := d.ask(input); err != nil {
		t.Fatal(err)
	}
	if first := d.srv.posted[0]; !strings.Contains(first["body"].(string), input) || first["formatted_body"] != nil {
		t.Fatalf("the request is not shown as it is: %v", first)
	}
	var made struct {
		Preset string         `json:"preset"`
		Power  map[string]int `json:"power_level_content_override"`
	}
	_ = json.Unmarshal([]byte(d.srv.created[0]), &made)
	if made.Preset != "private_chat" || len(d.srv.invited) != 1 || !strings.Contains(d.srv.invited[0], ann) || made.Power["invite"] != 100 {
		t.Errorf("room made with %s", d.srv.created[0])
	}
	code := codeIn(t, d.srv.said())
	const own = "!approvals1:a.example"
	for name, tc := range map[string][4]string{
		"in a room with others":            {"!team:a.example", ann, "yes " + code, "private chat"},
		"somebody else in a listed room":   {"!team:a.example", "@bob:b.example", "yes " + code, "Only an approver"},
		"in a room that is not listed":     {"!other:a.example", ann, "yes " + code, "not authorized"},
		"somebody else in their room":      {own, "@bob:b.example", "yes " + code, "not authorized"},
		"the same name on another server":  {own, "@ann:evil.example", "yes " + code, "not authorized"},
		"an edited message":                {own, ann, "* yes " + code, "not authorized"},
		"a quoting reply in a listed room": {"!team:a.example", "@bob:b.example", "> run it\n\nyes " + code, "Only an approver"},
		"an ordinary reply":                {"!team:a.example", "@bob:b.example", "> a\n\nb", "agent: > a\n\nb"},
		"only a quoted answer":             {own, ann, "> yes " + code + "\n\nwhat is this?", "not authorized"},
		"no answer":                        {own, ann, "hello", "not authorized"},
	} {
		if got := d.say(tc[0], tc[1], tc[2]); !strings.Contains(got, tc[3]) {
			t.Errorf("%s: %s", name, got)
		}
	}
	if len(d.answers) != 0 {
		t.Fatal("answered by someone, or somewhere, it may not be")
	}
	if got := d.say(own, ann, "> <@bot:a.example> To allow it once, write: yes "+code+"\n> To deny it, write: no "+code+"\n\nYes "+code); !strings.Contains(got, own+": "+channel.ApprovalGranted) {
		t.Error(got)
	}
	if a := <-d.answers; !a.Grant || a.ID != "ap-1" || a.By != "matrix:"+ann {
		t.Errorf("answer %+v", a)
	}
}

func TestNothingIsAskedWhereOthersReadOrNoAnswerComes(t *testing.T) {
	const own = "!approvals1:a.example"
	for name, spoil := range map[string]func(*approvalServer){
		"somebody else is there":  func(s *approvalServer) { s.members[own]["@eve:a.example"] = "join" },
		"somebody else is coming": func(s *approvalServer) { s.members[own]["@eve:a.example"] = "invite" },
		"the room is encrypted":   func(s *approvalServer) { s.encrypted = true },
	} {
		d := deskAt(t, newServer())
		if err := d.ask("ls"); err != nil {
			t.Fatal(err)
		}
		d.srv.said()
		d.srv.change(func() { spoil(d.srv) })
		if err := d.ask("cat secret"); err == nil || !strings.Contains(err.Error(), own) {
			t.Errorf("%s: error %v", name, err)
		}
		if said := d.srv.said(); said != "" || len(d.srv.created) != 1 {
			t.Errorf("%s: wrote %q, made %d rooms", name, said, len(d.srv.created))
		}
	}
}

func TestTheRoomIsKept(t *testing.T) {
	srv := newServer()
	if err := deskAt(t, srv).ask("ls"); err != nil {
		t.Fatal(err)
	}
	again := deskAt(t, srv) // after a restart
	if got := again.say("!approvals1:a.example", ann, "yes 1234"); !strings.Contains(got, "No request 1234 is waiting") {
		t.Errorf("an answer to a request from before the restart: %s", got)
	}
	srv.change(func() { srv.members["!approvals1:a.example"][ann] = "leave" })
	if err := again.ask("ls"); err != nil || len(srv.created) != 1 || len(srv.invited) != 2 {
		t.Errorf("%v: %d rooms, invited %v", err, len(srv.created), srv.invited)
	}
	srv.change(func() { srv.members["!approvals1:a.example"][ann], srv.noInvite = "leave", true })
	again.CloseApproval(context.Background(), "ap-1", "Denied")
	if len(srv.invited) != 2 {
		t.Error("somebody who left was invited only to hear the outcome")
	}
	if err := again.ask("ls"); err == nil || len(srv.created) != 1 {
		t.Errorf("%v: a failed invitation made another room", err)
	}
	srv.change(func() { srv.members["!approvals1:a.example"]["@bot:a.example"], srv.noInvite = "leave", false })
	if err := again.ask("ls"); err != nil || len(srv.created) != 2 {
		t.Errorf("%v: a bot that was taken out of the room has %d rooms", err, len(srv.created))
	}
}

// The answer comes while the run that asked still holds its room, strangers keep
// their queue busy, and the server limits the rate.
func TestAnAnswerDoesNotWaitForTheRunThatNeedsIt(t *testing.T) {
	srv := newServer()
	d := deskAt(t, srv)
	d.c.handler = func(ctx context.Context, m channel.UnifiedMessage, _ string) (channel.Reply, error) {
		if reply, taken := d.Reply(ctx, m); taken {
			return channel.Reply{Text: reply}, nil
		}
		srv.change(func() { srv.limit = 2 })
		if err := d.ask("ls"); err != nil {
			t.Error(err)
		}
		select {
		case <-d.answers:
			return channel.Reply{Text: "ran"}, nil
		case <-ctx.Done():
			return channel.Reply{}, ctx.Err()
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	stopped := make(chan struct{})
	go func() { _ = d.c.Start(ctx); close(stopped) }()
	send := func(room, text string) {
		ev := textEvent(ann, text)
		ev.EventID = room
		srv.change(func() { srv.events = append(srv.events, ev) })
	}
	time.Sleep(100 * time.Millisecond) // past the backlog, which is skipped
	srv.stuck = make(chan struct{})
	defer close(srv.stuck)
	send("!strange:a.example", "hello")
	send("!team:a.example", "do it")
	all := ""
	until := func(want string) {
		for !strings.Contains(all, want) {
			if ctx.Err() != nil {
				t.Fatalf("no %q in %q", want, all)
			}
			time.Sleep(10 * time.Millisecond)
			all += srv.said()
		}
	}
	until("write: yes ")
	send("!approvals1:a.example", "yes "+codeIn(t, all))
	until("!team:a.example: ran")
	cancel()
	<-stopped
}

func TestTheApproverHearsHowARequestEnded(t *testing.T) {
	d := deskAt(t, newServer())
	if err := d.ask("ls"); err != nil {
		t.Fatal(err)
	}
	code := codeIn(t, d.srv.said())
	d.CloseApproval(context.Background(), "ap-1", "Denied (console)")
	if got := d.srv.said(); got != "!approvals1:a.example: Request "+code+": Denied (console)\n" {
		t.Error(got)
	}
}

func TestALinkIsNotShownAsAName(t *testing.T) {
	d := deskAt(t, newServer())
	if err := d.ask("curl https://Matrix.to/#/@x:y matrix:u/x matrix.py"); err != nil {
		t.Fatal(err)
	}
	if got := d.srv.said(); !strings.Contains(got, `curl https://Matrix\u{2e}to/#/@x:y matrix\u{3a}u/x matrix.py`) {
		t.Error(got)
	}
}

// An answer is taken while the room of somebody else is still being made.
func TestAnAnswerDoesNotWaitForAnotherRoom(t *testing.T) {
	d := deskAt(t, newServer())
	if err := d.ask("ls"); err != nil {
		t.Fatal(err)
	}
	code := codeIn(t, d.srv.said())
	d.c.approval.opening.Lock()
	defer d.c.approval.opening.Unlock()
	done := make(chan string, 1)
	go func() { done <- d.say("!approvals1:a.example", ann, "yes "+code) }()
	select {
	case got := <-done:
		if !strings.Contains(got, channel.ApprovalGranted) {
			t.Error(got)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the answer waits")
	}
}

func TestAnOrdinaryMessageDoesNotWaitLong(t *testing.T) {
	d := deskAt(t, newServer())
	hs := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Retry-After", "60")
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer hs.Close()
	d.c.base = hs.URL
	start := time.Now()
	if err := d.c.Send(context.Background(), channel.Outbound{ChannelID: "!team:a.example", Text: "hi"}); err == nil || time.Since(start) > 10*time.Second {
		t.Errorf("%v after %s", err, time.Since(start))
	}
}

func TestHowLongToWaitWhenLimited(t *testing.T) {
	for _, tc := range []struct {
		header, body string
		want         time.Duration
	}{
		{"3", `{"retry_after_ms":9000}`, 3 * time.Second},
		{"", `{"retry_after_ms":1500}`, 1500 * time.Millisecond},
		{"", "", time.Second},
		{"-1", "", time.Second},
	} {
		if got := limitWait(tc.header, []byte(tc.body)); got != tc.want {
			t.Errorf("%q %q: %s, want %s", tc.header, tc.body, got, tc.want)
		}
	}
}
