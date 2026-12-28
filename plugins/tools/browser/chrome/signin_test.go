// SPDX-License-Identifier: MIT

package chrome

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/netguard"
)

// signInSite is a site on which the "person" is a script: it signs in and closes the
// window. automated is what the site can see of who drives the browser.
func signInSite(t *testing.T) (base string, automated, opened *atomic.Value) {
	t.Helper()
	automated, opened = &atomic.Value{}, &atomic.Value{}
	mux := http.NewServeMux()
	mux.HandleFunc("/login", func(w http.ResponseWriter, _ *http.Request) {
		opened.Store(true)
		_, _ = w.Write([]byte(`<!doctype html><title>Log in</title><script>
			fetch("/session?automated=" + navigator.webdriver, {method: "POST"}).then(() => setTimeout(() => window.close(), 300))
		</script>`))
	})
	mux.HandleFunc("/open", func(w http.ResponseWriter, _ *http.Request) {
		opened.Store(true)
		_, _ = w.Write([]byte("<!doctype html><title>Log in</title>"))
	})
	mux.HandleFunc("/session", func(w http.ResponseWriter, r *http.Request) {
		automated.Store(r.FormValue("automated"))
		http.SetCookie(w, &http.Cookie{Name: "who", Value: "ada", HttpOnly: true}) // ends with the browser
	})
	mux.HandleFunc("/who", func(w http.ResponseWriter, r *http.Request) {
		who := "nobody"
		if c, err := r.Cookie("who"); err == nil {
			who = c.Value
		}
		_, _ = fmt.Fprintf(w, "<!doctype html><title>Who</title>you are %s", who)
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return srv.URL, automated, opened
}

func noScreen() Options {
	return Options{Program: os.Getenv("AGEZT_TEST_BROWSER"), Guard: netguard.New(netguard.AllowLoopback()), window: []string{"--headless=new"}}
}

func TestThePersonSignsIn(t *testing.T) {
	needBrowser(t)
	base, automated, _ := signInSite(t)
	dir := t.TempDir()
	opts := noScreen()
	session := Spec{UserDataDir: dir, Profile: "session", SessionID: "s"}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	for range 2 { // the second time the folder is not new
		if err := SignIn(ctx, base+"/login", dir, opts); err != nil {
			t.Fatal(err)
		}
		if got := automated.Load(); got != "false" {
			t.Errorf("the site sees that a program drives the window: %v", got)
		}
		session.URL = base + "/who"
		for range 2 {
			if got, err := visit(t, session, opts); err != nil || !strings.Contains(got.Text, "you are ada") {
				t.Fatalf("after the sign-in: %+v %v", got, err)
			}
		}
	}
	b, err := os.ReadFile(filepath.Join(dir, "Default", "Preferences"))
	if err != nil {
		t.Fatal(err)
	}
	var prefs struct {
		SavePasswords *bool `json:"credentials_enable_service"`
	}
	if err := json.Unmarshal(b, &prefs); err != nil || prefs.SavePasswords == nil || *prefs.SavePasswords {
		t.Errorf("the browser would save the password: %v %v", prefs.SavePasswords, err)
	}
}

func TestASignInThatNobodyFinishes(t *testing.T) {
	needBrowser(t)
	base, _, opened := signInSite(t)
	dir := t.TempDir()
	opts := noScreen()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go func() {
		for opened.Load() == nil {
			time.Sleep(20 * time.Millisecond)
		}
		cancel()
	}()
	if err := SignIn(ctx, base+"/open", dir, opts); !errors.Is(err, context.Canceled) {
		t.Fatalf("%v", err)
	}
	// The window is gone and the session can be used.
	if got, err := visit(t, Spec{URL: base + "/who", UserDataDir: dir, Profile: "session"}, opts); err != nil || !strings.Contains(got.Text, "you are nobody") {
		t.Errorf("%+v %v", got, err)
	}
}

func TestTheAccountOfTheComputerIsFound(t *testing.T) {
	for content, want := range map[string]bool{`{"account_info":[{"gaia":"1"}]}`: true, `{"account_info":[]}`: false, `{}`: false} {
		dir := t.TempDir()
		if err := os.MkdirAll(filepath.Join(dir, "Default"), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "Default", "Preferences"), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
		if got, err := ownAccount(dir); err != nil || got != want {
			t.Errorf("%s: %v %v", content, got, err)
		}
	}
}
