// SPDX-License-Identifier: MIT

package sandbox

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestFile_RejectsCrossProjectSymlinkAndTruncatesOnRead(t *testing.T) {
	root := t.TempDir()
	alpha := filepath.Join(root, "alpha")
	beta := filepath.Join(root, "beta")
	if err := os.MkdirAll(alpha, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(beta, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(beta, "secret.txt"), []byte("beta-secret"), 0o644); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(alpha, "link.txt")
	if err := os.Symlink(filepath.Join("..", "beta", "secret.txt"), link); err == nil {
		svc := New(root + string(filepath.Separator))
		if _, err := svc.File(context.Background(), FileRequest{
			Project: json.RawMessage(`"alpha"`),
			File:    json.RawMessage(`"link.txt"`),
		}); err == nil {
			t.Fatal("expected cross-project symlink escape to be rejected")
		}
	}
	big := make([]byte, MaxFileBytes+1024)
	if err := os.WriteFile(filepath.Join(alpha, "big.bin"), big, 0o644); err != nil {
		t.Fatal(err)
	}
	svc := New(root + string(filepath.Separator))
	out, err := svc.File(context.Background(), FileRequest{
		Project: json.RawMessage(`"alpha"`),
		File:    json.RawMessage(`"big.bin"`),
	})
	if err != nil {
		t.Fatalf("valid in-project read with trailing slash failed: %v", err)
	}
	if !out.Truncated || len(out.Content) != MaxFileBytes {
		t.Fatalf("Truncated=%v len=%d, want (true, %d)", out.Truncated, len(out.Content), MaxFileBytes)
	}
}
