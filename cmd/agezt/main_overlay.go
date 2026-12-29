// SPDX-License-Identifier: MIT

package main

// Provenance: Policy-overlay + snapshot-path helpers (replayPolicyOverlay,
//             overlaySnapshotPath). Extracted from main_overlay.go during Day 211
//             god-file refactor (#43, #56). Public API unchanged.

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"

	"github.com/agezt/agezt/cmd/agezt/internal/daemonconfig"
	"github.com/agezt/agezt/kernel/edict"
	"github.com/agezt/agezt/kernel/event"
	kernelruntime "github.com/agezt/agezt/kernel/runtime"
)

// restorePolicy brings back what was changed with `agt edict` before the
// restart, and says so for the banner ("" when there was nothing to do). raw is
// AGEZT_EDICT_DURABLE: with "on", and in the guarded profile unless "off", all
// changes return. In the open profile only the restrictions do, because a
// loosening that quietly outlives a restart is a trap, and a deny rule that
// quietly does not is one, too. "off" restores nothing.
func restorePolicy(k *kernelruntime.Kernel, raw string) (string, error) {
	restrictionsOnly := !daemonconfig.EdictDurable(raw, k.Edict().Guarded())
	if restrictionsOnly && strings.EqualFold(strings.TrimSpace(raw), "off") {
		return "", nil
	}
	overlay, err := replayPolicyOverlay(k, restrictionsOnly)
	if err != nil {
		return "", err
	}
	if restrictionsOnly {
		before := k.Edict().AskPolicy()
		levels, rules := k.Edict().ApplyRestrictions(overlay)
		mode := k.Edict().AskPolicy()
		if levels+rules == 0 && mode == before {
			return "", nil
		}
		desc := fmt.Sprintf("; restrictions kept (%d level(s), %d deny rule(s)", levels, rules)
		if mode != before {
			desc += "; mode=" + mode.String()
		}
		return desc + ")", nil
	}
	levels, rules := k.Edict().ApplyOverlay(overlay)
	desc := fmt.Sprintf("; durable=on (restored %d level(s), %d deny rule(s)", levels, rules)
	if overlay.Mode != nil {
		// A restored mode overrides the boot AskPolicy — call it out so
		// the banner's mode label isn't silently stale.
		desc += "; mode=" + overlay.Mode.String()
	}
	return desc + ")", nil
}

// replayPolicyOverlay folds the journaled policy changes; with keptOnly, those
// that edict.KeptChanges lets through.
func replayPolicyOverlay(k *kernelruntime.Kernel, keptOnly bool) (edict.PolicyOverlay, error) {
	// Compaction (M95): if a snapshot exists, seed the fold with its collapsed
	// changes and replay only the journal events recorded AFTER it. ProjectPolicyChanges
	// is resumable (snapshot.ToChanges + later changes folds to the same overlay as the
	// full history), so this is equivalent to the uncompacted replay.
	//
	// Integrity (M176): the snapshot is trusted ONLY when its content hash equals the
	// latest journaled policy.compacted hash, binding it to the tamper-evident journal.
	// A corrupt snapshot, one edited on disk to loosen policy, or one predating the
	// binding fails this check and is ignored — the journal (the source of truth) is
	// folded in full instead.
	snap, serr := edict.LoadOverlaySnapshot(overlaySnapshotPath(k))
	if serr != nil {
		snap = nil
	}

	type seqChange struct {
		seq int64
		ch  edict.PolicyChange
	}
	var all []seqChange
	var journaledHash string // latest policy.compacted content hash
	err := k.Journal().RangeKinds(func(ev *event.Event) error {
		switch ev.Kind {
		case event.KindPolicyChanged:
			var ch edict.PolicyChange
			// A single malformed historical payload must not wedge boot; skip it
			// (ProjectPolicyChanges also skips malformed content).
			if json.Unmarshal(ev.Payload, &ch) == nil {
				all = append(all, seqChange{ev.Seq, ch})
			}
		case event.KindPolicyCompacted:
			var p struct {
				ContentHash string `json:"content_hash"`
			}
			if json.Unmarshal(ev.Payload, &p) == nil {
				journaledHash = p.ContentHash // last one wins
			}
		}
		return nil
	}, event.KindPolicyChanged, event.KindPolicyCompacted)
	if err != nil {
		return edict.PolicyOverlay{}, err
	}

	var changes []edict.PolicyChange
	fromSeq := int64(-1)
	// A snapshot does not tell which changes are kept; the journal does.
	if !keptOnly && snap != nil && journaledHash != "" && snap.ContentHash() == journaledHash {
		changes = append(changes, snap.Changes...)
		fromSeq = snap.ThroughSeq
	}
	for _, sc := range all {
		if sc.seq > fromSeq {
			changes = append(changes, sc.ch)
		}
	}
	if keptOnly {
		changes = edict.KeptChanges(changes)
	}
	if k.Edict().Guarded() {
		changes = edict.GuardedChanges(changes)
	}
	return edict.ProjectPolicyChanges(changes), nil
}
func overlaySnapshotPath(k *kernelruntime.Kernel) string {
	return filepath.Join(k.BaseDir(), "runtime", edict.OverlaySnapshotFile)
}
