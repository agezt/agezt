// SPDX-License-Identifier: MIT

package memoryapi

import (
	"cmp"
	"slices"
	"strings"
	"unicode/utf8"
)

const (
	// knownRunes bounds what a run is told of memory beside the records that fit its
	// words: about five hundred tokens.
	knownRunes = 2000
	// knownRecordRunes leaves out long records; a search finds them.
	knownRecordRunes = 300
)

// Known picks the short facts and preferences that a run is told whatever it is about, so
// that "who am I?" is answered from "the user's name is Deniz", and in any language. taken
// holds the ids that the run gets already. more is how many usable records stay out.
//
// What the owner wrote comes first, then preferences, then what was seen last. Summaries
// that the daemon makes of runs by itself stay out: they are many and about one task.
func Known(records []Record, scope string, taken map[string]bool, nowMS int64) (known []Record, more int) {
	var pool []Record
	for _, r := range records {
		if s := r.Tags["scope"]; !r.Usable(nowMS) || s != "" && s != scope || taken[r.ID] || r.Tags["source"] == "profile" {
			continue
		}
		short := utf8.RuneCountInString(r.Subject)+utf8.RuneCountInString(r.Content) <= knownRecordRunes
		if !short || r.Tags["source"] == "distill" || r.Type != TypeFact && r.Type != TypePreference && r.Type != TypeRelation {
			more++
			continue
		}
		pool = append(pool, r)
	}
	rank := func(r Record) int {
		switch {
		case r.AddedBy == "operator":
			return 0
		case r.Type == TypePreference:
			return 1
		}
		return 2
	}
	slices.SortStableFunc(pool, func(a, b Record) int {
		return cmp.Or(rank(a)-rank(b), cmp.Compare(b.LastSeenMS, a.LastSeenMS), strings.Compare(a.ID, b.ID))
	})
	left := knownRunes
	for i, r := range pool {
		left -= utf8.RuneCountInString(r.Subject) + utf8.RuneCountInString(r.Content)
		if left < 0 {
			return known, more + len(pool) - i
		}
		known = append(known, r)
	}
	return known, more
}
