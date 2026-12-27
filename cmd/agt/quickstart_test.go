// SPDX-License-Identifier: MIT

package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/creds"
	"github.com/agezt/agezt/kernel/modules/providers/catalog"
	"github.com/agezt/agezt/kernel/settings"
)

func TestCmdQuickstart_Help(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdQuickstart([]string{"--help"}, &out, &errOut); code != 0 {
		t.Fatalf("exit=%d want 0", code)
	}
	if !strings.Contains(out.String(), "quickstart") {
		t.Errorf("help missing usage; got %q", out.String())
	}
}

func TestCmdQuickstart_RejectsArgs(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdQuickstart([]string{"extra"}, &out, &errOut); code != 2 {
		t.Errorf("positional arg should be exit 2, got %d", code)
	}
}

func TestKeyedConfigured(t *testing.T) {
	cat := &catalog.Catalog{Providers: map[string]*catalog.Provider{
		"openai":       {ID: "openai", NPM: "@ai-sdk/openai", Env: []string{"OPENAI_API_KEY"}},
		"minimax":      {ID: "minimax", NPM: "@ai-sdk/anthropic", Env: []string{"MINIMAX_API_KEY"}},
		"ollama-local": {ID: "ollama-local", NPM: "@ai-sdk/ollama"}, // keyless → excluded
	}}
	store := creds.NewStore(t.TempDir())
	_ = store.Set("OPENAI_API_KEY", "sk-x")

	got := keyedConfigured(cat, store.Lookup)
	if len(got) != 1 || got[0] != "openai" {
		t.Errorf("keyedConfigured = %v want [openai] (keyless + unkeyed excluded)", got)
	}
}

func TestReadLine(t *testing.T) {
	if got := readLine(strings.NewReader("minimax-coding-plan\n")); got != "minimax-coding-plan" {
		t.Errorf("readLine = %q", got)
	}
	if got := readLine(strings.NewReader("trimmed\r\n")); got != "trimmed" {
		t.Errorf("readLine CRLF = %q", got)
	}
}

// setupBot is a Bot API that knows one token and plays scripted messages.
func setupBot(t *testing.T, token string, script func(sent map[string]any) []string) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		method, ok := strings.CutPrefix(r.URL.Path, "/bot"+token+"/")
		if !ok {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		var in map[string]any
		_ = json.NewDecoder(r.Body).Decode(&in)
		in["method"] = method
		result := "true"
		if method == "getMe" {
			result = `{"username":"my_bot"}`
		}
		if method == "getUpdates" {
			result = "[" + strings.Join(script(in), ",") + "]"
		}
		fmt.Fprintf(w, `{"ok":true,"result":%s}`, result)
	}))
	t.Cleanup(srv.Close)
	return srv
}

func seedQuickstart(t *testing.T, input string) (home string) {
	t.Helper()
	home = t.TempDir()
	for _, kv := range [][2]string{{"HOME", home}, {"PROVIDER", ""}, {"MODEL", ""}, {"POLICY_PROFILE", ""}, {"TELEGRAM_TOKEN", ""}, {"TELEGRAM_CHAT_ID", ""}, {"TELEGRAM_API_BASE", ""}, {"VAULT_AUTOENCRYPT", "off"}} {
		t.Setenv("AGEZT_"+kv[0], kv[1])
	}
	t.Setenv("ACME_KEY", "")
	if _, err := catalog.NewStore(filepath.Join(home, "catalog")).UpsertCustomProvider(&catalog.Provider{
		ID: "acme", Name: "Acme", NPM: "@ai-sdk/openai-compatible", API: "http://127.0.0.1:9/v1", Env: []string{"ACME_KEY"},
		Models: map[string]*catalog.Model{
			"aaa-old":  {ID: "aaa-old", ToolCall: true, Release: "2024-01-01"},
			"big-new":  {ID: "big-new", ToolCall: true, Release: "2026-10-01"},
			"embedder": {ID: "embedder", Release: "2026-11-01"},
		},
	}); err != nil {
		t.Fatal(err)
	}
	old := stdin
	r := bufio.NewReader(strings.NewReader(input))
	stdin = func() io.Reader { return r }
	t.Cleanup(func() { stdin = old })
	return home
}

func loadSaved(t *testing.T, home string) (*settings.Store, *creds.Store) {
	t.Helper()
	s, v := settings.NewStore(home), creds.NewStore(home)
	if err := errors.Join(s.Load(), v.Load()); err != nil {
		t.Fatal(err)
	}
	return s, v
}

func TestQuickstartSavesEverythingTheDaemonNeeds(t *testing.T) {
	home := seedQuickstart(t, "acme\nkey-1\n1\nBOT:TOKEN\n")
	var out, errOut bytes.Buffer
	acked := false
	srv := setupBot(t, "BOT:TOKEN", func(in map[string]any) []string {
		if in["offset"].(float64) > 0 {
			acked = true
			return nil
		}
		_, rest, _ := strings.Cut(out.String(), "?start=")
		code := rest[:8]
		msg := func(id, from, chat int, kind, text string) string {
			return fmt.Sprintf(`{"update_id":%d,"message":{"text":%q,"from":{"id":%d},"chat":{"id":%d,"type":%q}}}`, id, text, from, chat, kind)
		}
		return []string{
			msg(1, 13, 13, "private", "hello"),           // a stranger found the bot
			msg(2, 13, 13, "private", "/start 00000000"), // and guesses
			msg(3, 42, -5, "group", code),                // the owner, but in a group
			msg(4, 42, 42, "private", "/start "+code),
		}
	})
	t.Setenv("AGEZT_TELEGRAM_API_BASE", srv.URL)
	if code := cmdQuickstart(nil, &out, &errOut); code != 0 {
		t.Fatalf("exit %d\n%s\n%s", code, out.String(), errOut.String())
	}
	s, v := loadSaved(t, home)
	for name, want := range map[string]string{
		"AGEZT_PROVIDER": "acme", "AGEZT_MODEL": "big-new",
		"AGEZT_TELEGRAM_CHAT_ID": "42", "AGEZT_POLICY_PROFILE": "guarded",
	} {
		if got, _ := s.Get(name); got != want {
			t.Errorf("%s = %q, want %q", name, got, want)
		}
	}
	if v.Get("AGEZT_TELEGRAM_TOKEN") != "BOT:TOKEN" {
		t.Error("the bot token must be in the vault")
	}
	if raw, _ := os.ReadFile(filepath.Join(home, "config.json")); strings.Contains(string(raw), "BOT:TOKEN") {
		t.Error("the bot token leaked into the plain settings file")
	}
	if !acked {
		t.Error("the code message was left for the daemon to answer")
	}
	if text := out.String(); strings.Contains(text, "embedder") || strings.Contains(text, "AGEZT_PROVIDER=") {
		t.Errorf("wizard text:\n%s", text)
	}
}

