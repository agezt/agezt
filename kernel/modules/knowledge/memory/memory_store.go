// SPDX-License-Identifier: MIT

package memory

// Memory store: Store interface + FileStore + all CRUD methods
// (Open + Put + Get + Delete + All + Count + Close + snapshotLocked
// + sortRecords). Carved out of memory.go during the Day 192
// god-file split so the main file can stay focused on the Record
// type + accessors + content addressing, and the search file can
// stay focused on the Scored scoring + Search ranking + helpers.
// Public API unchanged.

import (
	"errors"
	"fmt"
	"sort"
	"strings"
	"sync"

	"github.com/agezt/agezt/kernel/contract/memoryapi"
	"github.com/agezt/agezt/kernel/platform/filestore"
)

// Store is the pure record store. Implementations persist records by id and
// must be safe for concurrent use.
//
// The port lives in the CONTRACT (W3.57): the daemon opens the store (the
// FILE is the host's) and the kernel holds it — and neither may name this
// module to do so.
type Store = memoryapi.Store

// ErrEmptyContent is returned by callers that try to store a record with no
// content; the Manager validates before reaching the store, but the store
// guards too.
var ErrEmptyContent = memoryapi.ErrEmptyContent

// FileStore is the file-backed Store. All records live in a single
// <dir>/memory.json object keyed by id, snapshotted atomically on every
// mutation (write-temp + rename). Simple and crash-safe; not optimized for
// high write volume — adequate for memory-lite.
type FileStore struct {
	path string

	mu   sync.RWMutex
	data map[string]Record
}

// Open opens (or creates) a FileStore under dir, loading <dir>/memory.json
// if present. The directory is created if absent.
func Open(dir string) (*FileStore, error) {
	s := &FileStore{data: make(map[string]Record)}
	path, err := filestore.LoadFrom(dir, "memory.json", &s.data)
	if err != nil {
		return nil, fmt.Errorf("memory: %w", err)
	}
	s.path = path
	if s.data == nil {
		s.data = make(map[string]Record)
	}
	return s, nil
}

// Put implements Store.
func (s *FileStore) Put(r Record) error {
	if r.ID == "" {
		return errors.New("memory: record id required")
	}
	if strings.TrimSpace(r.Content) == "" {
		return ErrEmptyContent
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	old, had := s.data[r.ID]
	s.data[r.ID] = r
	err := s.snapshotLocked()
	if err != nil { // what could not be saved must not look remembered until the next start
		delete(s.data, r.ID)
		if had {
			s.data[r.ID] = old
		}
	}
	return err
}

// Get implements Store.
func (s *FileStore) Get(id string) (Record, bool, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	r, ok := s.data[id]
	return r, ok, nil
}

// Delete implements Store — a hard removal (M857). Returns false if id is absent.
func (s *FileStore) Delete(id string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	old, ok := s.data[id]
	if !ok {
		return false, nil
	}
	delete(s.data, id)
	if err := s.snapshotLocked(); err != nil {
		s.data[id] = old
		return false, err
	}
	return true, nil
}

// All implements Store. The returned slice is sorted by CreatedMS then ID so
// two consecutive calls produce identical output (load-bearing for snapshot
// tests and deterministic CLI rendering).
func (s *FileStore) All() ([]Record, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]Record, 0, len(s.data))
	for _, r := range s.data {
		out = append(out, r)
	}
	sortRecords(out)
	return out, nil
}

// Count implements Store.
func (s *FileStore) Count() int {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return len(s.data)
}

// Close implements Store. Mutations persist synchronously, so this is a
// no-op.
func (s *FileStore) Close() error { return nil }

// snapshotLocked writes the whole record map atomically. Caller holds s.mu.
// MarshalIndent over a map sorts keys alphabetically (Go guarantee), giving
// deterministic on-disk diffs.
func (s *FileStore) snapshotLocked() error {
	if err := filestore.Save(s.path, s.data); err != nil {
		return fmt.Errorf("memory: %w", err)
	}
	return nil
}

// sortRecords orders records deterministically: oldest first, ties broken by
// id. Shared by All and tests.
func sortRecords(rs []Record) {
	sort.Slice(rs, func(i, j int) bool {
		if rs[i].CreatedMS != rs[j].CreatedMS {
			return rs[i].CreatedMS < rs[j].CreatedMS
		}
		return rs[i].ID < rs[j].ID
	})
}
