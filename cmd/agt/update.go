// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"syscall"
	"time"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/marketapi"
)

const (
	updateReleases = "https://github.com/agezt/agezt/releases"
	// updateTimeout bounds the whole update, download included.
	updateTimeout = 30 * time.Minute
)

var updateVersionRe = regexp.MustCompile(`^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$`)

// updater replaces the agezt and agt of one folder with those of a release: the
// same packages, checked the same way, as get.sh and get.ps1.
type updater struct {
	releases string // the releases page
	mirror   string // AGEZT_DOWNLOAD_URL: a folder with the packages and SHA256SUMS
	dir      string // where agezt and agt are
	goos     string
	goarch   string
	client   *http.Client
	// versionOf runs a program and returns the version it reports.
	versionOf func(ctx context.Context, program string) (string, error)
	out       io.Writer
}

// cmdUpdate implements `agt update`. It needs no daemon and stops none: nothing
// here can know whether something would start it again.
func cmdUpdate(args []string, stdout, stderr io.Writer) int {
	check, want := false, ""
	for i := 0; i < len(args); i++ {
		switch a := args[i]; {
		case a == "--check":
			check = true
		case a == "--version" && i+1 < len(args):
			i++
			m := updateVersionRe.FindStringSubmatch(args[i])
			if m == nil {
				fmt.Fprintf(stderr, "%s update: %q is not a version like 1.2.0\n", brand.CLI, args[i])
				return 2
			}
			want = m[1]
		case a == "-h" || a == "--help":
			fmt.Fprintf(stdout, "usage: %s update [--check] [--version <x.y.z>]\n", brand.CLI)
			fmt.Fprintf(stdout, "replace %s and %s with the newest release, or with the one you name\n", brand.Binary, brand.CLI)
			return 0
		default:
			fmt.Fprintf(stderr, "%s update: unexpected arg %q\n", brand.CLI, a)
			return 2
		}
	}

	self, err := os.Executable()
	if err == nil {
		self, err = filepath.EvalSymlinks(self)
	}
	if err != nil {
		fmt.Fprintf(stderr, "%s update: cannot find this program's own file: %v\n", brand.CLI, err)
		return 1
	}
	dir := filepath.Dir(self)
	if err := updatable(dir, brand.BuildCommit); err != nil {
		fmt.Fprintf(stderr, "%s update: %v\n", brand.CLI, err)
		return 1
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	ctx, cancel := context.WithTimeout(ctx, updateTimeout)
	defer cancel()
	u := &updater{
		releases: updateReleases, mirror: os.Getenv(brand.EnvPrefix + "DOWNLOAD_URL"),
		dir: dir, goos: runtime.GOOS, goarch: runtime.GOARCH,
		client: updateClient(), versionOf: programVersion, out: stdout,
	}
	if err := u.run(ctx, want, check); err != nil {
		fmt.Fprintf(stderr, "%s update: %v\n", brand.CLI, err)
		return 1
	}
	return 0
}

// updatable refuses the installs this command must not touch: a build from
// source, and a service install, which keeps its programs in folders of its own.
func updatable(dir, commit string) error {
	source := commit == ""
	for _, d := range []string{dir, filepath.Dir(dir)} {
		if _, err := os.Stat(filepath.Join(d, "go.mod")); err == nil {
			source = true
		}
	}
	if source {
		return fmt.Errorf("%s was built from source; update the source and build again", filepath.Join(dir, brand.CLI))
	}
	if strings.EqualFold(filepath.Base(dir), "current") || filepath.Base(filepath.Dir(dir)) == "releases" {
		return fmt.Errorf("%s belongs to a service install; run the update of install.sh or install.ps1 instead", dir)
	}
	return nil
}

func (u *updater) run(ctx context.Context, want string, check bool) error {
	programs := u.programs()
	installed := map[string]string{}
	for _, name := range programs {
		file := filepath.Join(u.dir, name)
		if _, err := os.Stat(file); err != nil {
			return fmt.Errorf("%s is not there; %s and %s are updated together", file, brand.Binary, brand.CLI)
		}
		// One that does not run is what an update may repair.
		installed[name], _ = u.versionOf(ctx, file)
	}

	from, target := u.mirror, want
	if from == "" {
		if target == "" {
			latest, err := u.latest(ctx)
			if err != nil {
				return err
			}
			target = latest
		}
		from = u.releases + "/download/v" + target
	}
	if target != "" {
		if needed, err := updateNeeded(installed, target, want != ""); err != nil {
			return err
		} else if !needed {
			fmt.Fprintf(u.out, "%s is up to date (%s).\n", brand.Binary, installed[programs[0]])
			return nil
		}
		if check {
			u.announce(installed, target)
			return nil
		}
	}

	// In the same folder, so that the programs only have to be renamed into place,
	// and so that a folder this user cannot write is found out first.
	staging, err := os.MkdirTemp(u.dir, ".agt-update-*")
	if err != nil {
		return fmt.Errorf("cannot write in %s; nothing was changed: %w", u.dir, err)
	}
	defer os.RemoveAll(staging)
	if err := u.fetch(ctx, from, staging, programs); err != nil {
		return fmt.Errorf("%w; nothing was changed", err)
	}
	// Run them before they take the old ones' place, so a package for another
	// machine, or one that is not what it says, changes nothing.
	for _, name := range programs {
		got, err := u.versionOf(ctx, filepath.Join(staging, name))
		if err != nil {
			return fmt.Errorf("the new %s does not run here; nothing was changed: %w", name, err)
		}
		if target == "" { // a mirror does not say which version it holds
			target = got
		}
		if got != target {
			return fmt.Errorf("the new %s says it is %s, not %s; nothing was changed", name, got, target)
		}
	}
	if needed, err := updateNeeded(installed, target, want != ""); err != nil {
		return err
	} else if !needed {
		fmt.Fprintf(u.out, "%s is up to date (%s).\n", brand.Binary, installed[programs[0]])
		return nil
	}
	if check {
		u.announce(installed, target)
		return nil
	}
	if err := swapPrograms(staging, u.dir, programs); err != nil {
		return err
	}
	fmt.Fprintf(u.out, "Updated %s and %s to %s in %s.\n", brand.Binary, brand.CLI, target, u.dir)
	fmt.Fprintf(u.out, "If %s is running, restart it to use the new version.\n", brand.Binary)
	return nil
}

func (u *updater) programs() []string {
	if u.goos == "windows" {
		return []string{brand.Binary + ".exe", brand.CLI + ".exe"}
	}
	return []string{brand.Binary, brand.CLI}
}

func (u *updater) announce(installed map[string]string, target string) {
	have := installed[u.programs()[0]]
	if have == "" {
		have = "unknown"
	}
	fmt.Fprintf(u.out, "%s %s can be installed (you have %s). Run: %s update\n", brand.Binary, target, have, brand.CLI)
}

// updateNeeded: a version the person named is installed even when it is older;
// otherwise only a newer one is. The two programs are replaced together, so when
// one is older and the other newer, only a named version settles it.
func updateNeeded(installed map[string]string, target string, named bool) (bool, error) {
	needed, newer := false, ""
	for name, have := range installed {
		switch {
		case have == "" || (named && have != target):
			needed = true
		case !named && marketapi.CompareVersions(have, target) < 0:
			needed = true
		case !named && marketapi.CompareVersions(have, target) > 0:
			newer = name + " is " + have
		}
	}
	if needed && newer != "" {
		return false, fmt.Errorf("%s, newer than %s, and the other program is older or does not run; to install %s anyway: %s update --version %s",
			newer, target, target, brand.CLI, target)
	}
	return needed, nil
}

// latest reads the newest version from where the releases page's "latest"
// address leads. That needs no API call, so no rate limit applies.
func (u *updater) latest(ctx context.Context) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodHead, u.releases+"/latest", nil)
	if err != nil {
		return "", err
	}
	client := *u.client
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	resp, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("could not ask for the newest release: %w", err)
	}
	resp.Body.Close()
	to, err := resp.Location()
	if err != nil {
		return "", fmt.Errorf("%s/latest did not lead to a release (%s)", u.releases, resp.Status)
	}
	m := updateVersionRe.FindStringSubmatch(path.Base(to.Path))
	if m == nil {
		return "", fmt.Errorf("%s does not name a version", to)
	}
	return m[1], nil
}

