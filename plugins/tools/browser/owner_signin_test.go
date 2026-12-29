// SPDX-License-Identifier: MIT

package browser

import (
	"context"
	"errors"
	"net"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/browserapi"
)

func deskFor(t *testing.T, open func(ctx context.Context, url, dir string) error) (*Desk, string) {
	t.Helper()
	tool := NewChromeAction("chrome")
	tool.SessionRoot, tool.AllowAll, tool.openSignIn = t.TempDir(), true, open
	tool.canSee = func() bool { return true }
	tool.lookupIP = func(context.Context, string, string) ([]net.IP, error) {
		return []net.IP{net.ParseIP("93.184.216.34")}, nil
	}
	d := NewDesk(tool)
	t.Cleanup(d.Close)
	return d, tool.SessionRoot
}

func closed(t *testing.T, d *Desk) browserapi.SignInWindow {
	t.Helper()
	for range 500 {
		if last := d.Desk().Last; last != nil && !last.Open {
			return *last
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("the window stays open")
	return browserapi.SignInWindow{}
}

// The window outlives the request that opened it, and there is only one.
func TestTheOwnerOpensAWindow(t *testing.T) {
	shut, opened := make(chan error), make(chan string, 1)
	d, root := deskFor(t, func(ctx context.Context, url, dir string) error {
		makeFile(t, filepath.Join(dir, "Local State"))
		opened <- url + " " + filepath.Base(dir)
		select {
		case err := <-shut:
			return err
		case <-ctx.Done():
			return ctx.Err()
		}
	})
	ctx, answered := context.WithCancel(context.Background())
	w, err := d.Open(ctx, " Shop.example/login?ticket=s3cret ", "")
	answered()
	if err != nil || !w.Open || w.Session != "shop.example" || strings.Contains(w.Site, "s3cret") {
		t.Fatalf("%+v %v", w, err)
	}
	if got := <-opened; got != "https://Shop.example/login?ticket=s3cret shop.example" {
		t.Errorf("opened %s", got)
	}
	time.Sleep(50 * time.Millisecond)
	if last := d.Desk().Last; last == nil || !last.Open {
		t.Fatalf("closed with the request: %+v", last)
	}
	if _, err := d.Open(context.Background(), "https://other.example/", ""); err == nil || !strings.Contains(err.Error(), "still open") {
		t.Errorf("a second window: %v", err)
	}
	shut <- nil
	if last := closed(t, d); last.Problem != "" {
		t.Errorf("%+v", last)
	}
	if in := readSignIns(filepath.Join(root, "shop.example")); len(in) != 1 || in[0].Site != "shop.example" {
		t.Errorf("%+v", in)
	}

	if _, err := d.Open(context.Background(), "https://other.example/", "mine"); err != nil {
		t.Fatal(err)
	}
	if got := <-opened; !strings.HasSuffix(got, " mine") {
		t.Errorf("opened %s", got)
	}
	shut <- errors.New("the browser does not start")
	if last := closed(t, d); last.Session != "mine" || !strings.Contains(last.Problem, "does not start") {
		t.Errorf("%+v", last)
	}
}

// What the end of a sign-in puts right must be done before the daemon is gone.
func TestCloseWaitsForTheSession(t *testing.T) {
	settled, started := false, make(chan struct{})
	d, _ := deskFor(t, func(ctx context.Context, _, dir string) error {
		makeFile(t, filepath.Join(dir, "Local State"))
		close(started)
		<-ctx.Done()
		time.Sleep(100 * time.Millisecond)
		settled = true
		return ctx.Err()
	})
	if _, err := d.Open(context.Background(), "https://shop.example/", ""); err != nil {
		t.Fatal(err)
	}
	<-started
	d.Close()
	if !settled {
		t.Error("closed too early")
	}
	if _, err := d.Open(context.Background(), "https://shop.example/", ""); err == nil {
		t.Error("a window opens after the end")
	}
}

func TestADeskThatCannotOpen(t *testing.T) {
	for want, tool := range map[string]*ActionTool{"no browser": nil, "Playwright": NewAction("node", "browse.mjs")} {
		d := NewDesk(tool)
		if got := d.Desk(); !strings.Contains(got.Unavailable, want) || got.Computer == "" {
			t.Errorf("%+v", got)
		}
		if _, err := d.Open(context.Background(), "https://shop.example/", ""); err == nil || !strings.Contains(err.Error(), want) {
			t.Error(err)
		}
	}
	blind := NewChromeAction("chrome")
	blind.canSee = func() bool { return false }
	if NewDesk(blind).Desk().Unavailable == "" {
		t.Error("a window that nobody sees")
	}
	d, _ := deskFor(t, func(context.Context, string, string) error { t.Error("opened"); return nil })
	for _, address := range []string{"", "ftp://shop.example/", "https://shop.example/%zz?ticket=s3cret"} {
		if _, err := d.Open(context.Background(), address, "x"); err == nil || strings.Contains(err.Error(), "s3cret") {
			t.Errorf("%q: %v", address, err)
		}
	}
	if _, err := d.Open(context.Background(), "https://shop.example/", "../x"); err == nil {
		t.Error("a session outside")
	}
}

func TestSessionFor(t *testing.T) {
	for address, want := range map[string]string{
		"https://Mail.Example.com:8443/x":                 "mail.example.com",
		"http://[::1]:80/":                                "1",
		"https://b\u00fccher.example/":                    "b-cher.example",
		"https://" + strings.Repeat("a", 90) + ".example": strings.Repeat("a", 80),
	} {
		if got := sessionFor(address); got != want {
			t.Errorf("%s: %q", address, got)
		}
	}
}

func TestSameSite(t *testing.T) {
	for _, tc := range []struct {
		a, b string
		want bool
	}{
		{"accounts.example.com", "mail.example.com:443", true},
		{"example.com", "example.org", false},
		{"one.github.io", "two.github.io", false},
		{"one.co.uk", "two.co.uk", false},
		{"127.0.0.1:80", "127.0.0.1:81", true},
		{"10.1.0.1", "10.2.0.1", false},
		{"localhost:1", "localhost:2", true},
		{"", "", false},
	} {
		if sameSite(tc.a, tc.b) != tc.want {
			t.Errorf("%s and %s", tc.a, tc.b)
		}
	}
}

// An agent cannot list the sessions, so the page that it opens as a stranger says where the
// person signed in.
func TestAnAgentLearnsOfASignIn(t *testing.T) {
	tool := NewChromeAction("chrome")
	tool.SessionRoot = t.TempDir()
	for i, s := range []string{"old", "shop"} {
		makeFile(t, filepath.Join(tool.SessionRoot, s, "Local State"))
		if err := noteSignIn(filepath.Join(tool.SessionRoot, s), "id.shop.example", time.UnixMilli(int64(i+1))); err != nil {
			t.Fatal(err)
		}
	}
	isolated := actionInput{URL: "https://start.example/", Profile: actionProfileIsolated}
	got := tool.tellSignedIn(`{"text":"Please sign in"}`, isolated, "https://www.shop.example/login")
	if !strings.Contains(got, "session_id=shop.") || !strings.Contains(got, "Please sign in") {
		t.Error(got)
	}
	const answer = `{"text":"x"}`
	if got := tool.tellSignedIn(answer, isolated, "https://other.example/"); got != answer {
		t.Error(got)
	}
	for session, told := range map[string]bool{"shop": false, "old": false, "made-up": true} {
		in := actionInput{URL: "https://shop.example/", Profile: actionProfileSession, SessionID: session}
		if got := tool.tellSignedIn(answer, in, ""); strings.Contains(got, "session_id=shop.") != told {
			t.Error(session, got)
		}
	}
	// A step in a tab that is open names no address.
	in := actionInput{Profile: actionProfileSession, SessionID: "made-up"}
	if got := tool.tellSignedIn(answer, in, "https://www.shop.example/login"); !strings.Contains(got, "session_id=shop.") {
		t.Error(got)
	}
	in = actionInput{URL: "https://shop.example/", Profile: actionProfileUserAttached}
	if got := tool.tellSignedIn(answer, in, ""); got != answer {
		t.Error(got)
	}
}
