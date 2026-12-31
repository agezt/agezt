// SPDX-License-Identifier: MIT

package skillapi

// Provenance: the pure skill rules — retrieval ranking and the activation
//             directive parser. Code moved from the skills module
//             (kernel/modules/skills/skill) during the W3.55 slice.
//
// These are RULES, not plumbing: they decide which skill is offered to a run
// and what the run's intent really says once the control line is stripped. They
// live with the rows they judge (Skill, Scored, ActivationDirective) because a
// rule that stays in the implementation while its row moves to the contract
// cannot be reached by the layers above without naming the implementation.

import (
	"sort"
	"strings"
	"unicode"
)

// InUse are the active skills that an agent can see, each in one version: its own before the
// shared one, and of those the version put to use last. An older version stays active, so
// that taking the newer one back returns to it, but two of them in one prompt contradict
// each other.
func InUse(all []Skill, agent string) []Skill {
	at := map[string]int{}
	out := make([]Skill, 0, len(all))
	for _, sk := range all {
		if !sk.Active() || sk.Agent != "" && sk.Agent != agent {
			continue
		}
		name := strings.ToLower(strings.TrimSpace(sk.Name))
		i, known := at[name]
		if !known {
			at[name] = len(out)
			out = append(out, sk)
			continue
		}
		if have := out[i]; have.Agent == sk.Agent && sk.putToUse() >= have.putToUse() || have.Agent == "" && sk.Agent != "" {
			out[i] = sk
		}
	}
	return out
}

// Retrieve ranks the ACTIVE skills in sks against an intent and returns the
// top `limit` by score (SPEC-05 §4.2, §7 step 4). Only active skills
// participate: drafts, shadows, quarantined and archived skills are never put
// into a run.
//
// A hit puts the whole body of a skill into the prompt, so a hit must be sure:
// see relevance. A skill that is left out is not lost, since every run gets the
// list of its skills and can load one by name.
//
// Ranking is a pure function of (sks, intent, limit, nowMS): same inputs →
// same ordering, ties broken by LastUsedMS (more-used recently first) then id.
func Retrieve(sks []Skill, intent string, limit int, nowMS int64) []Scored {
	return retrieveMatching(sks, intent, limit, nowMS, Skill.Active)
}

// RetrieveShadow ranks the SHADOW skills in sks against an intent, using the same
// scoring as Retrieve. Shadow skills are never injected into runs; this is the
// candidate set for shadow-evaluation (M400) — the same relevance ranking
// decides which shadow skills to evaluate against a completed run.
func RetrieveShadow(sks []Skill, intent string, limit int, nowMS int64) []Scored {
	return retrieveMatching(sks, intent, limit, nowMS, func(s Skill) bool {
		return s.Status == StatusShadow
	})
}

// retrieveMatching is the shared ranking core: it scores every skill the include
// predicate admits — keyword overlap weighted by recency — and returns the top
// `limit` deterministically.
func retrieveMatching(sks []Skill, intent string, limit int, nowMS int64, include func(Skill) bool) []Scored {
	qTokens := tokenize(intent)
	out := make([]Scored, 0, len(sks))
	if len(qTokens) == 0 {
		return out
	}
	for _, sk := range sks {
		if !include(sk) {
			continue
		}
		fit := relevance(qTokens, sk)
		if fit < sureFit {
			continue
		}
		score := float64(fit) * recencyFactor(sk.LastSeenMS, nowMS)
		out = append(out, Scored{Skill: sk, Score: score})
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Score != out[j].Score {
			return out[i].Score > out[j].Score
		}
		if out[i].Skill.Metrics.LastUsedMS != out[j].Skill.Metrics.LastUsedMS {
			return out[i].Skill.Metrics.LastUsedMS > out[j].Skill.Metrics.LastUsedMS
		}
		return out[i].Skill.ID < out[j].Skill.ID
	})
	if limit > 0 && len(out) > limit {
		out = out[:limit]
	}
	return out
}

// sureFit is the relevance from which on a skill goes into a run by itself: one
// word that is particular to the skill, or two everyday words of its field.
const sureFit = 2

// relevance says how surely an intent asks for a skill. The words of its triggers count:
// a particular one ("pdf", "docker") 2, an everyday one ("report", "delete") 1. A word of
// its name counts 1, and in a skill without triggers a word of its description too. The body is not searched, nor the description of a skill that has triggers:
// they hold words that any request may have.
func relevance(qTokens []string, sk Skill) int {
	field, about := map[string]bool{}, map[string]bool{}
	for _, t := range tokenize(sk.Name) {
		about[t] = true
	}
	for _, trigger := range sk.Triggers {
		for _, t := range tokenize(trigger) {
			field[t] = true
		}
	}
	if len(sk.Triggers) == 0 {
		for _, t := range tokenize(sk.Description) {
			about[t] = true
		}
	}
	fit := 0
	seen := map[string]bool{}
	for _, q := range qTokens {
		if functionWords[q] {
			continue
		}
		if t, ok := knownWord(field, q); ok {
			if !seen[t] {
				seen[t] = true
				if everydayWords[t] {
					fit++
				} else {
					fit += 2
				}
			}
		} else if t, ok := knownWord(about, q); ok && !seen[t] {
			seen[t] = true
			fit++
		}
	}
	return fit
}

