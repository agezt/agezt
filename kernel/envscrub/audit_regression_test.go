// SPDX-License-Identifier: MIT

package envscrub

import "testing"

func TestIsSecretName_CatchesPassphraseAndPass(t *testing.T) {
	for _, name := range []string{"VAULT_PASSPHRASE", "PGPASS", "SMTP_PASS", "PASS"} {
		if !IsSecretName(name) {
			t.Errorf("IsSecretName(%q) = false, want true", name)
		}
	}
	for _, ok := range []string{"PATH", "HOME", "COMPASS_DIR"} {
		if IsSecretName(ok) {
			t.Errorf("IsSecretName(%q) = true, want false", ok)
		}
	}
}
