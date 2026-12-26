// SPDX-License-Identifier: MIT

package memoryapi

import (
	"fmt"
	"testing"
)

func TestKnownOrderAndBounds(t *testing.T) {
	const now = 1_000_000
	rec := func(id string, typ Type, by string, seen int64) Record {
		return Record{ID: id, Type: typ, Subject: id, Content: "short", AddedBy: by, Confidence: 1, LastSeenMS: seen}
	}
	distilled := rec("run", TypeFact, "distill", now)
	distilled.Tags = map[string]string{"source": "distill"}
	forgotten := rec("gone", TypeFact, "operator", now)
	forgotten.Tombstoned = true
	got, more := Known([]Record{
		rec("agent", TypeFact, "agent", now), rec("pref", TypePreference, "agent", 1), rec("mine", TypeFact, "operator", 1),
		distilled, forgotten, rec("taken", TypeFact, "operator", now),
	}, "", map[string]bool{"taken": true}, now)
	order := ""
	for _, r := range got {
		order += r.ID + " "
	}
	if order != "mine pref agent " || more != 1 {
		t.Errorf("got %q, %d more", order, more)
	}
	var many []Record
	for i := range 500 {
		many = append(many, rec(fmt.Sprintf("record-%03d", i), TypeFact, "agent", now))
	}
	got, more = Known(many, "", nil, now)
	if len(got) == 0 || len(got) > knownRunes/15 || len(got)+more != 500 {
		t.Errorf("%d shown, %d more", len(got), more)
	}
}