// Without Telegram, and in a home a daemon already used, only the brain is set.
func TestQuickstartLeavesAnExistingHomesPolicyAlone(t *testing.T) {
	home := seedQuickstart(t, "acme\nkey-1\naaa-old\n\n")
	if err := os.MkdirAll(filepath.Join(home, "journal"), 0o700); err != nil {
		t.Fatal(err)
	}
	var out, errOut bytes.Buffer
	if code := cmdQuickstart(nil, &out, &errOut); code != 0 {
		t.Fatalf("exit %d\n%s", code, errOut.String())
	}
	s, v := loadSaved(t, home)
	if got, _ := s.Get("AGEZT_MODEL"); got != "aaa-old" {
		t.Errorf("model = %q", got)
	}
	if _, set := s.Get("AGEZT_POLICY_PROFILE"); set || v.Get("AGEZT_TELEGRAM_TOKEN") != "" {
		t.Error("an existing home's policy or channels were changed")
	}
	if strings.Contains(out.String(), "will ask before") {
		t.Error("the wizard promised a profile that is not on")
	}
}

func TestQuickstartHasNoDefaultModel(t *testing.T) {
	home := seedQuickstart(t, "acme\nkey-1\n\nnope\n99\n")
	var out, errOut bytes.Buffer
	if code := cmdQuickstart(nil, &out, &errOut); code != 2 {
		t.Fatalf("exit %d, want 2", code)
	}
	s, _ := loadSaved(t, home)
	if got, set := s.Get("AGEZT_PROVIDER"); set {
		t.Errorf("a half-finished setup was saved: provider %q", got)
	}
}

func TestTelegramSetupErrorsNeverShowTheToken(t *testing.T) {
	for _, base := range []string{"http://127.0.0.1:1", setupBot(t, "OTHER", nil).URL} {
		var out bytes.Buffer
		if _, _, ok := connectTelegram(base, func(string) string { return "BOT:SECRET" }, &out); ok {
			t.Error("a dead or unknown bot was accepted")
		}
		if strings.Contains(out.String(), "SECRET") || !strings.Contains(out.String(), "not set up") {
			t.Errorf("message: %s", out.String())
		}
	}
}

// A fresh catalog does not know the models on this computer: quickstart has to ask
// Ollama. A typo before it is answered, not the end.
func TestQuickstartFindsLocalModelsAndSurvivesATypo(t *testing.T) {
	ollama := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"models":[{"name":"toy:1b","model":"toy:1b"}]}`))
	}))
	defer ollama.Close()
	home := seedQuickstart(t, "acmee\nollama-local\ntoy:1b\n\n")
	t.Setenv("AGEZT_OLLAMA_ENDPOINT", ollama.URL)
	var out, errOut bytes.Buffer
	if code := cmdQuickstart(nil, &out, &errOut); code != 0 {
		t.Fatalf("exit %d\n%s%s", code, out.String(), errOut.String())
	}
	saved, _ := loadSaved(t, home)
	if p, _ := saved.Get("AGEZT_PROVIDER"); p != "ollama-local" {
		t.Errorf("provider %q", p)
	}
	if m, _ := saved.Get("AGEZT_MODEL"); m != "toy:1b" {
		t.Errorf("model %q", m)
	}
	cat, err := catalog.NewStore(filepath.Join(home, "catalog")).Load()
	if err != nil || cat.Providers["ollama-local"] == nil {
		t.Errorf("the daemon would not find the local models: %v", err)
	}
	if !strings.Contains(out.String(), `There is no provider "acmee"`) {
		t.Errorf("the typo was not answered:\n%s", out.String())
	}
}

func TestQuickstartSaysWhatToDoWithoutOllama(t *testing.T) {
	seedQuickstart(t, "ollama-local\n\n")
	t.Setenv("AGEZT_OLLAMA_ENDPOINT", "http://127.0.0.1:9")
	var out, errOut bytes.Buffer
	if code := cmdQuickstart(nil, &out, &errOut); code != 2 || !strings.Contains(out.String(), "https://ollama.com") {
		t.Fatalf("exit %d\n%s%s", code, out.String(), errOut.String())
	}
}

// A ChatGPT plan has no key to paste, and nobody must be asked for one.
func TestQuickstartSendsAChatGPTPlanToTheSignIn(t *testing.T) {
	seedQuickstart(t, "chatgpt\n\n")
	var out, errOut bytes.Buffer
	if code := cmdQuickstart(nil, &out, &errOut); code != 2 || !strings.Contains(out.String(), "agt provider chatgpt login") {
		t.Fatalf("exit %d\n%s%s", code, out.String(), errOut.String())
	}
}
