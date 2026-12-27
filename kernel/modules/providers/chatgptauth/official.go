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
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/creds"
)

// "Sign in with ChatGPT" as OpenAI offers it to open-source apps that run on the person's
// own computer (developers.openai.com/siwc/token-sharing-open-source). The first sign-in
// registers this install and returns a client id of its own, which every later one uses.
const (
	Issuer       = "https://auth.openai.com"
	Resource     = "https://api.openai.com/v1"
	RedirectURI  = "http://127.0.0.1:1455/auth/callback" // not localhost: OpenAI refuses it
	CallbackAddr = "127.0.0.1:1455"

	registerClientID = "dynamic_agent_client"
	agentName        = "AGEZT"
	planScope        = "chatgpt.tokens.use.direct"
	signInScopes     = "openid profile email offline_access resource.invoke " + planScope

	// appVaultKey holds the registration. It outlives a sign-out.
	appVaultKey = "chatgpt:registration"
)

// official holds the endpoints; tests point them at a server of their own.
var official = struct{ authorize, token, revoke, jwks string }{
	authorize: Issuer + "/api/accounts/authorize",
	token:     Issuer + "/api/accounts/oauth/token",
	revoke:    Issuer + "/api/accounts/oauth/revoke",
	jwks:      Issuer + "/.well-known/jwks.json",
}

// registration is what OpenAI knows this install by.
type registration struct {
	HostID   string `json:"host_id"`
	ClientID string `json:"client_id,omitempty"` // empty until the first sign-in
}

// Attempt is one sign-in that was started. Its secrets never leave the daemon.
type Attempt struct {
	URL   string // the page to open in a browser
	State string

	nonce, verifier, clientID string
}

// Callback is what the browser brought back.
type Callback struct{ Code, ClientID, Issuer string }

// Begin prepares a sign-in. The host id is stored first, so that a sign-in that is given up
// does not make another install of the next one.
func (m *Manager) Begin() (Attempt, error) {
	reg, err := m.registration()
	if err != nil {
		return Attempt{}, err
	}
	verifier, challenge, err := GeneratePKCE()
	if err != nil {
		return Attempt{}, err
	}
	state, err := RandomState()
	if err != nil {
		return Attempt{}, err
	}
	nonce, err := RandomState()
	if err != nil {
		return Attempt{}, err
	}
	q := url.Values{
		"client_id": {reg.ClientID}, "ext_agent_host_id": {reg.HostID},
		"response_type": {"code"}, "redirect_uri": {RedirectURI}, "scope": {signInScopes}, "resource": {Resource},
		"state": {state}, "nonce": {nonce}, "code_challenge": {challenge}, "code_challenge_method": {"S256"},
	}
	if reg.ClientID == "" {
		q.Set("client_id", registerClientID)
		q.Set("agent_name_hint", agentName)
	}
	return Attempt{URL: official.authorize + "?" + q.Encode(), State: state, nonce: nonce, verifier: verifier, clientID: reg.ClientID}, nil
}

// Finish exchanges the code of a sign-in and checks who signed in and what they allowed. It
// stores nothing: the caller decides whether this sign-in is still wanted.
func (m *Manager) Finish(ctx context.Context, a Attempt, cb Callback) (Tokens, error) {
	clientID := a.clientID
	switch {
	case cb.Issuer != "" && cb.Issuer != Issuer:
		return Tokens{}, errors.New("the answer did not come from OpenAI")
	case clientID == "":
		clientID = cb.ClientID
	case cb.ClientID != "" && cb.ClientID != clientID:
		return Tokens{}, errors.New("OpenAI answered for another app than this one")
	}
	if clientID == "" || clientID == registerClientID {
		return Tokens{}, errors.New("OpenAI gave this app no id")
	}
	out, err := postToken(ctx, official.token, url.Values{
		"grant_type": {"authorization_code"}, "client_id": {clientID}, "code": {cb.Code}, "code_verifier": {a.verifier},
		"redirect_uri": {RedirectURI}, "resource": {Resource},
	})
	if err != nil {
		return Tokens{}, err
	}
	if err := checkIDToken(ctx, out.IDToken, clientID, a.nonce, m.clock()); err != nil {
		return Tokens{}, fmt.Errorf("the sign-in could not be verified: %w", err)
	}
	if !slices.Contains(strings.Fields(out.Scope), planScope) {
		return Tokens{}, errors.New("you did not allow AGEZT to use your ChatGPT plan, so there is nothing it could use")
	}
	return Tokens{AccessToken: out.AccessToken, RefreshToken: out.RefreshToken, IDToken: out.IDToken, ClientID: clientID}, nil
}

