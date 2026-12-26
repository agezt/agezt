// SPDX-License-Identifier: MIT

package journal

import (
	"cmp"
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/event"
	corejournal "github.com/agezt/agezt/kernel/journal"
)

const (
	defaultGrepLimit = 100
	maxGrepLimit     = 10_000
)

// MaxExportN bounds how many events one export bundles. An export is meant to
// be complete, so it sits far above the tail and grep caps; it is only a memory
// backstop, and a hit is reported as truncated rather than cut silently.
const MaxExportN = 200_000

type ExportOutput struct {
	Events      []*event.Event `json:"events"`
	Count       int            `json:"count"`
	FirstSeq    int64          `json:"first_seq"`
	LastSeq     int64          `json:"last_seq"`
	HeadSeq     int64          `json:"head_seq"`
	HeadHash    string         `json:"head_hash"`
	Truncated   bool           `json:"truncated"`
	Correlation string         `json:"correlation"`
}

type wireExport struct {
	Events      []wireEvent `json:"events"`
	Count       int         `json:"count"`
	FirstSeq    int64       `json:"first_seq"`
	LastSeq     int64       `json:"last_seq"`
	HeadSeq     int64       `json:"head_seq"`
	HeadHash    string      `json:"head_hash"`
	Truncated   bool        `json:"truncated"`
	Correlation string      `json:"correlation"`
}

// errStopWalk short-circuits Range without being mistaken for an I/O error.
var errStopWalk = errors.New("stop walk")

// matchesPattern reports whether the lowercased pattern appears in the kind,
// subject, actor, correlation or raw payload of the event.
func matchesPattern(e *event.Event, pattern string) bool {
	for _, field := range []string{string(e.Kind), e.Subject, e.Actor, e.CorrelationID} {
		if strings.Contains(strings.ToLower(field), pattern) {
			return true
		}
	}
	return len(e.Payload) > 0 && strings.Contains(strings.ToLower(string(e.Payload)), pattern)
}

// Grep gives the newest events that match every given filter, in the journal's order:
// exact kind, subject, actor and correlation, plus a case-insensitive pattern. It
// reads backwards and stops once limit matches accumulate.
func (s *Service) Grep(_ context.Context, in opapi.JournalGrepRequest) (EventsOutput, error) {
	pattern, kind, subject, actor, corr := strings.ToLower(in.Pattern), in.Kind, in.Subject, in.Actor, in.CorrelationID
	limit := min(max(opapi.LimitValue(in.Limit, defaultGrepLimit), 1), maxGrepLimit)
	head, _ := s.head()
	matches := make([]*event.Event, 0, limit)
	match := func(e *event.Event) bool {
		if kind != "" && string(e.Kind) != kind ||
			subject != "" && e.Subject != subject ||
			actor != "" && e.Actor != actor ||
			corr != "" && e.CorrelationID != corr ||
			pattern != "" && !matchesPattern(e, pattern) {
			return true
		}
		matches = append(matches, e)
		return len(matches) < limit
	}
	var err error
	if corr != "" {
		err = s.journal.RangeRun(corr, match)
	} else {
		// Any exact filter lets the reader skip the other events undecoded.
		err = s.journal.RangeBack(cmp.Or(subject, actor, kind), 0, match)
	}
	if err != nil {
		return EventsOutput{}, err
	}
	slices.Reverse(matches)
	return EventsOutput{Events: matches, Count: len(matches), Head: head}, nil
}

// Export bundles every event, optionally since now-since_ms and scoped to one
// correlation, with hashes intact and the chain head at export time, so the
// bundle can be verified offline. A correlation scope is deliberately
// non-contiguous.
func (s *Service) Export(_ context.Context, in opapi.JournalExportRequest) (ExportOutput, error) {
	var cutoff int64
	if since := int64(in.SinceMS.Number()); since > 0 {
		cutoff = s.now().UnixMilli() - since
	}
	corr := in.Correlation
	out := ExportOutput{Events: make([]*event.Event, 0, 256), FirstSeq: -1, LastSeq: -1, Correlation: corr}
	rawHeadSeq, headHash := s.journal.Head()
	out.HeadSeq, out.HeadHash = max(rawHeadSeq, 0), headHash
	hasHead := headHash != ""
	if hasHead && rawHeadSeq < 0 {
		return out, nil
	}
	add := func(e *event.Event) error {
		if hasHead && e.Seq > rawHeadSeq {
			return errStopWalk
		}
		if corr != "" {
			if cutoff > 0 && e.TSUnixMS < cutoff || e.CorrelationID != corr {
				return nil
			}
		} else if out.FirstSeq < 0 && cutoff > 0 && e.TSUnixMS < cutoff {
			return nil
		}
		if len(out.Events) >= s.exportCap {
			out.Truncated = true
			return errStopWalk
		}
		if out.FirstSeq < 0 {
			out.FirstSeq = e.Seq
		}
		out.LastSeq = e.Seq
		out.Events = append(out.Events, e)
		return nil
	}
	var err error
	if corr != "" {
		err = corejournal.RangeText(s.journal, add, corr)
	} else {
		started := false
		err = corejournal.RangeStamps(s.journal, func(e corejournal.Stamp) bool {
			if hasHead && e.Seq > rawHeadSeq {
				return false
			}
			if !started {
				if cutoff > 0 && e.TSUnixMS < cutoff {
					return false
				}
				started = true
			}
			return true
		}, add)
	}
	if err != nil && !errors.Is(err, errStopWalk) {
		return ExportOutput{}, err
	}
	out.Count = len(out.Events)
	return out, nil
}
