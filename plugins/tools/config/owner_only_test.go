// SPDX-License-Identifier: MIT

package config

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/settings"
)

func TestOwnerOnly(t *testing.T) {
	for name, want := range map[string]bool{
		"AGEZT_ALLOW_ALL": true, "AGEZT_POLICY_PROFILE": true, "AGEZT_BROWSER_ACTION_ALLOW_LOOPBACK": true,
		"AGEZT_TELEGRAM_APPROVERS#work": true, "AGEZT_HTTP_ALLOWED_HOSTS": true, "AGEZT_DAILY_CEILING": true,
		"AGEZT_EDICT_DENY": true, "AGEZT_EXEC_SECRET_ENV_WARDEN": true, "agezt_allow_all": true,
		"AGEZT_MODEL": false, "AGEZT_PROVIDER": false, "AGEZT_TIMEZONE": false, "AGEZT_X_WEATHER_API_KEY": false,
	} {
		if ownerOnly(name) != want {
			t.Errorf("%s: %v", name, !want)
		}
	}
}

func TestAnAgentDoesNotOpenItsOwnLimits(t *testing.T) {
	dir := t.TempDir()
	tool := New(dir)
	for _, in := range []string{
		`{"op":"set","name":"AGEZT_BROWSER_ACTION_ALLOW_PRIVATE","value":"1"}`,
		`{"op":"set","name":"AGEZT_POLICY_PROFILE","value":"open","scope":"agent"}`,
		`{"op":"register","section":{"id":"x","name":"X","fields":[{"env":"AGEZT_HTTP_ALLOW_LOOPBACK","label":"a","type":"string"}]}}`,
	} {
		res, err := tool.Invoke(context.Background(), json.RawMessage(in))
		if err != nil || !res.IsError || !strings.Contains(res.Output, "only the owner") {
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
