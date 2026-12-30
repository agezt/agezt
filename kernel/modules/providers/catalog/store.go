// SPDX-License-Identifier: MIT

package catalog

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/agezt/agezt/internal/atomicfile"
	"github.com/agezt/agezt/kernel/contract/catalogapi"
	"github.com/agezt/agezt/kernel/platform/filestore"
)

// FileNames under <BaseDir>/catalog/.
const (
	FileAPI    = "api.json"    // remote sync target
	FileLocal  = "local.json"  // auto-discovery target
	FileCustom = "custom.json" // operator overrides; wins
	FileMeta   = "meta.json"   // sync timestamps, source URL
)

// Meta is the small sidecar describing the most-recent sync. Lives in
// meta.json next to api.json so operators can see "how fresh is this?"
// from the filesystem without running a tool.
//
// The row lives in the contract layer (W3.51); this package keeps the name.
type Meta = catalogapi.Meta

// Store is the on-disk catalog directory.
//
// The store answers the contract's STORE port (W3.51): the daemon opens the
// directory and hands the kernel the port, so the layers above this module
// never name it.
type Store struct {
	Dir string
	// metaMu serializes the read-modify-write of meta.json. SaveAPI and SaveLocal
	// each load meta, mutate disjoint fields, and save; the control plane runs them
	// in separate goroutines, so without serialization a concurrent sync+discover
	// loses one side's update (last writer wins on the whole struct). (M478)
	metaMu sync.Mutex
}

// The store answers the contract's port.
var _ catalogapi.Store = (*Store)(nil)

// NewStore returns a Store rooted at dir. Creates the directory if
// needed on the first write; reads succeed against an empty dir
// (returning an empty Catalog).
func NewStore(dir string) *Store { return &Store{Dir: dir} }

// Load reads every present file under Dir, merging in the order
// api → local → custom (custom wins). Missing files are skipped
// silently — first-run with no sync yet returns an empty Catalog,
// not an error.
func (s *Store) Load() (*Catalog, error) {
	out := NewEmpty()
	for _, name := range []string{FileAPI, FileLocal, FileCustom} {
		path := filepath.Join(s.Dir, name)
		raw, err := atomicfile.ReadFile(path)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, fmt.Errorf("catalog: read %s: %w", name, err)
		}
		c, err := ParseAPIFile(raw)
		if err != nil {
			return nil, fmt.Errorf("catalog: %w", &filestore.DamagedError{Path: path, Err: err})
		}
		out.Merge(c)
		out.Sources = append(out.Sources, name)
	}
	if meta, err := s.LoadMeta(); err == nil {
		out.SyncedAt = meta.APISyncedAt
	}
	return out, nil
}

// SaveAPI writes raw bytes (already validated as a models.dev-shaped
// catalog) to api.json and updates meta. Atomic via tmp+rename.
func (s *Store) SaveAPI(raw []byte, sourceURL string) error {
	if err := s.ensureDir(); err != nil {
		return err
	}
	if err := atomicWrite(filepath.Join(s.Dir, FileAPI), raw, 0o644); err != nil {
		return err
	}
	return s.updateMeta(func(meta *Meta) {
		meta.APISyncedAt = time.Now().UTC()
		meta.APISourceURL = sourceURL
		meta.APIBytes = len(raw)
		if c, _ := ParseAPIFile(raw); c != nil {
			meta.ProviderCount = len(c.Providers)
			mc := 0
			for _, p := range c.Providers {
				mc += len(p.Models)
			}
			meta.ModelCount = mc
		}
	})
}

// SaveLocal writes the auto-discovered catalog fragment to local.json,
// preserving custom and api. Source identifies where the discovery
// came from (e.g. "ollama@http://localhost:11434").
func (s *Store) SaveLocal(c *Catalog, source string) error {
	if err := s.ensureDir(); err != nil {
		return err
	}
	raw, err := c.MarshalAPI()
	if err != nil {
		return fmt.Errorf("catalog: marshal local: %w", err)
	}
	if err := atomicWrite(filepath.Join(s.Dir, FileLocal), raw, 0o644); err != nil {
		return err
	}
	return s.updateMeta(func(meta *Meta) {
		meta.LocalSyncedAt = time.Now().UTC()
		meta.LocalSource = source
	})
}

