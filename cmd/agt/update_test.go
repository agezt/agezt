// SPDX-License-Identifier: MIT

package main

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// The programs in these tests are text files that hold their version.
func fileVersion(_ context.Context, program string) (string, error) {
	b, err := os.ReadFile(program)
	if err == nil && string(b) == "broken" {
		err = errors.New("does not run")
	}
	return string(b), err
}

func packageOf(t *testing.T, goos string, files ...string) []byte {
	t.Helper()
	var b bytes.Buffer
	if goos == "windows" {
		z := zip.NewWriter(&b)
		for i := 0; i < len(files); i += 2 {
			w, err := z.Create(files[i])
			if err != nil {
				t.Fatal(err)
			}
			_, _ = w.Write([]byte(files[i+1]))
		}
		_ = z.Close()
		return b.Bytes()
	}
	gz := gzip.NewWriter(&b)
	w := tar.NewWriter(gz)
	for i := 0; i < len(files); i += 2 {
		if err := w.WriteHeader(&tar.Header{Name: files[i], Mode: 0o755, Size: int64(len(files[i+1])), Typeflag: tar.TypeReg}); err != nil {
			t.Fatal(err)
		}
		_, _ = w.Write([]byte(files[i+1]))
	}
	_ = w.Close()
	_ = gz.Close()
	return b.Bytes()
}

// releasesPage serves one release the way GitHub does.
func releasesPage(t *testing.T, version, name string, pkg []byte, sum string) *httptest.Server {
	t.Helper()
	if sum == "" {
		sum = fmt.Sprintf("%x", sha256.Sum256(pkg))
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/latest", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/tag/v"+version, http.StatusFound)
	})
	mux.HandleFunc("/download/v"+version+"/SHA256SUMS", func(w http.ResponseWriter, _ *http.Request) {
		mark := " "
		if strings.HasSuffix(name, ".zip") {
			mark = "*" // as sha256sum writes it on Windows
		}
		fmt.Fprintf(w, "%s  other\n%s %s%s\n", strings.Repeat("0", 64), sum, mark, name)
	})
	mux.HandleFunc("/download/v"+version+"/"+name, func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write(pkg) })
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return srv
}

