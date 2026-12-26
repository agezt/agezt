// SPDX-License-Identifier: MIT

package executionprofile

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/creds"
	"github.com/agezt/agezt/kernel/warden"
)

// TestPrepareSecretFileMounts_RejectsSymlinkRoot verifies F16: a symlink at
// <workDir>/.agezt-secrets is rejected before writing any vault secret.
func TestPrepareSecretFileMounts_RejectsSymlinkRoot(t *testing.T) {
	baseDir := t.TempDir()
	workDir := t.TempDir()
	outsideDir := t.TempDir()

	vault := creds.NewStore(baseDir)
	if err := vault.Load(); err != nil {
		t.Fatal(err)
	}
	if err := vault.Set("OPENAI_API_KEY", "sk-secret"); err != nil {
		t.Fatal(err)
	}
	if err := vault.Save(); err != nil {
		t.Fatal(err)
	}
	t.Setenv(SecretFilesLocal, "OPENAI_API_KEY:openai.key")

	if err := os.Symlink(outsideDir, filepath.Join(workDir, secretFilesDir)); err != nil {
		t.Skipf("os.Symlink unavailable: %v", err)
	}
	if _, cleanup, _, err := PrepareSecretFileMounts(baseDir, IDLocal, workDir); err == nil {
		cleanup()
		t.Fatal("expected symlink secret file root to be rejected")
	}
	if _, err := os.Stat(filepath.Join(outsideDir, "openai.key")); !os.IsNotExist(err) {
		t.Fatalf("secret file leaked outside workDir: %v", err)
	}
}

// TestEnvAndSecretFiles_FailClosedForNonWardenProfiles verifies F17: remote,
// cloud, unknown, and empty profiles never inherit warden-tier secrets.
func TestEnvAndSecretFiles_FailClosedForNonWardenProfiles(t *testing.T) {
	baseDir := t.TempDir()
	workDir := t.TempDir()
	vault := creds.NewStore(baseDir)
	if err := vault.Load(); err != nil {
		t.Fatal(err)
	}
	if err := vault.Set("OPENAI_API_KEY", "sk-warden-only"); err != nil {
		t.Fatal(err)
	}
	if err := vault.Save(); err != nil {
		t.Fatal(err)
	}
	t.Setenv("OPENAI_API_KEY", "sk-warden-only")
	t.Setenv(SecretEnvWarden, "OPENAI_API_KEY")
	t.Setenv(SecretFilesWarden, "OPENAI_API_KEY:warden.key")

	for _, prof := range []string{IDSSH, IDModal, IDK8s, IDDaytona, IDRemoteAgezt, "container", "bogus", ""} {
		if got := AppendEnvPassthrough([]string{"PATH=/bin"}, prof); strings.Contains(strings.Join(got, "\n"), "sk-warden-only") {
			t.Fatalf("profile %q leaked warden env var: %v", prof, got)
		}
		if _, cleanup, names, err := PrepareSecretFileMounts(baseDir, prof, workDir); err != nil || len(names) != 0 {
			cleanup()
			t.Fatalf("profile %q leaked warden secret files: names=%v err=%v", prof, names, err)
		}
	}
	if got := ProfileIDForWardenProfile(warden.Profile("")); got != "" {
		t.Fatalf("ProfileIDForWardenProfile(\"\") = %q, want empty", got)
	}
}

// TestShellCommandArgv_GuardsWorkDirCD verifies F18: ShellCommandArgv aborts
// before running subsequent ';', '\n', or '||' statements if cd fails.
func TestShellCommandArgv_GuardsWorkDirCD(t *testing.T) {
	k8s := K8sConfig{Enabled: true, Pod: "p", WorkDir: "/missing"}
	modal := ModalConfig{Enabled: true, WorkDir: "/missing"}
	ssh := SSHConfig{Enabled: true, Target: "h", WorkDir: "/missing"}

	want := "cd '/missing' || exit $?\necho a; echo b"
	if argv := k8s.ShellCommandArgv("echo a; echo b"); argv[len(argv)-1] != want {
		t.Fatalf("k8s script = %q, want %q", argv[len(argv)-1], want)
	}
	if argv := modal.ShellCommandArgv("echo a; echo b"); argv[len(argv)-2] != want {
		t.Fatalf("modal script = %q, want %q", argv[len(argv)-2], want)
	}
	if argv := ssh.ShellCommandArgv("echo a; echo b"); !strings.Contains(argv[len(argv)-1], "|| exit $?") {
		t.Fatalf("ssh script = %q, missing || exit $?", argv[len(argv)-1])
	}
	if argv := k8s.ShellCommandArgv("  "); argv[len(argv)-1] != "cd '/missing' || exit $?" {
		t.Fatalf("k8s empty script = %q", argv[len(argv)-1])
	}
}
