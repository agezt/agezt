// SPDX-License-Identifier: MIT

// Package journal is the append-only, BLAKE3-hash-chained event log
// that backs the entire system. Segments are 64 MiB JSONL with
// per-event ULIDs and a chained hash. An in-memory index, built during
// Open's recovery scan and maintained by Append, maps seq to its segment
// offset and length, event id to seq, correlation to its seqs, and a
// spawned child correlation to its parent; the provenance queries
// (Why, Causes, ParentOf), FoldTools and Tail answer from it with
// targeted reads instead of full scans, and fall back to the sequential
// scan when the index is incomplete, when the on-disk segment sizes
// diverge from what the index recorded (an outside modification), or
// when a fetched record disagrees with it. Range and Verify remain full
// scans by design, and there is still
// no persistent sidecar index (that part of W1.6b stays deferred: the
// in-memory index is rebuilt by the scan Open already had to run). The
// journal is the source of truth for replay, revert, and the projection
// of state; the mutable state store (kernel/state) is a read cache, not
// an alternative record (DECISIONS B0c).
//
// Open recovers the head hash by scanning and verifying every segment.
// A torn final line (a crash mid-write) is truncated away. A corrupt
// record in the middle of the chain is quarantined, not fatal (owner
// decision 5.6): the suffix from that record on is moved to
// *.quarantined-<UTC> files, the chain resumes from the last verified
// event, and a journal.recovered event records the gap (see Recovery).
// Options.FailOnCorruption keeps the old fail-closed behaviour for
// offline tools.
package journal
