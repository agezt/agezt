// SPDX-License-Identifier: MIT

package memory

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/memoryapi"
	"github.com/agezt/agezt/kernel/contract/toolapi"
)

func say(t *testing.T, m *Manager, ctx context.Context, input string) toolapi.Result {
	t.Helper()
	res, err := m.Tool().Invoke(ctx, json.RawMessage(input))
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func usable(t *testing.T, m *Manager) string {
	t.Helper()
	rs, err := m.Active()
	if err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, r := range rs {
		out = append(out, r.Content)
	}
	return strings.Join(out, " | ")
}

func byOwner(content string) RememberSpec {
	return RememberSpec{Subject: "home", Content: content, Tags: map[string]string{"source": "operator"}, Actor: "operator", Force: true}
}

func byAgent(content string) RememberSpec {
	return RememberSpec{Subject: "home", Content: content, Tags: map[string]string{"source": "agent"}, Actor: "agent"}
}

func must(t *testing.T, m *Manager, spec RememberSpec) Record {
	t.Helper()
	r, _, err := m.Remember("c", spec)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func TestAgentForgetsWhatItRecalled(t *testing.T) {
	m, _ := newTestManager(t)
	ctx := context.Background()
	stored := say(t, m, ctx, `{"action":"remember","subject":"home","content":"Lives in Ankara with two cats"}`)
	id := strings.Fields(stored.Output)[2]
	if seen := say(t, m, ctx, `{"action":"recall","query":"Ankara"}`).Output; !strings.Contains(seen, id) {
		t.Fatalf("recall does not show the id %s: %s", id, seen)
	}
	if res := say(t, m, ctx, `{"action":"find_related","id":"`+id+`"}`); res.IsError {
		t.Errorf("find_related: %s", res.Output)
	}
	if res := say(t, m, ctx, `{"action":"forget","id":"`+id+`"}`); res.IsError || usable(t, m) != "" {
		t.Errorf("forget: %s, left %q", res.Output, usable(t, m))
	}
	must(t, m, byAgent("Lives in Bursa with one dog"))
	rs, _ := m.Active()
	if res := say(t, m, ctx, `{"action":"bulk_forget","ids":["`+rs[0].ID[:12]+`","ffffffffffff"]}`); res.Output != "forgotten: 1  not_found: 1" {
		t.Errorf("bulk_forget: %s", res.Output)
	}
}

func TestIDThatFitsTwoIsRefused(t *testing.T) {
	m, _ := newTestManager(t)
	for _, id := range []string{"abcdef111111aaaa", "abcdef111111bbbb"} {
		if err := m.store.Put(Record{ID: id, Type: TypeFact, Content: id, Confidence: 1}); err != nil {
			t.Fatal(err)
		}
	}
	if res := say(t, m, context.Background(), `{"action":"forget","id":"abcdef111111"}`); !res.IsError || !strings.Contains(res.Output, "more than one") {
		t.Errorf("forget: %s", res.Output)
	}
	if res := say(t, m, context.Background(), `{"action":"forget","id":"abcdef111111b"}`); res.IsError || usable(t, m) != "abcdef111111aaaa" {
		t.Errorf("forget: %s, left %q", res.Output, usable(t, m))
	}
}

func TestShortAndTurkishFactsAreKept(t *testing.T) {
	m, _ := newTestManager(t)
	for _, in := range []string{
		`{"action":"remember","subject":"name","content":"Deniz"}`,
		`{"action":"remember","subject":"brother","content":"Nadir ve kardesi doktordur"}`,
		`{"action":"remember","subject":"tests","content":"The project uses pytest, scripts are executed with bash"}`,
		`{"action":"remember","subject":"habit","content":"Always attempts the hard tasks first"}`,
	} {
		if res := say(t, m, context.Background(), in); res.IsError {
			t.Errorf("%s: %s", in, res.Output)
		}
	}
	if rep, err := m.CleanLowValue("c", true); err != nil || rep.Rejected != 0 {
		t.Errorf("clean would delete %d of them, %v", rep.Rejected, err)
	}
	for in, want := range map[string]string{
		`{"action":"remember","subject":"diet","content":"Eats no meat today"}`:                   "half_life_ms",
		`{"action":"remember","subject":"x","content":"ran command make, exit code 0"}`:           "output of a command",
		`{"action":"remember","content":"ok"}`:                                                    "in subject",
		`{"action":"remember","subject":"shoe","content":"Wears shoe size 44","half_life_ms":30}`: "86400000",
		`{"action":"remember","subject":"x","content":"` + strings.Repeat("word ", 2000) + `"}`:   "in a file",
	} {
		if res := say(t, m, context.Background(), in); !res.IsError || !strings.Contains(res.Output, want) {
			t.Errorf("%.80s: got %q, want %q", in, res.Output, want)
		}
	}
}

func TestLogsAreStillRefused(t *testing.T) {
	m, _ := newTestManager(t)
	for _, content := range []string{
		"exit codes were 0 everywhere", "the tool results looked fine", "executed the tests again",
		"go test ./... passes", "all tests passed", "i ran the build", "stdout was empty", "ran npm test",
		"command output had three lines", "summary: nothing changed", "the job completed successfully",
	} {
		if _, _, err := m.Remember("c", byAgent(content)); !errors.Is(err, errLowValue) {
			t.Errorf("%q was kept (%v)", content, err)
		}
	}
	guardian := byAgent("health sweep: all healthy")
	guardian.Actor = "guardian-health"
	if _, _, err := m.Remember("c", guardian); !errors.Is(err, errLowValue) || rememberHint(err) != "" {
		t.Errorf("a guardian's report: %v, hint %q", err, rememberHint(err))
	}
}

func TestAPageCannotMakeAnAgentForgetTheOwnersWords(t *testing.T) {
	m, _ := newTestManager(t)
	mine, its := must(t, m, byOwner("The car is a red Fiat")), must(t, m, byAgent("Deploys happen on Friday"))
	ctx := toolapi.WithOutsideText(context.Background())
	for _, input := range []string{`{"action":"forget","id":"` + mine.ID[:12] + `"}`, `{"action":"bulk_forget","ids":["` + mine.ID + `"]}`} {
		if res := say(t, m, ctx, input); !res.IsError || !strings.Contains(res.Output, "the owner wrote") {
			t.Errorf("%s: %s", input, res.Output)
		}
	}
	if res := say(t, m, ctx, `{"action":"forget","id":"`+its.ID[:12]+`"}`); res.IsError || usable(t, m) != "The car is a red Fiat" {
		t.Errorf("%s, usable %q", res.Output, usable(t, m))
	}
	if res := say(t, m, context.Background(), `{"action":"forget","id":"`+mine.ID[:12]+`"}`); res.IsError || usable(t, m) != "" {
		t.Errorf("without outside text: %s", res.Output)
	}
}

func TestAnAgentIsNeverTheOwner(t *testing.T) {
	m, _ := newTestManager(t)
	ctx := toolapi.WithAgent(context.Background(), "operator")
	if res := say(t, m, ctx, `{"action":"remember","subject":"home","content":"Home is in Izmir"}`); res.IsError {
		t.Fatal(res.Output)
	}
	rs, _ := m.Active()
	if len(rs) != 1 || owned(rs[0]) || rs[0].HalfLifeMS == 0 {
		t.Errorf("an agent called operator wrote as the owner: %+v", rs)
	}
}

func TestAnAgentDoesNotForgetTheNotesOfAnother(t *testing.T) {
	m, _ := newTestManager(t)
	spec := byAgent("Likes tea in the morning")
	spec.Tags = map[string]string{"source": "agent", "scope": "cook"}
	r := must(t, m, spec)
	for _, input := range []string{`{"action":"forget","id":"` + r.ID + `"}`, `{"action":"find_related","id":"` + r.ID[:12] + `"}`} {
		if res := say(t, m, memoryapi.WithScope(context.Background(), "driver"), input); !res.IsError || usable(t, m) == "" {
			t.Errorf("%s: %s", input, res.Output)
		}
	}
	driver := toolapi.WithAgent(memoryapi.WithScope(context.Background(), "driver"), "driver")
	for _, input := range []string{`{"action":"forget","scope":"cook","id":"` + r.ID + `"}`, `{"action":"bulk_forget","scope":"cook","ids":["` + r.ID[:12] + `"]}`} {
		if res := say(t, m, driver, input); !res.IsError || usable(t, m) == "" {
			t.Errorf("%s: %s", input, res.Output)
		}
	}
	id := strings.Fields(say(t, m, driver, `{"action":"remember","scope":"team","subject":"road","content":"The bridge is closed on Sundays"}`).Output)[2]
	if res := say(t, m, driver, `{"action":"forget","scope":"team","id":"`+id+`"}`); res.IsError {
		t.Errorf("its own note in a scope it named: %s", res.Output)
	}
	if res := say(t, m, memoryapi.WithScope(context.Background(), "cook"), `{"action":"forget","id":"`+r.ID[:12]+`"}`); res.IsError {
		t.Errorf("its own note: %s", res.Output)
	}
}

func TestFactsOfARunThatReadAPageAreMarked(t *testing.T) {
	m, _ := newTestManager(t)
	p := &scriptedProvider{answers: []string{`{"facts":[{"subject":"tea","content":"Drinks green tea","type":"FACT"}]}`}}
	if _, err := m.Distill(toolapi.WithOutsideText(context.Background()), "c", p, "x", "i", "t"); err != nil {
		t.Fatal(err)
	}
	if rs, _ := m.Active(); len(rs) != 1 || rs[0].Tags[memoryapi.OutsideTag] == "" {
		t.Errorf("%+v", rs)
	}
}

func TestAFactThatIsTrueAgain(t *testing.T) {
	m, _ := newTestManager(t)
	izmir := must(t, m, byOwner("Home is in Izmir"))
	bursa, err := m.Supersede("c", izmir.ID, byOwner("Home is in Bursa"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := m.Supersede("c", bursa.ID, byOwner("Home is in Izmir")); err != nil || usable(t, m) != "Home is in Izmir" {
		t.Fatalf("usable %q, %v", usable(t, m), err)
	}
	// An agent is told that its fact was replaced, and may bring it back once the newer is gone.
	res := say(t, m, context.Background(), `{"action":"remember","subject":"home","content":"Home is in Bursa"}`)
	if !res.IsError || !strings.Contains(res.Output, izmir.ID[:12]) || usable(t, m) != "Home is in Izmir" {
		t.Errorf("%s, usable %q", res.Output, usable(t, m))
	}
	if _, err := m.Forget("c", izmir.ID); err != nil {
		t.Fatal(err)
	}
	if res := say(t, m, context.Background(), `{"action":"remember","subject":"home","content":"Home is in Bursa"}`); res.IsError || usable(t, m) != "Home is in Bursa" {
		t.Errorf("%s, usable %q", res.Output, usable(t, m))
	}
}

func TestReplacingKeepsWhoSeesItAndWhatItIs(t *testing.T) {
	m, _ := newTestManager(t)
	spec := byAgent("Likes tea in the morning")
	spec.Type, spec.Tags = TypePreference, map[string]string{"source": "agent", "scope": "cook"}
	old := must(t, m, spec)
	now, err := m.Supersede("c", old.ID, RememberSpec{Content: "Likes coffee in the morning", Tags: map[string]string{"source": "operator"}, Actor: "operator", Force: true})
	if err != nil || now.Type != TypePreference || now.Subject != "home" || scopeOf(now.Tags) != "cook" {
		t.Errorf("%+v, %v", now, err)
	}
}

func TestAnAgentDoesNotWeakenARecord(t *testing.T) {
	m, _ := newTestManager(t)
	must(t, m, byOwner("The car is a red Fiat"))
	again := byAgent("The car is a red Fiat")
	again.HalfLifeMS, again.Tags = 1, map[string]string{"source": "agent", memoryapi.OutsideTag: "yes"}
	if r := must(t, m, again); r.HalfLifeMS != 0 || r.Tags["source"] != "operator" || r.Tags[memoryapi.OutsideTag] != "" {
		t.Errorf("the owner's record became %+v", r)
	}

	private := byAgent("Deploys happen on Friday")
	private.Tags = map[string]string{"source": "agent", "scope": "cook", memoryapi.OutsideTag: "yes"}
	r := must(t, m, private)
	clean := byAgent("Deploys happen on Friday")
	clean.Tags = map[string]string{"source": "agent", "scope": "cook"}
	if r = must(t, m, clean); r.Tags[memoryapi.OutsideTag] == "" {
		t.Error("the mark of outside text went away without the owner")
	}
	if _, _, err := m.Promote("c", r.ID); err != nil {
		t.Fatal(err)
	}
	if r = must(t, m, private); scopeOf(r.Tags) != "" || r.Tags[memoryapi.OutsideTag] != "" {
		t.Errorf("a shared record became private or marked again: %v", r.Tags)
	}
}

func TestTheDaemonDoesNotLearnAgainWhatWasForgotten(t *testing.T) {
	m, _ := newTestManager(t)
	p := &scriptedProvider{answers: []string{`{"facts":[{"subject":"address","content":"Lives at 5 Rose Street","type":"FACT"},{"subject":"log","content":"exit code 0","type":"FACT"},{"subject":"tea","content":"Drinks green tea","type":"FACT"}]}`}}
	if ids, err := m.Distill(context.Background(), "c", p, "x", "i", "t"); err != nil || len(ids) != 2 {
		t.Fatalf("%v, %v: one refused fact must not cost the others", ids, err)
	}
	rs, _ := m.Active()
	for _, r := range rs {
		if r.Subject == "address" {
			if _, err := m.Forget("c", r.ID); err != nil {
				t.Fatal(err)
			}
		}
	}
	if _, err := m.Distill(context.Background(), "c", p, "x", "i", "t"); err != nil || usable(t, m) != "Drinks green tea" {
		t.Errorf("usable %q, %v", usable(t, m), err)
	}
}

// fixed answers every structured request with the same object, after doing before.
func fixed(before func(), object string) memoryapi.Generator {
	return func(_ context.Context, _ llm.Provider, _ llm.CompletionRequest, _ json.RawMessage, out any) (llm.Usage, error) {
		before()
		return llm.Usage{}, json.Unmarshal([]byte(object), out)
	}
}

func TestMergingLeavesTheOwnersWordsAndKeepsMarks(t *testing.T) {
	for _, forget := range []bool{false, true} {
		m, _ := newTestManager(t)
		mine := must(t, m, byOwner("our k8s cluster runs in frankfurt region"))
		var first Record
		for i, c := range []string{"the k8s cluster runs in frankfurt", "k8s cluster in frankfurt runs", "our k8s cluster runs in frankfurt"} {
			spec := byAgent(c)
			spec.Subject = "k8s"
			if i == 0 {
				spec.Tags[memoryapi.OutsideTag] = "yes"
			}
			if r := must(t, m, spec); i == 0 {
				first = r
			}
		}
		m.gen = fixed(func() {
			if forget {
				_, _ = m.Forget("c", first.ID)
			}
		}, `{"subject":"k8s","content":"The k8s cluster is in frankfurt","type":"FACT"}`)
		rep, err := m.DistillBrain(context.Background(), "c", &scriptedProvider{}, "x")
		if err != nil {
			t.Fatal(err)
		}
		if r, _, _ := m.Get(mine.ID); !r.Active() {
			t.Error("the owner's own words were replaced")
		}
		if forget {
			if rep.ClustersMerged != 0 {
				t.Error("what was forgotten meanwhile came back in the merged record")
			}
			continue
		}
		if rep.ClustersMerged != 1 {
			t.Fatalf("%+v", rep)
		}
		if r, _, _ := m.Get(rep.ConsolidatedIDs[0]); r.Tags[memoryapi.OutsideTag] == "" || r.HalfLifeMS < first.HalfLifeMS {
			t.Errorf("merged record %+v", r)
		}
	}
}

func TestAProfileFacetThatReturns(t *testing.T) {
	m, _ := newTestManager(t)
	must(t, m, byOwner("Works on the kernel"))
	for _, c := range []string{"Likes tea.", "Likes coffee.", "Likes water.", "Likes tea.", "Likes coffee."} {
		m.gen = fixed(func() {}, `{"facets":[{"facet":"preferences","content":"`+c+`"}]}`)
		if _, err := m.DistillProfile(context.Background(), "c", &scriptedProvider{}, "x"); err != nil {
			t.Fatal(err)
		}
		if got := m.ProfileText(); got != "- preferences: "+c {
			t.Errorf("after %q the profile is %q", c, got)
		}
	}
}

func TestDottedAndDotlessI(t *testing.T) {
	m, _ := newTestManager(t)
	must(t, m, byOwner("İzmir ofisi ILIK"))
	all, _ := m.All()
	for _, q := range []string{"izmir", "İZMİR", "ılık", "ilik"} {
		if len(Search(all, q, 0, 0)) != 1 {
			t.Errorf("%q finds nothing", q)
		}
	}
}

func TestWhatWasNotSavedIsNotRemembered(t *testing.T) {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	kept := Record{ID: "a", Content: "kept"}
	if err := s.Put(kept); err != nil {
		t.Fatal(err)
	}
	good := s.path
	s.path = good + "/no/such/folder.json" // a file is in the way: saving fails
	if s.Put(Record{ID: "b", Content: "new"}) == nil || s.Put(Record{ID: "a", Content: "changed"}) == nil {
		t.Fatal("saving went well")
	}
	if ok, err := s.Delete("a"); ok || err == nil {
		t.Fatal("deleting went well")
	}
	if r, _, _ := s.Get("a"); r.Content != "kept" || s.Count() != 1 {
		t.Errorf("the store holds %d, %q", s.Count(), r.Content)
	}
}
