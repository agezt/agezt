// SPDX-License-Identifier: MIT

package onebot

import (
	"context"
	"crypto/hmac"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/channel"
)

// decodeOneBot decodes a body into the member's own body type.
//
// The route does this at the door; the parse tests do it themselves, so the
// scenario stays the scenario and only the call changes.
func decodeOneBot(t *testing.T, body string) onebotBody {
	t.Helper()
	var b onebotBody
	if err := json.Unmarshal([]byte(body), &b); err != nil {
		t.Fatalf("decode %q: %v", body, err)
	}
	return b
}

func TestParseEvent(t *testing.T) {
	priv := `{"post_type":"message","message_type":"private","message_id":42,"user_id":12345,"raw_message":"hi"}`
	m, ok := parseEvent(decodeOneBot(t, priv))
	if !ok || m.Sender != "12345" || m.Target != "private:12345" || m.Text != "hi" || m.ID != "42" {
		t.Fatalf("private = %+v ok=%v", m, ok)
	}
	grp := `{"post_type":"message","message_type":"group","message_id":7,"user_id":1,"group_id":999,"message":"yo"}`
	g, ok := parseEvent(decodeOneBot(t, grp))
	if !ok || g.Target != "group:999" || g.Sender != "1" {
		t.Fatalf("group = %+v ok=%v", g, ok)
	}
	// non-message post types dropped.
	if _, ok := parseEvent(decodeOneBot(t, `{"post_type":"notice"}`)); ok {
		t.Fatal("notice should be dropped")
	}
	// CQ image/record codes are pulled out as media (URL decoded) and stripped from text.
	cq := `{"post_type":"message","message_type":"private","message_id":9,"user_id":5,"raw_message":"look [CQ:image,file=a.jpg,url=https://x.test/a.jpg] and [CQ:record,url=https://x.test/v.amr]"}`
	c, ok := parseEvent(decodeOneBot(t, cq))
	if !ok || len(c.Media) != 2 {
		t.Fatalf("cq media = %+v ok=%v", c, ok)
	}
	if c.Media[0].Kind != "image" || c.Media[0].URL != "https://x.test/a.jpg" {
		t.Fatalf("image media = %+v", c.Media[0])
	}
	if c.Media[1].Kind != "audio" || c.Media[1].URL != "https://x.test/v.amr" {
		t.Fatalf("record media = %+v", c.Media[1])
	}
	if strings.Contains(c.Text, "CQ:") {
		t.Fatalf("CQ codes should be stripped from text: %q", c.Text)
	}
}

func TestExtractCQMediaUnescape(t *testing.T) {
	_, media := extractCQMedia(`[CQ:image,url=https://x.test/a&#44;b.jpg&amp;k=1]`)
	if len(media) != 1 || media[0].URL != "https://x.test/a,b.jpg&k=1" {
		t.Fatalf("unescape = %+v", media)
	}
}

func TestSplitTarget(t *testing.T) {
	cases := map[string][2]string{
		"private:5": {"private", "5"},
		"group:9":   {"group", "9"},
		"123":       {"private", "123"},
	}
	for in, want := range cases {
		mt, id := splitTarget(in)
		if mt != want[0] || id != want[1] {
			t.Fatalf("splitTarget(%q) = %q,%q", in, mt, id)
		}
	}
}

func TestFetchMediaSSRFGuard(t *testing.T) {
	// The CQ media URL is attacker-controlled, so fetchMedia must refuse to reach
	// loopback/private targets. An httptest server binds 127.0.0.1, which the
	// guarded client blocks → "".
	hit := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hit = true
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write([]byte("\x89PNG"))
	}))
	defer srv.Close()
	c := New(Config{Kind: "qq"})
	if du := c.fetchMedia(context.Background(), srv.URL); du != "" {
		t.Fatalf("loopback media URL should be blocked, got %q", du)
	}
	if hit {
		t.Fatal("guarded client connected to a loopback server")
	}
	// Non-http(s) schemes are rejected outright.
	if du := c.fetchMedia(context.Background(), "file:///etc/passwd"); du != "" {
		t.Fatalf("file scheme should be rejected, got %q", du)
	}
}

// signBody is the signature OneBot sends: "sha1=" + hex(HMAC-SHA1(secret,
// body)) — the recipe the plugin verifies.
func signBody(secret string, body []byte) string {
	mac := hmac.New(sha1.New, []byte(secret))
	mac.Write(body)
	return "sha1=" + hex.EncodeToString(mac.Sum(nil))
}

func TestValidSignature(t *testing.T) {
	secret := "s"
	body := []byte(`{"post_type":"message"}`)
	sig := signBody(secret, body)
	if !validSignature(secret, body, sig) {
		t.Fatal("valid signature rejected")
	}
	if validSignature(secret, body, "sha1=deadbeef") {
		t.Fatal("bad signature accepted")
	}
}

func TestDispatchRepliesViaGateway(t *testing.T) {
	var body string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		body = string(b)
	}))
	defer srv.Close()
	ch := New(Config{
		Kind:      "qq",
		APIBase:   srv.URL,
		Allowlist: channel.NewAllowlist([]string{"12345"}),
		Handler: func(ctx context.Context, m channel.UnifiedMessage, corr string) (channel.Reply, error) {
			return channel.Reply{Text: "pong"}, nil
		},
		HTTPClient: srv.Client(),
	})
	ch.dispatch(context.Background(), inbound{Sender: "12345", Target: "private:12345", Text: "ping", ID: "1"})
	var p map[string]any
	_ = json.Unmarshal([]byte(body), &p)
	if p["message_type"] != "private" || p["message"] != "pong" {
		t.Fatalf("reply body = %s", body)
	}
	if _, ok := p["user_id"].(float64); !ok {
		t.Fatalf("numeric user_id expected: %s", body)
	}
}