// registration returns this install's registration, and makes its host id the first time.
func (m *Manager) registration() (registration, error) {
	v := creds.NewStore(m.baseDir)
	if err := v.Load(); err != nil {
		return registration{}, fmt.Errorf("chatgptauth: load vault: %w", err)
	}
	var reg registration
	_ = json.Unmarshal([]byte(v.Get(appVaultKey)), &reg)
	if reg.HostID != "" {
		return reg, nil
	}
	id := make([]byte, 16)
	if _, err := rand.Read(id); err != nil {
		return registration{}, err
	}
	id[6], id[8] = id[6]&0x0f|0x40, id[8]&0x3f|0x80 // a version 4 UUID
	reg.HostID = fmt.Sprintf("urn:uuid:%x-%x-%x-%x-%x", id[:4], id[4:6], id[6:8], id[8:10], id[10:])
	return reg, saveRegistration(v, reg)
}

func saveRegistration(v *creds.Store, reg registration) error {
	blob, err := json.Marshal(reg)
	if err != nil {
		return err
	}
	if err := v.Set(appVaultKey, string(blob)); err != nil {
		return err
	}
	return v.Save()
}

// revoke ends the session at OpenAI. Signing out works without it: a person who is offline
// can still disconnect.
func revoke(ctx context.Context, t Tokens) {
	if t.ClientID == "" || t.RefreshToken == "" {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	form := url.Values{"token": {t.RefreshToken}, "token_type_hint": {"refresh_token"}, "client_id": {t.ClientID}}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, official.revoke, strings.NewReader(form.Encode()))
	if err != nil {
		return
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	if resp, err := httpClientFor(5 * time.Second).Do(req); err == nil {
		_ = resp.Body.Close()
	}
}

// checkIDToken verifies the signature of an ID token with OpenAI's published keys, and that
// it was made for this app and this sign-in.
func checkIDToken(ctx context.Context, token, clientID, nonce string, now time.Time) error {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return errors.New("there is no ID token")
	}
	var head struct {
		Alg string `json:"alg"`
		Kid string `json:"kid"`
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil || json.Unmarshal(raw, &head) != nil || head.Alg != "RS256" {
		return errors.New("the ID token is not signed with RS256")
	}
	sig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return errors.New("the signature cannot be read")
	}
	key, err := publicKey(ctx, head.Kid)
	if err != nil {
		return err
	}
	sum := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	if rsa.VerifyPKCS1v15(key, crypto.SHA256, sum[:], sig) != nil {
		return errors.New("the signature is wrong")
	}
	claims, ok := jwtPayload(token)
	if !ok {
		return errors.New("the ID token cannot be read")
	}
	audience, _ := claims["aud"].([]any)
	if one, ok := claims["aud"].(string); ok {
		audience = []any{one}
	}
	exp, _ := jwtExp(token)
	switch {
	case claims["iss"] != Issuer:
		return errors.New("it was not made by OpenAI")
	case !slices.Contains(audience, any(clientID)):
		return errors.New("it was made for another app")
	case nonce == "" || claims["nonce"] != nonce:
		return errors.New("it belongs to another sign-in")
	case !exp.After(now.Add(-time.Minute)): // clocks differ a little
		return errors.New("it has expired; check the clock of this computer")
	}
	return nil
}

// publicKey fetches one of the keys OpenAI signs with.
func publicKey(ctx context.Context, kid string) (*rsa.PublicKey, error) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, official.jwks, nil)
	if err != nil {
		return nil, err
	}
	resp, err := httpClientFor(15 * time.Second).Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	var set struct {
		Keys []struct{ Kty, Kid, N, E string }
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&set); err != nil {
		return nil, errors.New("the keys of OpenAI cannot be read")
	}
	for _, k := range set.Keys {
		if k.Kty != "RSA" || k.Kid != kid {
			continue
		}
		n, errN := base64.RawURLEncoding.DecodeString(k.N)
		e, errE := base64.RawURLEncoding.DecodeString(k.E)
		exponent := new(big.Int).SetBytes(e)
		if errN != nil || errE != nil || len(n) < 256 || !exponent.IsInt64() || exponent.Int64() > 1<<31-1 || exponent.Int64() < 3 {
			break
		}
		return &rsa.PublicKey{N: new(big.Int).SetBytes(n), E: int(exponent.Int64())}, nil
	}
	return nil, errors.New("OpenAI does not publish the key it was signed with")
}
