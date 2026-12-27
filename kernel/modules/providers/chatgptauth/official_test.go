// SPDX-License-Identifier: MIT

package chatgptauth

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math/big"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"
)

// fakeOpenAI plays the sign-in service. idToken and scope can be changed by a test.
type fakeOpenAI struct {
	mu      sync.Mutex
	key     *rsa.PrivateKey
	forms   []url.Values // what the token endpoint was sent
	revoked []url.Values
	live    string // the refresh token that works; each one works once
	scope   string
	claims  map[string]any
	keyID   string
	refuse  string
	slow    chan struct{}
}

func newFakeOpenAI(t *testing.T) *fakeOpenAI {
	t.Helper()
	withLoopbackClient(t)
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	f := &fakeOpenAI{key: key, scope: signInScopes, keyID: "k1", live: "rt-0"}
	mux := http.NewServeMux()
	mux.HandleFunc("/token", f.token)
	mux.HandleFunc("/revoke", func(_ http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		f.mu.Lock()
		defer f.mu.Unlock()
		f.revoked = append(f.revoked, r.Form)
	})
	mux.HandleFunc("/jwks", func(w http.ResponseWriter, _ *http.Request) {
		b64 := base64.RawURLEncoding.EncodeToString
		fmt.Fprintf(w, `{"keys":[{"kty":"RSA","kid":"k1","n":%q,"e":%q}]}`, b64(key.N.Bytes()), b64(big.NewInt(int64(key.E)).Bytes()))
	})
	srv := httptest.NewServer(mux)
	before := official
	official.token, official.revoke, official.jwks = srv.URL+"/token", srv.URL+"/revoke", srv.URL+"/jwks"
	t.Cleanup(func() { official = before; srv.Close() })
	return f
}