// SaveCustom writes the operator-curated catalog fragment to custom.json,
// preserving api.json + local.json. custom.json wins the Load() merge, so a
// provider written here overrides any models.dev entry with the same id. This
// is the right precedence for a brand-new id (the new entry is the only
// source of truth) but is dangerous for an id already in api.json — that's
// why the Web UI's /api/provider/connect handler is catalog-aware and skips
// UpsertCustomProvider entirely when the id is already known to the merged
// catalog. See kernel/controlplane/catalog.go handleProviderConnect.
// Atomic via tmp+rename; no meta update (custom has no sync timestamp).
func (s *Store) SaveCustom(c *Catalog) error {
	if err := s.ensureDir(); err != nil {
		return err
	}
	raw, err := c.MarshalAPI()
	if err != nil {
		return fmt.Errorf("catalog: marshal custom: %w", err)
	}
	return atomicWrite(filepath.Join(s.Dir, FileCustom), raw, 0o644)
}

// loadCustom reads custom.json alone (not the merged catalog), returning an
// empty catalog when the file is absent. Used to read-modify-write the custom
// layer without disturbing api/local.
func (s *Store) loadCustom() (*Catalog, error) {
	raw, err := atomicfile.ReadFile(filepath.Join(s.Dir, FileCustom))
	if errors.Is(err, os.ErrNotExist) {
		return NewEmpty(), nil
	}
	if err != nil {
		return nil, err
	}
	return ParseAPIFile(raw)
}

// UpsertCustomProvider inserts or replaces (by ID) one provider in custom.json,
// accumulating across calls. Returns whether the provider was newly added (vs
// replaced). The caller typically reloads the kernel afterward so the entry
// goes live without a restart.
func (s *Store) UpsertCustomProvider(p *Provider) (added bool, err error) {
	if p == nil || p.ID == "" {
		return false, fmt.Errorf("catalog: custom provider needs an id")
	}
	cur, err := s.loadCustom()
	if err != nil {
		return false, err
	}
	_, existed := cur.Providers[p.ID]
	cur.Providers[p.ID] = p
	if err := s.SaveCustom(cur); err != nil {
		return false, err
	}
	return !existed, nil
}

// LoadMeta returns the sidecar or a zero-valued Meta if absent.
func (s *Store) LoadMeta() (Meta, error) {
	var m Meta
	raw, err := atomicfile.ReadFile(filepath.Join(s.Dir, FileMeta))
	if errors.Is(err, os.ErrNotExist) {
		return m, nil
	}
	if err != nil {
		return m, err
	}
	if err := json.Unmarshal(raw, &m); err != nil {
		return m, fmt.Errorf("catalog: parse meta: %w", err)
	}
	return m, nil
}

// updateMeta performs a serialized read-modify-write of the meta sidecar: it loads
// the current meta under metaMu, applies fn, and writes it back, so concurrent
// SaveAPI/SaveLocal updates to disjoint fields don't lose each other.
func (s *Store) updateMeta(fn func(*Meta)) error {
	s.metaMu.Lock()
	defer s.metaMu.Unlock()
	m, _ := s.LoadMeta()
	fn(&m)
	return s.saveMetaLocked(m)
}

// SaveMeta writes the sidecar (serialized against concurrent meta updates).
func (s *Store) SaveMeta(m Meta) error {
	s.metaMu.Lock()
	defer s.metaMu.Unlock()
	return s.saveMetaLocked(m)
}

func (s *Store) saveMetaLocked(m Meta) error {
	if err := s.ensureDir(); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return err
	}
	return atomicWrite(filepath.Join(s.Dir, FileMeta), raw, 0o644)
}

func (s *Store) ensureDir() error {
	return os.MkdirAll(s.Dir, 0o755)
}

// atomicWrite writes via a unique temp + fsync + rename (see internal/atomicfile).
func atomicWrite(path string, data []byte, mode os.FileMode) error {
	return atomicfile.WriteFile(path, data, mode)
}