// knownWord finds the word of a set that q is, or is a form of: "invoices" is
// "invoice", and Turkish "takvimde" is "takvim".
func knownWord(words map[string]bool, q string) (string, bool) {
	if words[q] {
		return q, true
	}
	r := []rune(q)
	for n := len(r) - 1; n >= 4 && n >= len(r)-4; n-- {
		if w := string(r[:n]); words[w] {
			return w, true
		}
	}
	return "", false
}

func wordSet(list string) map[string]bool {
	set := map[string]bool{}
	for _, w := range strings.Fields(list) {
		set[w] = true
	}
	return set
}

// functionWords carry no subject.
var functionWords = wordSet(`the an and or not no of to in on at by for from with without about into over under
	is are was were be been am do does did done can could will would shall should may might must have has had
	what when where which who whom whose why how this that these those there here it its he she they them his her
	we us our you your me my mine if then than as so but up down out off all any each some more most very
	just also only new use used bir ve ile için bu şu o da de mi mı ne nasıl hangi kim neden
	bana beni benim sana onu bunu gibi kadar daha çok az var yok yap yaz et ol using make made give get got let want need needs like please tell show write read
	run create find help work works task tasks thing things one two first last now today`)

// everydayWords are words of a trigger that people use for much else.
var everydayWords = wordSet(`app article automate background branch bundle click compare computer convert cite data
	delete deliverable deploy digest document documentation encode event extract fact fetch form gather host install
	integration join look merge message navigate news notify office page plot post pr put query remote report request rest
	scan schedule schema search secret select self send server service software source split statement table tables
	text token tools uninstall up verify version control web word command box`)

// recencyFactor decays with age: 1.0 for "now", a half after a month, toward 0 for old
// skills. A skill never drops out of retrieval on recency alone. Mirrors
// kernel/modules/knowledge/memory's recency model.
func recencyFactor(lastSeenMS, nowMS int64) float64 {
	ageMS := nowMS - lastSeenMS
	if ageMS <= 0 {
		return 1.0
	}
	const dayMS = 24 * 60 * 60 * 1000
	ageDays := float64(ageMS) / float64(dayMS)
	return 1.0 / (1.0 + ageDays/30)
}

// tokenize lowercases s and splits on any non-alphanumeric rune, dropping
// empties and 1-character tokens. Mirrors kernel/modules/knowledge/memory.tokenize so all three
// knowledge layers rank consistently.
func tokenize(s string) []string {
	fields := strings.FieldsFunc(strings.ToLower(s), func(r rune) bool {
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

// ParseActivationDirective recognizes leading slash directives:
//
//	/skill diagnose-ci
//	/skills diagnose-ci, webresearch
//
// Only leading lines are control lines; the first ordinary line begins the real
// task. If a directive is present but no task follows, CleanIntent is the
// original input so a bare "/skill foo" does not create an empty run.
func ParseActivationDirective(intent string) ActivationDirective {
	original := intent
	lines := strings.Split(intent, "\n")
	var refs []string
	i := 0
	for ; i < len(lines); i++ {
		line := strings.TrimSpace(lines[i])
		if line == "" && len(refs) == 0 {
			continue
		}
		if !strings.HasPrefix(line, "/skill ") && !strings.HasPrefix(line, "/skills ") {
			break
		}
		var tail string
		if strings.HasPrefix(line, "/skills ") {
			tail = strings.TrimSpace(strings.TrimPrefix(line, "/skills "))
		} else {
			tail = strings.TrimSpace(strings.TrimPrefix(line, "/skill "))
		}
		refs = appendSkillRefs(refs, tail)
	}
	if len(refs) == 0 {
		return ActivationDirective{CleanIntent: original}
	}
	clean := strings.TrimSpace(strings.Join(lines[i:], "\n"))
	if clean == "" {
		clean = strings.TrimSpace(original)
	}
	return ActivationDirective{
		Explicit:    true,
		Refs:        refs,
		CleanIntent: clean,
	}
}

func appendSkillRefs(dst []string, raw string) []string {
	for _, part := range strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ';'
	}) {
		ref := strings.TrimSpace(part)
		if ref == "" {
			continue
		}
		dup := false
		for _, existing := range dst {
			if strings.EqualFold(existing, ref) {
				dup = true
				break
			}
		}
		if !dup {
			dst = append(dst, ref)
		}
	}
	return dst
}
