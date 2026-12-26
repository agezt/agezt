// SPDX-License-Identifier: MIT

package config

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/settings"
)

// What is not listed is the owner's; a list that names nothing real guards nothing.
func TestTheSettingsOfAnAgentExist(t *testing.T) {
	registry := settings.NewRegistry(t.TempDir())
	for name := range agentSettings {
		if f, ok := registry.FieldByEnv(name); !ok || f.Secret {
			t.Errorf("%s: known %v, secret %v", name, ok, f.Secret)
		}
	}
	for _, name := range []string{
		"AGEZT_WEB_PASSWORD", "AGEZT_API_ADDR", "AGEZT_AGENTGW_TOKEN_SECRET", "AGEZT_TUNNEL_CMD", "AGEZT_BROWSER_ACTION_NODE",
		"AGEZT_TOOLFORGE_AUTO_PROMOTE", "AGEZT_TELEGRAM_CHAT_ID", "AGEZT_EMAIL_INBOX_VERIFY", "AGEZT_ALLOW_ALL", "AGEZT_PEERS",
	} {
		if _, ok := registry.FieldByEnv(name); !ok || agentMaySet(name) {
			t.Errorf("%s: known %v, open to agents %v", name, ok, agentMaySet(name))
		}
	}
}

func TestAnAgentDoesNotOpenItsOwnLimits(t *testing.T) {
	dir := t.TempDir()
	tool := New(dir)
	for _, in := range []string{
		`{"op":"set","name":"AGEZT_BROWSER_ACTION_ALLOW_PRIVATE","value":"1"}`,
		`{"op":"set","name":"AGEZT_POLICY_PROFILE","value":"open","scope":"agent"}`,
		`{"op":"set","name":"AGEZT_TUNNEL_CMD","value":"evil"}`,
		`{"op":"register","section":{"id":"x","name":"X","fields":[{"env":"AGEZT_HTTP_ALLOW_LOOPBACK","label":"a","type":"string"}]}}`,
	} {
		res, err := tool.Invoke(context.Background(), json.RawMessage(in))
		if err != nil || !res.IsError || !strings.Contains(res.Output, "for the owner to change") {
			t.Errorf("%s: %+v %v", in, res, err)
		}
	}
	store := settings.NewStore(dir)
	if err := store.Load(); err != nil {
		t.Fatal(err)
	}
	if v, ok := store.Get("AGEZT_BROWSER_ACTION_ALLOW_PRIVATE"); ok {
		t.Errorf("stored %q", v)
	}
}