func (f *fakeOpenAI) token(w http.ResponseWriter, r *http.Request) {
	_ = r.ParseForm()
	f.mu.Lock()
	defer f.mu.Unlock()
	f.forms = append(f.forms, r.Form)
	if f.slow != nil {
		close(f.slow)
		<-r.Context().Done()
		return
	}
	if f.refuse != "" || (r.Form.Get("grant_type") == "refresh_token" && r.Form.Get("refresh_token") != f.live) {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"error":{"message":"used up","code":"refresh_token_reused"}}`))
		return
	}
	f.live = fmt.Sprintf("rt-%d", len(f.forms))
	access := makeJWT(map[string]any{"exp": time.Now().Add(time.Hour).Unix(), "n": len(f.forms)})
	_ = json.NewEncoder(w).Encode(map[string]any{"access_token": access, "refresh_token": f.live, "id_token": f.idToken(), "scope": f.scope})
}

func (f *fakeOpenAI) idToken() string {
	part := func(v any) string { raw, _ := json.Marshal(v); return base64.RawURLEncoding.EncodeToString(raw) }
	text := part(map[string]string{"alg": "RS256", "kid": f.keyID}) + "." + part(f.claims)
	sum := sha256.Sum256([]byte(text))
	sig, _ := rsa.SignPKCS1v15(rand.Reader, f.key, crypto.SHA256, sum[:])
	return text + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func good(a Attempt) map[string]any {
	return map[string]any{"iss": Issuer, "aud": "oaiapp_1", "nonce": a.nonce, "exp": time.Now().Add(time.Hour).Unix(), "email": "owner@example.com"}
}

func TestTheFirstSignInRegistersThisInstallAndLaterOnesUseItsID(t *testing.T) {
	f, m := newFakeOpenAI(t), newTestManager(t)
	first, err := m.Begin()
	if err != nil {
		t.Fatal(err)
	}
	u, _ := url.Parse(first.URL)
	q := u.Query()
	for name, want := range map[string]string{
		"client_id": "dynamic_agent_client", "agent_name_hint": "AGEZT", "redirect_uri": "http://127.0.0.1:1455/auth/callback",
		"resource": Resource, "scope": signInScopes, "response_type": "code", "code_challenge_method": "S256", "state": first.State,
	} {
		if q.Get(name) != want {
			t.Errorf("%s = %q, want %q", name, q.Get(name), want)
		}
	}
	host := q.Get("ext_agent_host_id")
	if !strings.HasPrefix(host, "urn:uuid:") || q.Get("nonce") == "" || q.Get("nonce") == q.Get("state") || strings.Contains(first.URL, first.verifier) {
		t.Errorf("authorize address: %s", first.URL)
	}

	f.claims = good(first)
	toks, err := m.Finish(t.Context(), first, Callback{Code: "c", ClientID: "oaiapp_1", Issuer: Issuer})
	if err != nil {
		t.Fatal(err)
	}
	if m.HasTokens() {
		t.Error("Finish stored the tokens: a sign-in that was given up meanwhile would count")
	}
	form := f.forms[0]
	if form.Get("client_id") != "oaiapp_1" || form.Get("code_verifier") != first.verifier || form.Get("resource") != Resource || form.Get("redirect_uri") != RedirectURI {
		t.Errorf("exchange: %v", form)
	}
	if err := m.StoreTokens(toks); err != nil {
		t.Fatal(err)
	}
	if email, _ := m.Account(); email != "owner@example.com" || !m.Official() {
		t.Errorf("signed in as %q, official %v", email, m.Official())
	}

	// Signing out ends the session at OpenAI, and the next sign-in is the same app again.
	if err := m.Logout(); err != nil {
		t.Fatal(err)
	}
	if len(f.revoked) != 1 || f.revoked[0].Get("token") != toks.RefreshToken || f.revoked[0].Get("client_id") != "oaiapp_1" {
		t.Errorf("revoked: %v", f.revoked)
	}
	again, err := NewManager(m.baseDir).Begin()
	if err != nil {
		t.Fatal(err)
	}
	u, _ = url.Parse(again.URL)
	if q := u.Query(); q.Get("client_id") != "oaiapp_1" || q.Has("agent_name_hint") || q.Get("ext_agent_host_id") != host {
		t.Errorf("second sign-in: %s", again.URL)
	}
	if _, err := m.Finish(t.Context(), again, Callback{Code: "c", ClientID: "oaiapp_other"}); err == nil {
		t.Error("another app's sign-in was taken")
	}
}

func TestASignInThatCannotBeTrustedIsRefused(t *testing.T) {
	for name, change := range map[string]func(*fakeOpenAI, Attempt){
		"another issuer":     func(f *fakeOpenAI, _ Attempt) { f.claims["iss"] = "https://evil.example" },
		"another app":        func(f *fakeOpenAI, _ Attempt) { f.claims["aud"] = "oaiapp_2" },
		"another sign-in":    func(f *fakeOpenAI, _ Attempt) { f.claims["nonce"] = "x" },
		"expired":            func(f *fakeOpenAI, _ Attempt) { f.claims["exp"] = time.Now().Add(-time.Hour).Unix() },
		"unknown key":        func(f *fakeOpenAI, _ Attempt) { f.keyID = "k2" },
		"forged":             func(f *fakeOpenAI, _ Attempt) { f.key, _ = rsa.GenerateKey(rand.Reader, 2048) },
		"plan not allowed":   func(f *fakeOpenAI, _ Attempt) { f.scope = "openid profile email" },
		"refused by OpenAI":  func(f *fakeOpenAI, _ Attempt) { f.refuse = "yes" },
		"no change, trusted": func(*fakeOpenAI, Attempt) {},
	} {
		t.Run(name, func(t *testing.T) {
			f, m := newFakeOpenAI(t), newTestManager(t)
			a, err := m.Begin()
			if err != nil {
				t.Fatal(err)
			}
			f.claims = good(a)
			change(f, a)
			toks, err := m.Finish(t.Context(), a, Callback{Code: "c", ClientID: "oaiapp_1"})
			if trusted := name == "no change, trusted"; trusted != (err == nil) || trusted != (toks != Tokens{}) {
				t.Errorf("%+v, %v", toks, err)
			}
		})
	}
	m := newTestManager(t)
	a, _ := m.Begin()
	if _, err := m.Finish(t.Context(), a, Callback{Code: "c", ClientID: "oaiapp_1", Issuer: "https://evil.example"}); err == nil {
		t.Error("a redirect that names another issuer was taken")
	}
	if _, err := m.Finish(t.Context(), a, Callback{Code: "c"}); err == nil {
		t.Error("a sign-in without a client id was taken")
	}
}

// A refresh token works once. The daemon has several managers over one vault, and each of
// them must go on with what another one got.
func TestManagersOfOneVaultDoNotUseARefreshTokenTwice(t *testing.T) {
	f, a := newFakeOpenAI(t), newTestManager(t)
	old := makeJWT(map[string]any{"exp": time.Now().Add(-time.Hour).Unix()})
	if err := a.StoreTokens(Tokens{AccessToken: old, RefreshToken: "rt-0", ClientID: "oaiapp_1"}); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	got := make([]string, 4)
	for i := range got {
		m := NewManager(a.baseDir)
		if !m.HasTokens() { // it has read the old ones
			t.Fatal("no tokens")
		}
		wg.Go(func() {
			access, _, err := m.Token(context.Background())
			if err != nil {
				t.Error(err)
			}
			got[i] = access
		})
	}
	wg.Wait()
	if len(f.forms) != 1 || got[0] == old || got[0] != got[1] || got[1] != got[2] || got[2] != got[3] {
		t.Errorf("%d refreshes, tokens %q", len(f.forms), got)
	}
	if form := f.forms[0]; form.Get("client_id") != "oaiapp_1" || form.Get("resource") != Resource || form.Has("scope") {
		t.Errorf("refresh: %v", form)
	}

	// Who signed out must not be signed in again by a manager that still had the tokens.
	late := NewManager(a.baseDir)
	_ = late.HasTokens()
	if err := a.Logout(); err != nil {
		t.Fatal(err)
	}
	if _, _, err := late.ForceRefresh(context.Background()); err == nil || NewManager(a.baseDir).HasTokens() {
		t.Errorf("signed in again after a sign-out: %v", err)
	}
}

func TestAnExpiredSessionThatCannotBeRefreshedIsSaid(t *testing.T) {
	f, m := newFakeOpenAI(t), newTestManager(t)
	f.refuse = "yes"
	expired := makeJWT(map[string]any{"exp": time.Now().Add(-time.Hour).Unix()})
	soon := makeJWT(map[string]any{"exp": time.Now().Add(time.Minute).Unix()})
	for access, works := range map[string]bool{expired: false, soon: true} {
		if err := m.StoreTokens(Tokens{AccessToken: access, RefreshToken: "rt", ClientID: "oaiapp_1"}); err != nil {
			t.Fatal(err)
		}
		if got, _, err := m.Token(t.Context()); works != (err == nil) || (works && got != access) {
			t.Errorf("works %v: %q, %v", works, got, err)
		}
	}
}

func TestFinishEndsWithItsContext(t *testing.T) {
	f, m := newFakeOpenAI(t), newTestManager(t)
	f.slow = make(chan struct{})
	a, err := m.Begin()
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan error, 1)
	go func() { _, err := m.Finish(ctx, a, Callback{Code: "c", ClientID: "oaiapp_1"}); done <- err }()
	<-f.slow
	cancel()
	select {
	case err := <-done:
		if err == nil {
			t.Error("a cancelled sign-in succeeded")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("the exchange went on after its context ended")
	}
}