func newUpdater(t *testing.T, goos, page, agezt, agt string) (*updater, *bytes.Buffer) {
	t.Helper()
	out := &bytes.Buffer{}
	u := &updater{releases: page, dir: t.TempDir(), goos: goos, goarch: "amd64",
		client: updateClient(), versionOf: fileVersion, out: out}
	for i, version := range []string{agezt, agt} {
		if err := os.WriteFile(filepath.Join(u.dir, u.programs()[i]), []byte(version), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	return u, out
}

// holds fails unless the folder holds exactly these two programs.
func holds(t *testing.T, u *updater, agezt, agt string) {
	t.Helper()
	for i, want := range []string{agezt, agt} {
		if b, err := os.ReadFile(filepath.Join(u.dir, u.programs()[i])); err != nil || string(b) != want {
			t.Errorf("%s is %q (%v), want %q", u.programs()[i], b, err, want)
		}
	}
	left, err := os.ReadDir(u.dir)
	if err != nil || len(left) != 2 {
		t.Errorf("left behind: %v (%v)", left, err)
	}
}

func TestUpdateReplacesBothPrograms(t *testing.T) {
	for goos, name := range map[string]string{"linux": "agezt-linux-amd64.tar.gz", "windows": "agezt-windows-amd64.zip"} {
		t.Run(goos, func(t *testing.T) {
			ext := map[string]string{"windows": ".exe"}[goos]
			pkg := packageOf(t, goos, "agezt"+ext, "1.10.0", "../agt"+ext, "evil", "agt"+ext, "1.10.0", "LICENSE", "MIT")
			u, out := newUpdater(t, goos, releasesPage(t, "1.10.0", name, pkg, "").URL, "1.9.0", "1.9.0")

			if err := u.run(t.Context(), "", true); err != nil || !strings.Contains(out.String(), "1.10.0 can be installed (you have 1.9.0)") {
				t.Fatalf("check: %v, %q", err, out)
			}
			holds(t, u, "1.9.0", "1.9.0")
			if err := u.run(t.Context(), "", false); err != nil {
				t.Fatal(err)
			}
			holds(t, u, "1.10.0", "1.10.0")
			out.Reset()
			if err := u.run(t.Context(), "", false); err != nil || !strings.Contains(out.String(), "up to date") {
				t.Fatalf("again: %v, %q", err, out)
			}
		})
	}
}

func TestUpdateThatFailsChangesNothing(t *testing.T) {
	const name = "agezt-linux-amd64.tar.gz"
	good := packageOf(t, "linux", "agezt", "2.0.0", "agt", "2.0.0")
	for what, c := range map[string]struct {
		pkg       []byte
		sum, name string
		want      string
	}{
		"damaged package":     {good, strings.Repeat("a", 64), name, "checksum"},
		"no package for this": {good, "", "agezt-plan9-amd64.tar.gz", "no package for this machine"},
		"one program missing": {packageOf(t, "linux", "agezt", "2.0.0"), "", name, "does not hold"},
		"same program twice":  {packageOf(t, "linux", "agezt", "2.0.0", "agezt", "2.0.0"), "", name, "twice"},
		"does not run here":   {packageOf(t, "linux", "agezt", "2.0.0", "agt", "broken"), "", name, "does not run here"},
		"another version":     {packageOf(t, "linux", "agezt", "2.0.0", "agt", "1.5.0"), "", name, "says it is 1.5.0"},
	} {
		t.Run(what, func(t *testing.T) {
			u, _ := newUpdater(t, "linux", releasesPage(t, "2.0.0", c.name, c.pkg, c.sum).URL, "1.0.0", "1.0.0")
			err := u.run(t.Context(), "", false)
			if err == nil || !strings.Contains(err.Error(), c.want) || !strings.Contains(err.Error(), "nothing was changed") {
				t.Errorf("error %v, want %q", err, c.want)
			}
			holds(t, u, "1.0.0", "1.0.0")
		})
	}
}

func TestUpdateNeverGoesBackUnasked(t *testing.T) {
	const name = "agezt-linux-amd64.tar.gz"
	page := releasesPage(t, "1.2.0", name, packageOf(t, "linux", "agezt", "1.2.0", "agt", "1.2.0"), "").URL
	u, out := newUpdater(t, "linux", page, "1.3.0", "1.3.0")
	if err := u.run(t.Context(), "", false); err != nil || !strings.Contains(out.String(), "up to date (1.3.0)") {
		t.Fatalf("%v, %q", err, out)
	}
	holds(t, u, "1.3.0", "1.3.0")

	// A mirror says its version only through the programs in it.
	u.mirror = page + "/download/v1.2.0"
	if err := u.run(t.Context(), "", false); err != nil {
		t.Fatal(err)
	}
	holds(t, u, "1.3.0", "1.3.0")

	u.mirror = ""
	if err := u.run(t.Context(), "1.2.0", false); err != nil {
		t.Fatal(err)
	}
	holds(t, u, "1.2.0", "1.2.0")
}

// Half an update, or a program that no longer runs, is repaired.
func TestUpdateRepairsAnUnevenPair(t *testing.T) {
	page := releasesPage(t, "1.2.0", "agezt-linux-amd64.tar.gz", packageOf(t, "linux", "agezt", "1.2.0", "agt", "1.2.0"), "").URL
	for _, old := range []string{"1.1.0", ""} {
		u, _ := newUpdater(t, "linux", page, old, "1.2.0")
		if err := u.run(t.Context(), "", false); err != nil {
			t.Fatal(err)
		}
		holds(t, u, "1.2.0", "1.2.0")
	}
}

// Both are replaced together, so the newer one would go back.
func TestUpdateAsksWhenOneProgramIsNewer(t *testing.T) {
	page := releasesPage(t, "1.2.0", "agezt-linux-amd64.tar.gz", packageOf(t, "linux", "agezt", "1.2.0", "agt", "1.2.0"), "").URL
	u, _ := newUpdater(t, "linux", page, "1.1.0", "1.3.0")
	if err := u.run(t.Context(), "", false); err == nil || !strings.Contains(err.Error(), "update --version 1.2.0") {
		t.Errorf("error %v", err)
	}
	holds(t, u, "1.1.0", "1.3.0")
	if err := u.run(t.Context(), "1.2.0", false); err != nil {
		t.Fatal(err)
	}
	holds(t, u, "1.2.0", "1.2.0")
}

func TestSwapPutsTheFirstBackWhenTheSecondFails(t *testing.T) {
	u, _ := newUpdater(t, "linux", "", "1.0.0", "1.0.0")
	from := t.TempDir()
	if err := os.WriteFile(filepath.Join(from, "agezt"), []byte("2.0.0"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := swapPrograms(from, u.dir, u.programs()); err == nil || !strings.Contains(err.Error(), "the old version was kept") {
		t.Errorf("error %v", err)
	}
	holds(t, u, "1.0.0", "1.0.0")
}

func TestUpdateLeavesOtherInstallsAlone(t *testing.T) {
	root := t.TempDir()
	mk := func(parts ...string) string {
		dir := filepath.Join(append([]string{root}, parts...)...)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		return dir
	}
	checkout := mk("src", "bin")
	if err := os.WriteFile(filepath.Join(root, "src", "go.mod"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	for dir, want := range map[string]string{
		checkout:                            "built from source",
		mk("opt", "releases", "1.2.0-abc"):  "service install",
		mk("Program Files", "x", "current"): "service install",
		mk("home", ".local", "bin"):         "",
	} {
		err := updatable(dir, "abc")
		if (want == "") != (err == nil) || (err != nil && !strings.Contains(err.Error(), want)) {
			t.Errorf("%s: %v, want %q", dir, err, want)
		}
	}
	if updatable(mk("home", ".local", "bin"), "") == nil {
		t.Error("a build without a commit is no release")
	}
}

func TestUpdateRefusesPlainHTTP(t *testing.T) {
	for _, address := range []string{"http://example.com/x", "http://127.0.0.1.example.com/x"} {
		if _, err := updateClient().Get(address); err == nil || !strings.Contains(err.Error(), "not an https address") {
			t.Errorf("%s: %v", address, err)
		}
	}
	// Nor through a redirect.
	srv := httptest.NewServer(http.RedirectHandler("http://example.com/x", http.StatusFound))
	defer srv.Close()
	if _, err := updateClient().Get(srv.URL); err == nil || !strings.Contains(err.Error(), "not an https address") {
		t.Errorf("redirect: %v", err)
	}
}

func TestUpdateArguments(t *testing.T) {
	for _, args := range [][]string{{"--version", "../../x"}, {"--version"}, {"now"}} {
		var out, errs bytes.Buffer
		if code := cmdUpdate(args, &out, &errs); code != 2 {
			t.Errorf("%v: code %d, %s", args, code, &errs)
		}
	}
}
