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
// again when the owner says it, when it now replaces what came after it, and when somebody
// writes it on purpose after all of that is gone.
func (m *Manager) successor(existing Record, spec RememberSpec, replaces map[string]bool) (string, error) {
	id := existing.SupersededBy
	if id == "" || spec.Actor == "operator" {
		return "", nil
	}
	nowMS := m.now().UnixMilli()
	seen := map[string]bool{}
	for next := id; next != "" && !seen[next]; { // a replaced record may have been replaced again
		if replaces[next] {
			return "", nil
		}
		seen[next] = true
		r, found, err := m.store.Get(next)
		if err != nil {
			return "", err
		}
		if found && r.Usable(nowMS) {
			return id, nil
		}
		next = r.SupersededBy
	}
	if automatic(spec) {
		return id, nil // what took its place was forgotten, and nobody asked to have this back
	}
	return "", nil
}
