// SPDX-License-Identifier: MIT

package memory

// Memory search + scoring: Scored type + Search + keywordOverlap +
// recencyFactor + tokenize. Carved out of memory.go during the Day
// 192 god-file split so the main file can stay focused on the
// Record type + accessors + content addressing, and the store file
// can stay focused on the CRUD methods.
// Public API unchanged.

import (
	"math"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Scored is a record paired with its retrieval score.
//
// The row lives in the CONTRACT (W3.57): the context selector and the
// kernel's prompt builder rank the hits, and they may not name this module.
// (The alias itself lives in memory.go, with the other rows.)

// Search ranks the usable records in rs against query and returns the top
// `limit` by score (descending). A record scores on keyword overlap between
// the query tokens and the record's subject+content+tags, weighted by
// confidence and recency. Records with zero keyword overlap are excluded, as
// are tombstoned, superseded, suspended, and expired records.
//
// Ranking is a pure function of (rs, query, limit, nowMS): given the same
// inputs it returns the same ordering, with ties broken by LastSeenMS
// (newer first) then id — so callers and tests get stable output.
//
// nowMS is the reference time for the recency factor; callers pass the
// current wall clock (tests pass a fixed value).
func Search(rs []Record, query string, limit int, nowMS int64) []Scored {
	qTokens := tokenize(query)
	out := make([]Scored, 0, len(rs))
	if len(qTokens) == 0 {
		return out
	}
	usable := make([]Record, 0, len(rs))
	for _, r := range rs {
		if r.Usable(nowMS) {
			usable = append(usable, r)
		}
	}
	matches := matchWords(qTokens, usable)
	for i, r := range usable {
		match := matches[i]
		if match == 0 {
			continue
		}
		conf := r.Confidence
		if conf <= 0 {
			conf = 0.5 // never zero-out a hit purely on missing confidence
		}
		score := match * (0.5 + conf) * recencyFactor(r.LastSeenMS, nowMS)
		out = append(out, Scored{Record: r, Score: score})
	}
	sortScored(out)
	if limit > 0 && len(out) > limit {
		out = out[:limit]
	}
	return out
}

// commonFrom is the number of records from which on a word that most of them hold ("the",
// "user") says nothing about any of them.
const commonFrom = 8

// matchWords gives, for each record, how well the words of a query fit its text (subject,
// content and tags: searchText, shared with the embedder). A word counts more the fewer
// records hold it, so one rare word outranks several that are everywhere. A record that
// the only word of a query names counts 1.
func matchWords(qTokens []string, rs []Record) []float64 {
	texts := make([][]string, len(rs))
	for i, r := range rs {
		texts[i] = tokenize(searchText(r))
	}
	out := make([]float64, len(rs))
	seen := make(map[string]struct{}, len(qTokens))
	for _, q := range qTokens {
		if _, dup := seen[q]; dup {
			continue
		}
		seen[q] = struct{}{}
		var in []int
		for i, words := range texts {
			if slices.ContainsFunc(words, func(w string) bool { return sameWord(q, w) }) {
				in = append(in, i)
			}
		}
		if len(in) == 0 || len(rs) >= commonFrom && len(in) > len(rs)/2 {
			continue
		}
		weight := math.Log2(1 + float64(len(rs))/float64(len(in)))
		for _, i := range in {
			out[i] += weight
		}
	}
	return out
}

// sameWord takes "drink" and "drinks", or Turkish "servis" and "servisler", as one word:
// one begins with the other and at most four letters follow.
func sameWord(a, b string) bool {
	if a == b {
		return true
	}
	if len(a) > len(b) {
		a, b = b, a
	}
	return utf8.RuneCountInString(a) >= 4 && strings.HasPrefix(b, a) &&
		utf8.RuneCountInString(b)-utf8.RuneCountInString(a) <= 4
}

// recencyFactor decays with age: 1.0 for "now", a half after a month, never
// reaching 0. A record never drops out of
// retrieval on recency alone — it only loses ranking weight.
func recencyFactor(lastSeenMS, nowMS int64) float64 {
	ageMS := nowMS - lastSeenMS
	if ageMS <= 0 {
		return 1.0
	}
	const dayMS = 24 * 60 * 60 * 1000
	ageDays := float64(ageMS) / float64(dayMS)
	return 1.0 / (1.0 + ageDays/30)
}

// dotless makes one letter of the Turkish i's. Lowercasing "İ" gives an i and a separate
// dot, which would cut "İzmir" into two words.
var dotless = strings.NewReplacer("İ", "i", "ı", "i")

// tokenize lowercases s and splits on any non-alphanumeric rune, dropping
// empties and 1-character tokens (noise). Stable and dependency-free.
func tokenize(s string) []string {
	fields := strings.FieldsFunc(strings.ToLower(dotless.Replace(s)), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsNumber(r)
	})
	out := fields[:0]
	for _, f := range fields {
		if len(f) <= 1 {
			continue
		}
		out = append(out, f)
	}
	return out
}
