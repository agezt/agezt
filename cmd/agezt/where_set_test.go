// SPDX-License-Identifier: MIT

package main

import (
	"errors"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/creds"
	"github.com/agezt/agezt/kernel/settings"
)

func TestSayWhereASettingIsCorrected(t *testing.T) {
	dir := t.TempDir()
	config := settings.NewStore(dir)
	config.Set("AGEZT_MAX_ITER", "-5")
	if err := config.Save(); err != nil {
		t.Fatal(err)
	}
	vault := creds.NewStore(dir)
	if err := vault.Set("AGEZT_PEERS", "x"); err != nil {
		t.Fatal(err)
	}
	if err := vault.Save(); err != nil {
		t.Fatal(err)
	}
	for text, want := range map[string]string{
		"AGEZT_MAX_ITER: want a positive integer": "config.json",
		"tool remote_run: AGEZT_PEERS: bad":       "provider creds rm AGEZT_PEERS",
		"AGEZT_RUN_TIMEOUT: bad":                  "environment",
		"no such file":                            "",
	} {
		var out strings.Builder
		sayWhereSet(&out, dir, errors.New(text))
		if got := out.String(); want == "" && got != "" || !strings.Contains(got, want) {
			t.Errorf("%q: %q, want %q", text, got, want)
		}
	}
}
