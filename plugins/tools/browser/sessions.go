// SPDX-License-Identifier: MIT

package browser

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/agezt/agezt/internal/atomicfile"
	"github.com/agezt/agezt/kernel/contract/browserapi"
	"github.com/agezt/agezt/plugins/tools/browser/chrome"
)

const (
	tabsDir       = ".agezt-tabs"
	sessionRecord = ".agezt-session.json" // which sign-ins a person was asked for
	endedPrefix   = ".ended-"             // a session on its way out
)

// endedName is the name that End gives a folder, and nobody else does.
var endedName = regexp.MustCompile(`^\.ended-[0-9]{10,}-[A-Za-z0-9._-]{1,80}$`)

// Sessions are the browser sessions under one folder. They are there whether agents may use
// a browser now or not.
type Sessions struct{ Root string }

var _ browserapi.Sessions = Sessions{}

// dir is the folder of a session, whether it is there or not.
func (s Sessions) dir(id string) (string, error) {
	return (&ActionTool{SessionRoot: s.Root}).sessionDir(id)
}

// isSession reports whether dir is a browser's folder. The owner can point the setting at
// any folder, and others in it are none of our business.
func isSession(dir string) bool {
	if st, err := os.Lstat(dir); err != nil || !st.IsDir() {
		return false
	}
	return slices.ContainsFunc([]string{"Local State", sessionRecord, tabsDir}, func(name string) bool {
		_, err := os.Lstat(filepath.Join(dir, name))
		return err == nil
	})
}

// List implements browserapi.Sessions.
func (s Sessions) List(ctx context.Context) ([]browserapi.Session, error) {
	entries, err := os.ReadDir(s.Root)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read the browser sessions: %w", err)
	}
	var out []browserapi.Session
	for _, e := range entries {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		dir, err := s.dir(e.Name())
		if err != nil || !isSession(dir) {
			continue
		}
		out = append(out, browserapi.Session{
			ID: e.Name(), SignIns: readSignIns(dir), Pages: s.pages(e.Name(), dir),
			UsedMS: lastUsed(dir), InUse: chrome.InUse(dir),
		})
	}
	slices.SortStableFunc(out, func(a, b browserapi.Session) int { return int(max(min(b.UsedMS-a.UsedMS, 1), -1)) })
	return out, nil
}

// lastUsed is when a browser last wrote its own state, which it does each time it is open.
func lastUsed(dir string) (ms int64) {
	for _, name := range []string{"Local State", sessionRecord, tabsDir} {
		if st, err := os.Lstat(filepath.Join(dir, name)); err == nil {
			ms = max(ms, st.ModTime().UnixMilli())
		}
	}
	return ms
}

func (s Sessions) pages(id, dir string) []string {
	sites := []string{}
	entries, _ := os.ReadDir(filepath.Join(dir, tabsDir))
	for _, e := range entries {
		tab, ok := strings.CutSuffix(e.Name(), ".json")
		if !ok || !validBrowserSessionID(tab) {
			continue
		}
		st, err := (&ActionTool{SessionRoot: s.Root}).readTabState(id, tab)
		if err != nil {
			continue
		}
		if u, err := url.Parse(st.URL); err == nil && u.Host != "" && !slices.Contains(sites, u.Host) {
			sites = append(sites, u.Host)
		}
	}
	return sites
}

func readSignIns(dir string) []browserapi.SignIn {
	var rec struct {
		SignIns []browserapi.SignIn `json:"sign_ins"`
	}
	if b, err := atomicfile.ReadFile(filepath.Join(dir, sessionRecord)); err == nil {
		_ = json.Unmarshal(b, &rec)
	}
	return append([]browserapi.SignIn{}, rec.SignIns...)
}

// noteSignIn remembers that a window was opened for site.
func noteSignIn(dir, site string, at time.Time) error {
	known := slices.DeleteFunc(readSignIns(dir), func(s browserapi.SignIn) bool { return s.Site == site })
	known = append([]browserapi.SignIn{{Site: site, UnixMS: at.UnixMilli()}}, known...)
	b, err := json.Marshal(map[string]any{"sign_ins": known[:min(len(known), 50)]})
	if err != nil {
		return err
	}
	return atomicfile.WriteFile(filepath.Join(dir, sessionRecord), b, 0o600)
}

// End implements browserapi.Sessions. The folder first gets another name, which fails as a
// whole while a browser has it open on Windows; only then is anything deleted.
func (s Sessions) End(ctx context.Context, id string) error {
	id = strings.TrimSpace(id)
	dir, err := s.dir(id)
	if err != nil {
		return err
	}
	if !isSession(dir) {
		return fmt.Errorf("%w: %s", browserapi.ErrNoSession, id)
	}
	done, free := chrome.TryFolder(dir)
	if !free {
		return browserapi.ErrInUse
	}
	defer done()
	gone := filepath.Join(filepath.Dir(dir), fmt.Sprintf("%s%d-%s", endedPrefix, time.Now().UnixNano(), id))
	for try := 0; ; try++ {
		if err = os.Rename(dir, gone); err == nil {
			break
		}
		// The parts of a browser that has just ended hold its files a moment longer.
		if try == 20 {
			return fmt.Errorf("%w (%v)", browserapi.ErrInUse, err)
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(100 * time.Millisecond):
		}
	}
	return s.Sweep()
}

// Sweep deletes the sessions that were ended, also what an earlier try left.
func (s Sessions) Sweep() error {
	entries, err := os.ReadDir(s.Root)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, e := range entries {
		if !e.IsDir() || !endedName.MatchString(e.Name()) {
			continue
		}
		dir := filepath.Join(s.Root, e.Name())
		if rerr := os.RemoveAll(dir); rerr != nil {
			err = errors.Join(err, fmt.Errorf("agents can no longer use the session, but its files are still in %s: %w", dir, rerr))
		}
	}
	return err
}
