// SPDX-License-Identifier: MIT

package memoryapi

// Provenance: the memory rows (W3.57). The knowledge module's records,
// their types, their evidence classes and the write spec moved HERE, with
// the rules that judge a record — because a Go type alias cannot carry
// methods: "is this record usable?" is a rule about the row, and a rule that
// stayed with the implementation could not be reached by the layers above.
//
// What did NOT move, and why:
//
//   - ContentID and ScopedID stay in the module: they hash with BLAKE3, and
//     the contract layer may not name a third-party package (principle P4).
//     No layer above the module computes an id — the module does, and stores
//     it on the row.
//   - the ranking and the vector maths stay in the module: no layer above it
//     asks for a search or an embedding. A rule that nobody above needs has
//     no business in the shared vocabulary.
//
// The record's fields and their JSON tags are unchanged: the on-disk file and
// the `--json` shapes stay compatible across releases.

import "errors"

// Type is the canonical memory-record discriminator. The set mirrors
// SPEC-05 §2 MemoryType, minus SKILL_REF (skills land with Forge).
type Type string

const (
	TypeFact        Type = "FACT"        // a durable fact worth recalling
	TypeSummary     Type = "SUMMARY"     // a distilled summary of work done
	TypeRelation    Type = "RELATION"    // a relation between entities
	TypePreference  Type = "PREFERENCE"  // a stated/learned user preference
	TypeObservation Type = "OBSERVATION" // something noticed, lower confidence
)

// DefaultType is used when a writer leaves the type unset.
const DefaultType = TypeFact

// validTypes is the membership set for ValidType.
var validTypes = map[Type]struct{}{
	TypeFact: {}, TypeSummary: {}, TypeRelation: {},
	TypePreference: {}, TypeObservation: {},
}

// ValidType reports whether t is one of the known memory types.
func ValidType(t Type) bool {
	_, ok := validTypes[t]
	return ok
}

// Evidence records how a memory entered the store. It is deliberately
// orthogonal to Type: "OBSERVATION" as a Type means the content is a note;
// EvidenceObserved means the note was grounded in a direct observation.
type Evidence string

const (
	EvidenceUnknown    Evidence = ""
	EvidenceObserved   Evidence = "observed"
	EvidenceInferred   Evidence = "inferred"
	EvidenceCurated    Evidence = "curated"
	EvidenceConstraint Evidence = "constraint"
)

// ErrRecordNotFound is returned when a record id names nothing in the store.
//
// The sentinel lives in the contract because the layers above the module
// compare against it, and they may not name the module.
var ErrRecordNotFound = errors.New("memory: record not found")

// ErrEmptyContent is returned by callers that try to store a record with no
// content; the manager validates before reaching the store, but the store
// guards too.
var ErrEmptyContent = errors.New("memory: empty content")

// Record is one unit of memory. Field order is not load-bearing (records are
// not part of the event hash chain), but the JSON tags are stable so the
// on-disk file and the CLI/`--json` shape stay compatible across releases.
type Record struct {
	// ID is content-addressed: hex(BLAKE3(type \0 subject \0 content)).
	ID string `json:"id"`
	// Type classifies the knowledge (FACT, SUMMARY, ...).
	Type Type `json:"type"`
	// Subject is the entity/topic this is about (used for retrieval).
	Subject string `json:"subject"`
	// Content is the text the model sees when this record is injected.
	Content string `json:"content"`
	// Tags are free-form labels (e.g. source=distill, project=lictor).
	Tags map[string]string `json:"tags,omitempty"`
	// SourceEvent is the journal event id that produced this record —
	// provenance for `agt why`.
	SourceEvent string `json:"source_event,omitempty"`
	// AddedBy / UpdatedBy record WHO wrote this (M851): the acting agent's slug,
	// or "operator" for a direct console/CLI write, or "distill" for an
	// auto-distilled summary. AddedBy is first-writer-wins (preserved on
	// reinforce, like SourceEvent); UpdatedBy is the most recent writer. Empty on
	// legacy records written before provenance.
	AddedBy   string `json:"added_by,omitempty"`
	UpdatedBy string `json:"updated_by,omitempty"`
	// Confidence is 0..1; ranking weights it and it can strengthen on
	// re-observation. Defaults to 1.0 for explicit writes.
	Confidence float64 `json:"confidence"`
	// Evidence distinguishes observed, inferred, curated, and constraint-like
	// memories. Retrieval treats this as metadata, not as truth authority.
	Evidence Evidence `json:"evidence,omitempty"`
	// CreatedMS / LastSeenMS drive recency in ranking and decay.
	CreatedMS  int64 `json:"created_ms"`
	LastSeenMS int64 `json:"last_seen_ms"`
	// HalfLifeMS is the mechanical expiration budget. Once LastSeenMS+HalfLifeMS
	// is in the past, the record is retained but barred from active use until it
	// is reconstructed/reinforced.
	HalfLifeMS int64 `json:"half_life_ms,omitempty"`
	// SuspendedMS marks a record that failed an epistemic hygiene check. It is
	// retained and gettable, but excluded from recall/search.
	SuspendedMS     int64  `json:"suspended_ms,omitempty"`
	SuspendedReason string `json:"suspended_reason,omitempty"`
	// SupersededBy points at a newer record when this one was replaced
	// (soft update — the old record is retained, not edited away).
	SupersededBy string `json:"superseded_by,omitempty"`
	// Tombstoned marks a soft-forgotten record: excluded from recall but
	// retained on disk and in the journal (reversibility).
	Tombstoned bool `json:"tombstoned,omitempty"`
}

// Active reports whether the record should participate in retrieval:
// neither forgotten nor superseded.
func (r Record) Active() bool { return !r.Tombstoned && r.SupersededBy == "" }

// Suspended reports whether the record is explicitly barred from active use.
func (r Record) Suspended() bool { return r.SuspendedMS > 0 }

// Expired reports whether the record's reconstruction budget has elapsed.
// A zero HalfLifeMS means legacy/no-expiry records remain usable.
func (r Record) Expired(nowMS int64) bool {
	// Before 2027 the owner's own records got 180 days by default. They do not expire.
	const oldOwnerDefaultMS = 180 * 24 * 60 * 60 * 1000
	if r.AddedBy == "operator" && r.HalfLifeMS == oldOwnerDefaultMS && r.Evidence == EvidenceCurated {
		return false
	}
	return r.HalfLifeMS > 0 && nowMS > r.LastSeenMS+r.HalfLifeMS
}

// Usable reports whether the record may participate in retrieval at nowMS.
func (r Record) Usable(nowMS int64) bool {
	return r.Active() && !r.Suspended() && !r.Expired(nowMS)
}

// Scored is a record paired with its retrieval score.
type Scored struct {
	Record Record  `json:"record"`
	Score  float64 `json:"score"`
}

// RememberSpec is the input to a write.
type RememberSpec struct {
	Type       Type
	Subject    string
	Content    string
	Tags       map[string]string
	Confidence float64
	Evidence   Evidence
	HalfLifeMS int64
	// Actor records WHO is writing (M851): the acting agent's slug, or
	// "operator"/"distill" for non-agent writes. Stored as AddedBy (first writer)
	// and UpdatedBy (latest writer) on the record. Empty leaves provenance unset.
	Actor string
	// Force bypasses long-term retention filtering. Operator/control-plane writes
	// set this because they are explicit curation; automatic and agent writes do
	// not.
	Force bool
}
