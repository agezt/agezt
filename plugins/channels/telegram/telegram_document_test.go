// SPDX-License-Identifier: MIT

package telegram

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/channel"
)

func TestADocumentReachesTheAgent(t *testing.T) {
	b, asked := &bot{}, 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/getFile"):
			asked++
			_, _ = io.WriteString(w, `{"ok":true,"result":{"file_path":"documents/x"}}`)
		case strings.HasPrefix(r.URL.Path, "/file/"):
			_, _ = io.WriteString(w, "content")
		default:
			b.ServeHTTP(w, r)
		}
	}))
	defer srv.Close()
	var got channel.UnifiedMessage
	c, _ := newTestChannel(t, srv, channel.NewAllowlist([]string{"42"}), func(_ context.Context, m channel.UnifiedMessage, _ string) (channel.Reply, error) {
		got = m
		return channel.Reply{Text: "ok"}, nil
	})
	var saveErr error
	saved := map[string]string{}
	c.BindFiles(func(name string, data []byte) (string, error) {
		saved[name] = string(data)
		return "inbox/" + name, saveErr
	})
	send := func(chat int64, caption string, d tgDocument) string {
		got = channel.UnifiedMessage{}
		m := &tgMessage{Chat: tgChat{ID: chat}, Caption: caption, Document: &d}
		if !dispatchable(m) {
			t.Fatal("a file is passed over in silence")
		}
		c.handleInbound(t.Context(), m)
		return got.Text
	}

	pdf := tgDocument{FileID: "1", FileName: "a.pdf", MimeType: "application/pdf", FileSize: 7}
	if text := send(42, "sum it up", pdf); !strings.HasPrefix(text, "sum it up") || !strings.Contains(text, "inbox/a.pdf (7 bytes)") || saved["a.pdf"] != "content" {
		t.Errorf("the agent got %q, saved %v", text, saved)
	}
	if text := send(42, "", pdf); !strings.Contains(text, "did not say what to do") {
		t.Errorf("without a caption: %q", text)
	}
	saveErr = errors.New("disk full")
	if text := send(42, "", pdf); !strings.Contains(text, "could not be taken in") || strings.Contains(text, "inbox/") {
		t.Errorf("not saved: %q", text)
	}
	saveErr, saved, asked = nil, map[string]string{}, 0

	if text := send(42, "look", tgDocument{FileID: "2", FileName: "p.png", MimeType: "image/png", FileSize: 7}); text != "look" || len(got.Images) != 1 || !strings.HasPrefix(got.Images[0], "data:image/png;base64,") || len(saved) > 0 {
		t.Errorf("a picture as a file: %q, %v, saved %v", text, got.Images, saved)
	}
	asked = 0
	if text := send(42, "", tgDocument{FileID: "3", FileName: "big.iso", FileSize: tgFileMax + 1}); !strings.Contains(text, "more than 20 MB") || asked > 0 {
		t.Errorf("a file that is too large: %q, asked %d times", text, asked)
	}
	if text := send(7, "", pdf); text != "" || asked > 0 || len(saved) > 0 {
		t.Errorf("a stranger's file was fetched: %q, asked %d times, saved %v", text, asked, saved)
	}
}
