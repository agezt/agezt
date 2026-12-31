// SPDX-License-Identifier: MIT

package memory

import (
	"errors"
	"maps"

	"github.com/agezt/agezt/kernel/contract/memoryapi"
)

var (
	// errLowValue says that a record does not belong in long-term memory.
	errLowValue = errors.New("memory: low-value record rejected")
	// errForgotten says that the daemon was about to learn by itself what was forgotten.
	errForgotten = errors.New("memory: this was forgotten on purpose")
)

// automatic reports whether the daemon writes the record by itself, without anybody having
// asked for it.
func automatic(spec RememberSpec) bool {
	switch spec.Actor {
	case "distill", "brain-distill", "profile":
		return true
	}
	switch spec.Tags["source"] {
	case "distill", "brain-distill", "profile":
		return true
	}
	return false
}

// owned reports whether the owner wrote or confirmed the record.
func owned(r Record) bool {
	return r.AddedBy == "operator" || r.UpdatedBy == "operator" || r.Tags["source"] == "operator"
}

// reinforce gives rec, the same words written once more, what its record holds already.
// Suspension is left behind: a record that is confirmed is usable again.
func reinforce(rec *Record, existing Record, spec RememberSpec) {
	rec.CreatedMS = existing.CreatedMS
	rec.SourceEvent = existing.SourceEvent
	rec.Confidence = clampConf(existing.Confidence + 0.1)
	byOwner := spec.Actor == "operator"
	kept := owned(existing) && !byOwner && !existing.Tombstoned // nobody else shortens what the owner said
	if spec.Evidence == "" || kept {
		rec.Evidence = existing.Evidence
	}
	if spec.HalfLifeMS <= 0 && rec.HalfLifeMS != 0 || kept {
		rec.HalfLifeMS = existing.HalfLifeMS
	}
	// The first writer stays the author; a record from before provenance takes this one.
	if existing.AddedBy != "" {
		rec.AddedBy = existing.AddedBy
	}
	if spec.Actor == "" {
		rec.UpdatedBy = existing.UpdatedBy
	}
	if existing.Tombstoned {
		if rec.Tags == nil {
			rec.Tags = existing.Tags
		}
		return
	}
	// Writing the same words again does not move a record: one that was shared stays shared,
	// and only the owner takes the mark of outside text off.
	tags := maps.Clone(existing.Tags)
	if tags == nil {
		tags = map[string]string{}
	}
	for k, v := range spec.Tags {
		switch k {
		case "scope", memoryapi.OutsideTag:
		case "source":
			if tags[k] == "" || byOwner {
				tags[k] = v
			}
		default:
			tags[k] = v
		}
	}
	if byOwner {
		delete(tags, memoryapi.OutsideTag)
	}
	if len(tags) == 0 {
		tags = nil
	}
	rec.Tags = tags
}

// successor is what takes the place of a record that is written again. A record that was
// replaced stays replaced, or an old fact would come back beside the new one. It counts
// again when the owner says it, when it now replaces its successor, and when somebody
// writes it on purpose after the successor is gone.
func (m *Manager) successor(existing Record, spec RememberSpec, replaces map[string]bool) (string, error) {
	id := existing.SupersededBy
	if id == "" || spec.Actor == "operator" || replaces[id] {
		return "", nil
	}
	if automatic(spec) {
		return id, nil
	}
	nowMS := m.now().UnixMilli()
	for range 100 { // a replaced record may have been replaced again
		next, found, err := m.store.Get(id)
		if err != nil {
			return "", err
		}
		if !found {
			return "", nil
		}
		if next.SupersededBy == "" {
			if next.Usable(nowMS) {
				return id, nil
			}
			return "", nil
		}
		id = next.SupersededBy
	}
	return "", nil
}
