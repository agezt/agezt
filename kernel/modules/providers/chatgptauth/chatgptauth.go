// SPDX-License-Identifier: MIT

package chatgptauth

// Provenance: Package chatgptauth: ChatGPT OAuth manager — Tokens + Manager types +
//             NewManager + clock + ensureLoaded + persist + HasTokens + Token +
//             ForceRefresh + needsRefreshLocked + refreshLocked + StoreTokens +
//             Account + Logout. The OAuth flow + PKCE helpers + Codex CLI importer
//             moved to chatgptauth_helpers.go. Day-211 god-file split. Public API
//             unchanged.

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"
	"time"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/creds"
	"github.com/agezt/agezt/kernel/netguard"
	"net/http"
	"net/url"
)

// The Codex CLI's public client. Only a login that was imported from the Codex CLI, or made
// before AGEZT had a registration of its own (official.go), is refreshed with it.
const (
	ClientID = "app_EMoamEEZ73f0CkXaXp7hrann"
	TokenEP  = Issuer + "/oauth/token"
	Scopes   = "openid profile email offline_access api.connectors.read api.connectors.invoke"

	// VaultKey is the single vault secret holding the JSON token blob.
	VaultKey = brand.EnvPrefix + "CHATGPT_OAUTH"
	// refreshSkew refreshes the access token this long before its JWT exp.
	refreshSkew = 2 * time.Minute
)

// httpClientFor builds the HTTP client for token exchanges. Defaults to an
// SSRF-guarded client (auth.openai.com is public); tests override it to reach an
// httptest server on loopback.
var httpClientFor = func(timeout time.Duration) *http.Client {
	return netguard.New().HTTPClient(timeout)
}

// tokenEP is the token endpoint, overridable in tests.
var tokenEP = TokenEP

// Tokens is the persisted token set (also the shape of ~/.codex/auth.json's
// "tokens" object).
type Tokens struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	IDToken      string `json:"id_token"`
	AccountID    string `json:"account_id"`
	LastRefresh  string `json:"last_refresh,omitempty"`
	// ClientID is this install's own id at OpenAI. Empty means a login of the Codex CLI.
	ClientID string `json:"client_id,omitempty"`
}

// Manager loads/refreshes/persists the ChatGPT tokens, backed by the kernel
// vault at baseDir.
type Manager struct {
	baseDir string
	mu      sync.Mutex
	toks    Tokens
	loaded  bool
	now     func() time.Time // test seam
}

// NewManager returns a Manager backed by the vault at baseDir.
func NewManager(baseDir string) *Manager {
	return &Manager{baseDir: baseDir, now: time.Now}
}

func (m *Manager) clock() time.Time {
	if m.now != nil {
		return m.now()
	}
	return time.Now()
}

// ensureLoaded reads the token blob from the vault once.
func (m *Manager) ensureLoaded() error {
	if m.loaded {
		return nil
	}
	v := creds.NewStore(m.baseDir)
	if err := v.Load(); err != nil {
		return fmt.Errorf("chatgptauth: load vault: %w", err)
	}
	if raw := v.Get(VaultKey); raw != "" {
		_ = json.Unmarshal([]byte(raw), &m.toks)
	}
	m.loaded = true
	return nil
}

// persist writes the current tokens back to the vault.
func (m *Manager) persist() error {
	v := creds.NewStore(m.baseDir)
	if err := v.Load(); err != nil {
		return fmt.Errorf("chatgptauth: load vault: %w", err)
	}
	blob, err := json.Marshal(m.toks)
	if err != nil {
		return err
	}
	if err := v.Set(VaultKey, string(blob)); err != nil {
		return err
	}
	return v.Save()
}

// HasTokens reports whether a usable token set is stored.
func (m *Manager) HasTokens() bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.ensureLoaded() != nil {
		return false
	}
	return m.toks.AccessToken != "" || m.toks.RefreshToken != ""
}

// Token returns a valid access token + account id, refreshing proactively when
// the access token is within refreshSkew of expiry.
func (m *Manager) Token(ctx context.Context) (access, accountID string, err error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.ensureLoaded(); err != nil {
		return "", "", err
	}
	if m.toks.AccessToken == "" && m.toks.RefreshToken == "" {
		return "", "", fmt.Errorf("chatgptauth: not signed in")
	}
	if m.needsRefreshLocked() {
		if err := m.refreshLocked(ctx, m.toks.AccessToken); err != nil {
			// An access token that has not expired yet still works.
			if exp, ok := jwtExp(m.toks.AccessToken); m.toks.AccessToken == "" || (ok && !exp.After(m.clock())) {
				return "", "", err
			}
		}
	}
	return m.toks.AccessToken, m.toks.AccountID, nil
}

