// SPDX-License-Identifier: MIT

package browser

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"unicode/utf8"
)

const menuPage = `<html><head><title>Releases</title></head><body><nav><p>Menu one</p><p>Menu two</p></nav>` +
	`<main id="m"><h1>Release history</h1><p>go1.27.5 (released 2026-12-08)</p></main><footer>Imprint</footer></body></html>`

func TestThePagesOwnContentComesBeforeItsMenus(t *testing.T) {
	got := HTMLToText(menuPage)
	order := []string{"Releases", "Release history", "go1.27.5", "Menu one", "Menu two", "Imprint"}
	at := -1
	for _, s := range order {
		next := strings.Index(got, s)
		if next <= at {
			t.Fatalf("%q is missing or out of order in %q", s, got)
		}
		at = next
	}
	plain := `<body><div role="main"><p>First</p></div><p>Second</p></body>`
	if got := HTMLToText(plain); strings.Index(got, "First") > strings.Index(got, "Second") || !strings.Contains(got, "Second") {
		t.Errorf("a page without a main element changed: %q", got)
	}
}

func TestPageStartsWithMultibyteRune(t *testing.T) {
	for _, first := range []string{"ç", "€", "😀"} {
		for limit := 1; limit < len(first); limit++ {
			p := cutText(first+"z", "", 0, limit)
			if p.text != first || p.next != len(first) {
				t.Errorf("limit %d: got %q next %d, want %q next %d", limit, p.text, p.next, first, len(first))
			}
		}
	}
}

func TestReadingOnReturnsTheWholeText(t *testing.T) {
	text := strings.Repeat("a\u00e7\u011f\u20ac ", 50)
	var all strings.Builder
	for at, calls := 0, 0; ; calls++ {
		p := cutText(text, "", at, 7)
		if !utf8.ValidString(p.text) || p.text == "" || calls > 200 {
			t.Fatalf("part at %d = %q", at, p.text)
		}
		all.WriteString(p.text)
		if p.next == 0 {
			break
		}
		at = p.next
	}
	if all.String() != text {
		t.Error("the parts together are not the text")
	}
	if p := cutText(text, "", len(text)+5, 7); p.text != "" || p.note == "" {
		t.Errorf("behind the end = %+v, want a note", p)
	}
	if p := cutText("\u20ac\u20ac", "", 0, 1); p.text == "" {
		t.Error("a limit below one character returned nothing")
	}
}

func TestFindReturnsThePartsAroundTheText(t *testing.T) {
	filler := strings.Repeat("x ", 2000)
	text := filler + "go1.27.4\n\nolder notes " + filler + "GO1.27.5\n(released 2026-12-08) newest notes " + filler
	p := cutText(text, "go1.27.5 (released", 0, 60000)
	if !strings.Contains(p.text, "newest notes") || strings.Contains(p.text, "older notes") || p.next != 0 || len(p.text) > 1500 {
		t.Errorf("find = %d characters, next %d: %.80q", len(p.text), p.next, p.text)
	}
	if p := cutText(text, "go1.27", 0, 60000); !strings.Contains(p.text, "older notes") || !strings.Contains(p.text, "newest notes") || !strings.Contains(p.text, "[…]") {
		t.Errorf("both places are wanted: %.80q", p.text)
	}
	if p := cutText(text, "go2.0", 0, 60000); p.text != "" || !strings.Contains(p.note, "not in the page") {
		t.Errorf("no hit = %+v", p)
	}
	if p := cutText(text, "a.*b(", 0, 60000); !strings.Contains(p.note, "not in the page") {
		t.Errorf("find is text, not a pattern: %+v", p)
	}
	// Places close together are one part, and nothing is said twice.
	if p := cutText("one two one two one", "one", 0, 60000); p.text != "one two one two one" {
		t.Errorf("overlapping places = %q", p.text)
	}
}

func TestFindCountsSeparatorAgainstLimit(t *testing.T) {
	text := "hit" + strings.Repeat("x", 2000) + "hit"
	const limit = findAfter + findBefore + 2*len("hit")
	first := cutText(text, "hit", 0, limit)
	if len(first.text) > limit || first.next == 0 || strings.Count(first.text, "hit") != 1 {
		t.Fatalf("got %d bytes, next %d", len(first.text), first.next)
	}
	if next := cutText(text, "hit", first.next, limit); next.text != "hit" || next.next != 0 {
		t.Fatalf("remaining hit = %+v", next)
	}
}