// swapPrograms puts all of them in place or none. The old ones are renamed, not
// overwritten: Windows does not overwrite a running program, but renames one.
func swapPrograms(from, dir string, programs []string) error {
	type step struct{ live, old string }
	var done []step
	undo := func(cause error) error {
		for i := len(done) - 1; i >= 0; i-- {
			s := done[i]
			_ = os.Remove(s.live) // the new one, if it got there
			if err := os.Rename(s.old, s.live); err != nil {
				return fmt.Errorf("%w; and the old version could not be put back: rename %s to %s yourself (%v)", cause, s.old, s.live, err)
			}
		}
		return fmt.Errorf("%w; the old version was kept", cause)
	}
	for _, name := range programs {
		live := filepath.Join(dir, name)
		// Copies left by an earlier update. One that still runs on Windows stays.
		if left, err := filepath.Glob(live + ".old-*"); err == nil {
			for _, f := range left {
				_ = os.Remove(f)
			}
		}
		old := fmt.Sprintf("%s.old-%d", live, time.Now().UnixNano())
		if err := os.Rename(live, old); err != nil {
			return undo(fmt.Errorf("could not replace %s: %w", live, err))
		}
		done = append(done, step{live, old})
		if err := os.Rename(filepath.Join(from, name), live); err != nil {
			return undo(fmt.Errorf("could not replace %s: %w", live, err))
		}
	}
	for _, s := range done {
		_ = os.Remove(s.old)
	}
	return nil
}

// programVersion runs `<program> version`, which prints "<name> <version> (...)".
func programVersion(ctx context.Context, program string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	out, err := exec.CommandContext(ctx, program, "version").Output()
	if err != nil {
		return "", err
	}
	fields := strings.Fields(string(out))
	if len(fields) < 2 {
		return "", errors.New("it does not say its version")
	}
	return fields[1], nil
}

// updateClient fetches over https only: SHA256SUMS comes from the same address as
// the package, so over plain http anyone on the way could change both.
func updateClient() *http.Client {
	return &http.Client{Transport: httpsOnly{http.DefaultTransport}}
}

type httpsOnly struct{ next http.RoundTripper }

// RoundTrip also sees every redirect.
func (t httpsOnly) RoundTrip(req *http.Request) (*http.Response, error) {
	if req.URL.Scheme != "https" && !loopbackHost(req.URL) {
		return nil, fmt.Errorf("%s is not an https address", req.URL.Redacted())
	}
	return t.next.RoundTrip(req)
}

func loopbackHost(u *url.URL) bool {
	ip := net.ParseIP(u.Hostname())
	return u.Hostname() == "localhost" || (ip != nil && ip.IsLoopback())
}
