// SPDX-License-Identifier: MIT

package browser

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/browserapi"
	"github.com/agezt/agezt/plugins/tools/browser/chrome"
)

func makeFile(t *testing.T, path string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestSessionsAreListedAndEnded(t *testing.T) {
	root, ctx := t.TempDir(), context.Background()
	s := Sessions{Root: root}
	if got, err := (Sessions{Root: filepath.Join(root, "none")}).List(ctx); err != nil || len(got) != 0 {
		t.Errorf("no folder: %v %v", got, err)
	}
	makeFile(t, filepath.Join(root, "old", "Local State"))
	makeFile(t, filepath.Join(root, "shop", "Local State"))
	makeFile(t, filepath.Join(root, "photos", "cat.png")) // the owner's, not a browser's
	then := time.Now().Add(-48 * time.Hour)
	if err := os.Chtimes(filepath.Join(root, "old", "Local State"), then, then); err != nil {
		t.Fatal(err)
	}
	shop := filepath.Join(root, "shop")
	for i, site := range []string{"a.example", "b.example", "a.example"} {
		if err := noteSignIn(shop, site, time.UnixMilli(int64(i+1))); err != nil {
			t.Fatal(err)
		}
	}
	tool := &ActionTool{SessionRoot: root}
	if err := tool.saveTabState("shop", "main", "https://c.example/x?token=s3cret", nil); err != nil {
		t.Fatal(err)
	}
	got, err := s.List(ctx)
	if err != nil || len(got) != 2 || got[0].ID != "shop" || got[1].ID != "old" {
		t.Fatalf("%+v %v", got, err)
	}
	if in := got[0].SignIns; len(in) != 2 || in[0] != (browserapi.SignIn{Site: "a.example", UnixMS: 3}) || in[1].Site != "b.example" {
		t.Errorf("sign-ins %+v", in)
	}
	if p := got[0].Pages; len(p) != 1 || p[0] != "c.example" {
		t.Errorf("pages %v", p)
	}
	if got[1].SignIns == nil || got[1].UsedMS != then.UnixMilli() {
		t.Errorf("old %+v", got[1])
	}

	for _, id := range []string{"photos", "none"} {
		if err := s.End(ctx, id); !errors.Is(err, browserapi.ErrNoSession) {
			t.Errorf("%s: %v", id, err)
		}
	}
	for _, id := range []string{"", "..", "../shop", ".hidden"} {
		if err := s.End(ctx, id); err == nil {
			t.Errorf("%q was ended", id)
		}
	}

	// While a browser has it open, nothing of it goes, also not for an agent.
	done, free := chrome.TryFolder(shop)
	if !free {
		t.Fatal("the folder is taken")
	}
	if got, err := s.List(ctx); err != nil || !got[0].InUse || got[1].InUse {
		t.Errorf("in use: %+v %v", got, err)
	}
	if err := s.End(ctx, "shop"); !errors.Is(err, browserapi.ErrInUse) {
		t.Errorf("%v", err)
	}
	if _, err := tool.CloseSession("shop"); !errors.Is(err, browserapi.ErrInUse) {
		t.Errorf("%v", err)
	}
	for _, same := range []string{"SHOP", "Shop."} { // on Windows this is the same folder
		if _, free := chrome.TryFolder(filepath.Join(root, same)); free {
			t.Errorf("%s has a lock of its own", same)
		}
	}
	if _, err := os.Stat(filepath.Join(shop, "Local State")); err != nil {
		t.Errorf("it is not whole any more: %v", err)
	}
	done()

	// What an earlier end could not delete goes along.
	makeFile(t, filepath.Join(root, endedPrefix+"1798453699159000000-x", "Default", "Cookies")) // its marks went first
	makeFile(t, filepath.Join(root, endedPrefix+"mine", "Local State"))                         // no name of ours
	if err := s.End(ctx, "shop"); err != nil {
		t.Fatal(err)
	}
	left, err := os.ReadDir(root)
	if err != nil || len(left) != 3 || left[0].Name() != ".ended-mine" || left[1].Name() != "old" || left[2].Name() != "photos" {
		t.Errorf("left: %v %v", left, err)
	}
	if _, err := tool.CloseSession("shop"); err != nil {
		t.Errorf("closing what is gone: %v", err)
	}
}