func TestFindCountsNearbyMatches(t *testing.T) {
	text := "hit hit hit " + strings.Repeat("x", 2000) + "hit"
	for _, limit := range []int{300, 1003} {
		part := cutText(text, "hit", 0, limit)
		if strings.Count(part.text, "hit") != 3 || part.note != "3 of 4 places" {
			t.Errorf("limit %d: note %q for %.20q", limit, part.note, part.text)
		}
	}
}

func TestFindResumesBeforeSplitMatch(t *testing.T) {
	for _, limit := range []int{300, 1003} {
		text := "hit" + strings.Repeat("x", limit-4) + "hit second" + strings.Repeat("y", 1600)
		first := cutText(text, "hit", 0, limit)
		second := cutText(text, "hit", first.next, limit)
		if first.next != limit-1 || first.text != text[:limit-1] || !strings.HasPrefix(second.text, "hit second") {
			t.Errorf("limit %d: next=%d, second=%.30q, note=%s", limit, first.next, second.text, second.note)
		}
	}
}

func TestFindSaysWhereItWasCut(t *testing.T) {
	filler := strings.Repeat("x ", 2000)
	text := filler + "first " + filler + "first again " + filler
	if p := cutText(filler+"only "+filler, "only", 0, 300); p.next == 0 || !strings.Contains(p.text, "only") {
		t.Errorf("the only place was cut and nothing says so: next %d, %.40q", p.next, p.text)
	}
	p := cutText(text, "first", 0, 300)
	if !strings.Contains(p.text, "first") || len(p.text) > 300 || p.next == 0 {
		t.Fatalf("one part larger than the limit = %d characters, next %d", len(p.text), p.next)
	}
	if on := cutText(text, "", p.next, 10); on.text != text[p.next:p.next+10] {
		t.Error("next is not where the part ended")
	}
	p = cutText(text, "first", 0, 1500)
	if p.next == 0 || !strings.Contains(p.note, "1 of 2") {
		t.Fatalf("the second place did not fit, but next %d, note %q", p.next, p.note)
	}
	if again := cutText(text, "first", p.next, 1500); !strings.Contains(again.text, "first again") {
		t.Errorf("the same find from next = %.60q", again.text)
	}
}

// A page cannot get past the limit with bytes that are no text, or with a hit that is
// as long as the page.
func TestAPageCannotGetPastTheLimit(t *testing.T) {
	broken := strings.Repeat("\x80", 100000)
	for _, p := range []pagePart{
		cutText(broken, "", 0, 100),
		cutText("one"+strings.Repeat(" \n", 50000)+"two", "one two", 0, 100),
		cutText("one "+broken, "one", 0, 100),
	} {
		if len(p.text) == 0 || len(p.text) > 100+utf8.UTFMax || p.next == 0 {
			t.Errorf("a limit of 100 returned %d characters, next %d", len(p.text), p.next)
		}
	}
}

func TestReadSaysHowToGoOn(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, menuPage)
	}))
	defer srv.Close()
	tool := New()
	tool.AllowAll, tool.HTTP = true, srv.Client()
	read := func(in map[string]any) map[string]any {
		t.Helper()
		in["url"] = srv.URL
		raw, _ := json.Marshal(in)
		res, err := tool.Invoke(context.Background(), raw)
		if err != nil {
			t.Fatal(err)
		}
		var out map[string]any
		if err := json.Unmarshal([]byte(res.Output), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	cut := read(map[string]any{"max_chars": 30})
	if cut["truncated_text"] != true || cut["next_offset"] != 30.0 || cut["page_chars"] == nil {
		t.Fatalf("cut page = %v", cut)
	}
	if on := read(map[string]any{"offset": 30}); on["truncated_text"] != nil || !strings.Contains(on["text"].(string), "Imprint") {
		t.Errorf("read on = %v", on)
	}
	if found := read(map[string]any{"find": "imprint", "max_chars": 40}); !strings.Contains(found["text"].(string), "Imprint") {
		t.Errorf("find = %v", found)
	}
}
