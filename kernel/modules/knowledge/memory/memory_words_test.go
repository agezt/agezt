// SPDX-License-Identifier: MIT

package memory

import (
	"fmt"
	"testing"
)

func TestSearchTakesFormsOfAWordAndPrefersRareWords(t *testing.T) {
	rec := func(id, content string, seen int64) Record {
		return Record{ID: id, Type: TypeFact, Subject: id, Content: content, Confidence: 1, LastSeenMS: seen}
	}
	const day = 24 * 60 * 60 * 1000
	now := int64(400 * day)
	rs := []Record{rec("tea", "The user drinks tea", now-14*day)}
	if got := Search(rs, "what do I drink?", 5, now); len(got) != 1 {
		t.Fatalf("drink does not find drinks: %v", got)
	}
	for i := range 20 {
		rs = append(rs, rec(fmt.Sprintf("n%02d", i), "The user has a note about the garden", now))
	}
	got := Search(rs, "what does the user drink?", 5, now)
	if len(got) == 0 || got[0].Record.ID != "tea" {
		t.Errorf("a two-week-old fact lost to filler words: %v", got)
	}
	if len(got) > 1 {
		t.Errorf("filler words matched: %d hits", len(got))
	}
}