// ForceRefresh refreshes regardless of expiry (used on a 401).
func (m *Manager) ForceRefresh(ctx context.Context) (access, accountID string, err error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.ensureLoaded(); err != nil {
		return "", "", err
	}
	if err := m.refreshLocked(ctx, m.toks.AccessToken); err != nil {
		return "", "", err
	}
	return m.toks.AccessToken, m.toks.AccountID, nil
}

func (m *Manager) needsRefreshLocked() bool {
	if m.toks.RefreshToken == "" {
		return false
	}
	if m.toks.AccessToken == "" {
		return true
	}
	exp, ok := jwtExp(m.toks.AccessToken)
	if !ok {
		return false // can't tell; let it ride until a 401 forces a refresh
	}
	return m.clock().Add(refreshSkew).After(exp)
}

// refreshing holds one lock per vault. A refresh token works once, and a daemon has several
// managers over the same vault: without the lock the second one to refresh sends a token
// that is used up, and OpenAI ends the session.
var refreshing sync.Map

func (m *Manager) lockVault() (unlock func()) {
	lock, _ := refreshing.LoadOrStore(m.baseDir, &sync.Mutex{})
	lock.(*sync.Mutex).Lock()
	return lock.(*sync.Mutex).Unlock
}

// refreshLocked exchanges the refresh token for a new access token. used is the access
// token that is no longer good; where another manager has replaced it already, its
// successor is taken from the vault. Caller holds mu.
func (m *Manager) refreshLocked(ctx context.Context, used string) error {
	defer m.lockVault()()
	m.loaded = false
	m.toks = Tokens{}
	if err := m.ensureLoaded(); err != nil {
		return err
	}
	if m.toks.AccessToken != "" && m.toks.AccessToken != used && !m.needsRefreshLocked() {
		return nil
	}
	if m.toks.RefreshToken == "" {
		return fmt.Errorf("chatgptauth: no refresh token")
	}
	endpoint, form := tokenEP, url.Values{"grant_type": {"refresh_token"}, "client_id": {ClientID}, "refresh_token": {m.toks.RefreshToken}, "scope": {Scopes}}
	if m.toks.ClientID != "" {
		endpoint, form = official.token, url.Values{"grant_type": {"refresh_token"}, "client_id": {m.toks.ClientID}, "refresh_token": {m.toks.RefreshToken}, "resource": {Resource}}
	}
	out, err := postToken(ctx, endpoint, form)
	if err != nil {
		return err
	}
	m.toks.AccessToken = out.AccessToken
	if out.RefreshToken != "" {
		m.toks.RefreshToken = out.RefreshToken
	}
	if out.IDToken != "" {
		m.toks.IDToken = out.IDToken
	}
	if id := accountIDFromIDToken(m.toks.IDToken); id != "" {
		m.toks.AccountID = id
	}
	m.toks.LastRefresh = m.clock().UTC().Format(time.RFC3339)
	return m.persist()
}

// StoreTokens persists a freshly-exchanged token set (from the login callback),
// filling AccountID from the id_token when absent.
func (m *Manager) StoreTokens(t Tokens) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	defer m.lockVault()()
	_ = m.ensureLoaded()
	if t.AccountID == "" {
		t.AccountID = accountIDFromIDToken(t.IDToken)
	}
	if t.LastRefresh == "" {
		t.LastRefresh = m.clock().UTC().Format(time.RFC3339)
	}
	m.toks = t
	m.loaded = true
	if err := m.persist(); err != nil || t.ClientID == "" {
		return err
	}
	// Later sign-ins are made with the id that OpenAI gave this install.
	reg, err := m.registration()
	if err != nil {
		return err
	}
	if reg.ClientID == t.ClientID {
		return nil
	}
	reg.ClientID = t.ClientID
	v := creds.NewStore(m.baseDir)
	if err := v.Load(); err != nil {
		return err
	}
	return saveRegistration(v, reg)
}

// Official reports whether the person signed in to AGEZT itself, and not to the Codex CLI.
// It decides which address of OpenAI answers.
func (m *Manager) Official() bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.ensureLoaded() == nil && m.toks.ClientID != ""
}

// Account returns the connected account's email + id for display (best-effort).
func (m *Manager) Account() (email, accountID string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.ensureLoaded() != nil {
		return "", ""
	}
	return jwtEmail(m.toks.IDToken), m.toks.AccountID
}

// Logout ends the session at OpenAI and clears the stored tokens.
func (m *Manager) Logout() error {
	m.mu.Lock()
	defer m.mu.Unlock()
	defer m.lockVault()()
	m.loaded, m.toks = false, Tokens{} // another manager may have refreshed since
	if m.ensureLoaded() == nil {
		revoke(context.Background(), m.toks)
	}
	v := creds.NewStore(m.baseDir)
	if err := v.Load(); err != nil {
		return err
	}
	v.Remove(VaultKey)
	m.toks = Tokens{}
	m.loaded = true
	return v.Save()
}
