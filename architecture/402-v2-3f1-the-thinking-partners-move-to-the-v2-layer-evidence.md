# V2-3f-1 — Knowledge, part one: the Thinking Partners move to the V2 layer

V2-3f is the **Knowledge** section. **O12** cut it into **five slices by
surface**: **V2-3f-1** (the Thinking Partners — Research, Analyst, Reflect)
first, then **V2-3f-2** World, **V2-3f-3** Data, **V2-3f-4** Artifacts and
**V2-3f-5** Memory last — because Memory is the section's only write surface
(teach / revise / forget / prune / tidy / clean / promote / supersede /
bulk_forget) and carries the cursor pager.

This slice moves the **three Thinking Partners**: Research (the single-shot
planner call), Analyst (the journal as a filterable table with two
distributions) and Reflect (the memory audit and journal folded into lessons,
corrections, superseded memories, top subjects and reflective entries).

They arrive as **three legacy files**:

| legacy file | nonblank | legacy primitives it borrowed | the writes it owned |
|---|---|---|---|
| `features/knowledge/components/Research.tsx` | 318 | native `<textarea>`, native `<input type="number">`, native checkbox, the legacy `Button`, the `useUI` toast | — (one POST: `/api/research/ask`) |
| `features/knowledge/components/Analyst.tsx` | 262 | a native `<select>`, a hand-styled native `<table>`, the legacy `Button`, a red banner over a table that pretended the journal was empty | — (read-only: `/api/journal`) |
| `features/knowledge/components/Reflect.tsx` | 257 | the legacy `Button`, four cards that sniffed their own children to decide emptiness, a dead `error` state | — (read-only: `/api/memory/audit`, `/api/journal`) |

Each page also declared its own copies of the row types (`JournalEvent` in
Analyst **and** Reflect, `MemoryEvent` and `ResearchResult`), its own
kind-tone table and its own filter / count / reflection rules.

**The legacy pages stay.** `nav.tsx` lazy-imports all three for the legacy
console (no `?v2=1`) and the e2e `CONTENT_MARKER`s point at them, so the V2
surfaces are new files under the flag, not a deletion — the same call V2-3e
made for the fleet panels.

The legacy tests (`Research.test.tsx` 60 nonblank / 3 tests, `Analyst.test.tsx`
46 / 2, `Reflect.test.tsx` 53 / 1) are untouched. The base sides are measured
from `git show HEAD:` at the 7h merge (`394ffd3d`); the new files' sides are
the working tree.

## 1. What was there

Two facts decided the shape of this slice:

1. **The rules were behind the R2 wall.** `boundaries.test.ts` forbids shared →
   feature (`components/` and `lib/` may not import `features/`, and `ALLOWED`
   is empty). A V2 surface in `components/v2/knowledge/` therefore could not
   read a single rule or type the legacy pages carried. They move UP to
   `src/lib/knowledge.ts` and BOTH shells read the one copy — the same move
   V2-3d-4 made for `lib/council.ts`.
2. **The legacy surfaces carried defects that were behavioural, not paint.**
   Research drew no loading or empty state; Analyst's failed read was a red
   banner over an empty table; Reflect's `error` state was dead because both
   reads were wrapped in `.catch(() => ({…}))`, so a daemon that did not answer
   read as "no lessons captured". And the four Reflect cards sniffed their own
   children (`children.props.children.every(…)`) to decide emptiness.

## 2. The decisions this slice carried

### D1 — the rules AND the wire views move UP; both shells read one copy

`src/lib/knowledge.ts` (new) holds:

- the three daemon-row views — `JournalEvent`, `MemoryEvent`, `ResearchResult`
  (each field narrowed from the generated catalogue, so a rename is a compile
  error);
- the bounds and windows — `DEFAULT_RESEARCH_RESULT`, `RESEARCH_HISTORY_SIZE`
  (8), `RESEARCH_SUB_QUESTIONS` (1–8), `RESEARCH_SOURCES` (1–20),
  `RESEARCH_CLAIMS` (1–20), `RESEARCH_DEFAULTS` ({3, 5, 5}), `JOURNAL_LIMIT`
  ({10, 500, 50}), `JOURNAL_TOP_ACTORS` (8), `REFLECT_JOURNAL_LIMIT` ("80"),
  `REFLECT_TOP_SUBJECTS` (10), `REFLECT_JOURNAL_ENTRIES` (30),
  `REFLECTIVE_KINDS`;
- `journalKindTone` + `JournalTone` — a tone **NAME**, not a colour string, so
  the V2 badge and the legacy pill each speak their own vocabulary and the two
  cannot disagree about what `run.fail` looks like;
- the pure rules — `boundedCount`, `journalKinds`, `journalActors`,
  `journalFilter`, `researchHasResult`, `memoryAuditList`, `journalList`,
  `reflectLessons`, `reflectCorrections`, `reflectSupersedes`,
  `reflectSubjects`, `reflectJournal`.

`payloadtypes.ratchet.test.ts`'s three pins became **two**: the two
`JournalEvent` pins (Analyst's four fields and Reflect's three) are one
`lib/knowledge.ts:JournalEvent` pin, and the `MemoryEvent` pin moved from
Reflect to `lib/knowledge.ts`. The legacy pages now import from
`@/lib/knowledge` and keep their own markup; the V2 surfaces import the same
copy.

### D2 — three new V2 files, wired into the App's V2 dispatch beside the legacy shell

`App.tsx` lazy-imports `ResearchV2`, `AnalystV2` and `ReflectV2` from
`components/v2/knowledge/` and computes `v2KnowledgeView`:

```tsx
const v2KnowledgeView =
  v2 && active === "research" ? (
    <ResearchV2 />
  ) : v2 && active === "analyst" ? (
    <AnalystV2 />
  ) : v2 && active === "reflect" ? (
    <ReflectV2 />
  ) : null;
```

rendered in the dispatch chain after `v2FleetView`. `ds.v2.test.ts`'s
`MIGRATED` list gains `"components/v2/knowledge/"` (the hand-rolled-button-role
sweep now covers the three new surfaces); the native `<select>` count stays at
**five** — the legacy Analyst keeps its select, the V2 Analyst draws a Radix
`Select`, and the assertion (`toBeLessThanOrEqual(5)`) is unchanged.

### D3 — the V2 states replace three legacy defects, and the wire did not move

- **Research** — a `Page` with the "Thinking partner" badge, one `Form` whose
  controls are `Field`s, a Radix `Checkbox` for Verify claims, the three counts
  clamped through `boundedCount`, `LoadingState` while the planner is in flight
  and `EmptyState` before the first answer, the answer drawn as sections (a
  supported claim tinted good, the rest warn), the transcript disclosure and
  the last eight questions for replay.
- **Analyst** — the kind control is a Radix `Select`; a failed read is the V2
  `ErrorState` with a retry instead of a red banner over an empty table; the
  first load is `LoadingState`; the rows are the one V2 `Table` with a caption
  and real headers; the kind badge speaks the shared `journalKindTone` name;
  the limit clamps through `boundedCount`.
- **Reflect** — each read reports its own failure on its own `ErrorState`
  while the other half still draws; the four cards take an explicit `isEmpty`
  from the list they render; the journal badge in the reflective list speaks
  `journalKindTone` where the legacy list always painted accent — **a small
  consistency change** flagged here.
- **The wire did not move**: `POST /api/research/ask` with
  `{ question, max_sub_questions, max_sources, verify, max_verify_claims }`,
  `GET /api/journal` (`{ limit: String(limit) }` in Analyst, `{ limit: "80" }`
  in Reflect), `GET /api/memory/audit`, and every bound, sentence, label and
  toast are the legacy ones verbatim.

### D4 — one discovery run, two corrected rows, a rejected pair, a fresh pair

Run A (197 rows, 1,053 s) was the discovery run: **195 CAUGHT,
2 ESCAPED** and no other class. Both escaping rows were wrong, not the code:

- **m040** — `journalFilter` joins its fields with a space (`.join(" ")`), so a
  pattern can span two fields; the mutation `.join("")` glued them together and
  **no test asked**. The assertion was added to `lib/knowledge.test.ts`
  (`"governor warden"` → `["warden"]`) rather than dropping the row.
- **m184** — the legacy Analyst's `getJSON("/api/journal")` mutated to
  `"/api/journalz"`; the legacy test's mock matches with
  `url.startsWith("/api/journal")`, so the wrong path still got the fixture and
  the test could not see it. The replacement became `"/api/jrnl"` — an endpoint
  the mock does not answer.

Both corrected rows were probed alone: **2/2 CAUGHT in 11 s**. Because the test
file changed (one assertion, one comment), the whole suite re-ran (222 files /
2,661 tests), the residue baseline was captured again, and a fresh pair B and C
ran on that tree (B 197/197 CAUGHT in 1,116 s, C in 1,107 s).

**That pair was rejected instead of reported.** B read
`544E3CFDEAB8919EFF11EE621414617FB7406DD22F018AFF0992C08F36D9CB68` (80,474
bytes) and C read
`CF74B5B28C8FFDC579793E744AD96A1DA962CAD0FA64C5177CE5F23FA47DB9B3` (80,634
bytes); the one differing line was m151's `Hits` column, where C also listed
`draws the page and reads the memory audit and the journal at the journal
limit`. The cause was the test, not the panel: m151 (`{!loaded ? (` →
`{false ? (`) lets Reflect draw its cards before the reads settle, and that
test asked for the Refresh button synchronously right after the cards appeared
— so it failed only when the reads had not settled by then. The assertion now
waits for the button (`await screen.findByRole("button", { name: "Refresh" })`)
with a comment naming m151. The row stayed CAUGHT (the loading-state test fails
for it), m151 was probed alone four times **4/4 CAUGHT by that test and no
other**, the whole suite re-ran (222 files / 2,661 tests), the residue baseline
was captured again, and a **fresh** pair B and C ran on the final tree — that
pair is §5.2.

## 3. What this slice built

### 3.1 `lib/knowledge.ts` (new, 236 nonblank)

A pure module: no React, no fetch, no render. The three row views above, the
bounds and windows, `journalKindTone` / `JournalTone`, `boundedCount`,
`journalKinds`, `journalActors`, `journalFilter`, `researchHasResult`,
`memoryAuditList`, `journalList`, `reflectLessons`, `reflectCorrections`,
`reflectSupersedes`, `reflectSubjects`, `reflectJournal`. Read by BOTH the
three V2 surfaces and the three legacy pages.

### 3.2 `components/v2/knowledge/research.tsx` (new, 354 nonblank)

`ResearchV2`: the question, the three counts, the verify toggle, the busy flag,
the answer and the history; `ask()` trims, POSTs `/api/research/ask` with
`{ question, max_sub_questions, max_sources, verify, max_verify_claims }`,
stores the answer and pushes `{ q, at, result }` onto a history capped at
`RESEARCH_HISTORY_SIZE`; a failed POST toasts the error and re-enables Ask. The
page is `Page` (icon `Sparkles`, title *Research*, the `Badge` "Thinking
partner"), the aside *Recent questions* (the empty sentence, each past question
a `<button>` replaying question + result, `fmtTime`), the `Form` card (a
`Field` around the textarea, three `NumberField`s clamping through
`boundedCount`, a Radix `Checkbox` + `Label` "Verify claims", the submit
`Button` disabled until the question has text), then `Result`: `LoadingState`
while busy, `EmptyState` *"No answer yet"* before the first answer, else the
answer card, Sub-questions, Sources (`Sources (n)`, title || url || `Source i`,
the hash), Verified claims (`Verified claims (n)`, supported → good / else
warn, the pluralised source count) and the notes disclosure (*Transcript (n)*,
`aria-expanded`, the joined lines in a `<pre>`).

### 3.3 `components/v2/knowledge/analyst.tsx` (new, 303 nonblank)

`AnalystV2`: events, loading (true on mount), the kind and the pattern, the
limit at `JOURNAL_LIMIT.initial`, the error; `refresh` (a `useCallback` over
`limit`) reads `/api/journal` with `{ limit: String(limit) }`, stores the events
or the error and clears loading; the mount effect reads once — changing the
limit does not re-query behind the operator's back. `journalKinds`,
`journalActors` and `journalFilter` memoise the two distributions and the rows.
The page is `Page` (icon `BarChart3`, title *Analyst*, badge "Thinking
partner"), the controls are the pattern `Field`, a `KindSelect` (Radix
`Select` + trigger + content; `Field` clones its id onto the trigger, exactly
as the schedule form's select does), the limit `Field` and the Refresh button;
the body is `ErrorState` *"The journal could not be read"* with a retry,
otherwise `LoadingState` on the first read, otherwise the two `Distribution`
cards (bar width 8–100 %, count, the snapshot footer) beside the V2 `Table`
with `caption="Journal events matching the current filter"` — Figure *When /
Kind / Actor / Subject / Note*, the empty row *"No events match the filter."*,
the shared tone badge and the `subject || correlation_id || "—"` fallback.

### 3.4 `components/v2/knowledge/reflect.tsx` (new, 281 nonblank)

`ReflectV2`: memories, journal, loading, loaded, **two** errors; `refresh`
clears both, awaits `Promise.all` over two reads that each settle into
`{ ok, r }` / `{ ok, error }` (one failing never hides the other), stores
`memoryAuditList` / `journalList` on success and the two messages on failure,
then `setLoading(false)` and `setLoaded(true)`. Five memos: lessons,
corrections, supersedes, subjects, reflective journal. The page is `Page` (icon
`Brain`, title *Reflect*, badge "Thinking partner", a ghost Refresh button
whose `RefreshCw` spins while loading). The body shows each `ErrorState`
(*"The memory audit could not be read"* / *"The journal could not be read"*,
the message appending which half is empty, `onRetry` refresh), then
`LoadingState` until the first read settles, else the four `ReflectCard`s
(Lessons written, Corrections, Superseded memories, Top subjects — each with
its own sentence and an explicit `isEmpty`) and the *Reflective journal
entries* list (time, `Badge tone={journalKindTone(j.kind)}`, actor, the
`note || subject || "—"` line, and its empty sentence). `ReflectCard` draws
`isEmpty ? <p>{empty}</p> : children` — no child sniffing.

### 3.5 the wiring, the legacy pages and the gates

- `App.tsx` — 977 → 1,003 (+26): three lazy imports, `v2KnowledgeView`, the
  dispatch branch.
- `features/knowledge/components/Research.tsx` — 318 → 322 (+4): its local
  types, bounds, helpers and `NumberField` moved to `lib/knowledge.ts`; the
  markup is unchanged.
- `features/knowledge/components/Analyst.tsx` — 262 → 227 (−35): same; its
  `KIND_COLORS` is now `Record<JournalTone, string>` looked up through
  `journalKindTone`, with the same class per kind.
- `features/knowledge/components/Reflect.tsx` — 257 → 213 (−44): same; the
  legacy `error` state and the `.catch`es stay (the legacy surface is not
  repaired here — the V2 surface is).
- `app/api/payloadtypes.ratchet.test.ts` — 797 → 785 (−12): 3 pins → 2.
- `ds.v2.test.ts` — 415 → 418 (+3): `"components/v2/knowledge/"` in `MIGRATED`
  and the comment above it.
- The untouched five (`Research.test.tsx`, `Analyst.test.tsx`,
  `Reflect.test.tsx`, `nav.tsx`, `lib/council.ts`) — 1,294 → 1,294 (0).

### 3.6 The tests

- `lib/knowledge.test.ts` (new, 293 nonblank): **26 tests** across eight
  describes — the bounds and defaults (2), `journalKindTone` (2),
  `boundedCount` (3), `journalKinds` / `journalActors` (3), `journalFilter`
  (5, including the cross-field space join), `researchHasResult` (2), the two
  list readers (2) and the reflection rules (7).
- `v2knowledge.test.tsx` (new, 809 nonblank): **32 tests** — ResearchV2 (10:
  the initial disabled Ask, the POST payload and every section, the edited
  counts and an unchecked verify, the clamp, the eight-question history and
  replay, the loading state, the failure toast, the source fallbacks / plural
  count / transcript disclosure, the sections absent when the answer is thin,
  the empty state), AnalystV2 (9: the page and the initial read, the table rows
  and cell fallbacks, the two distributions, the kind filter through the Radix
  Select, the pattern filter across the row and its data, the empty rows and
  no-data distributions, the clamped limit re-read on Refresh, the failed read
  and its retry, the loading / Refreshing labels), ReflectV2 (10: the two reads
  at the journal limit, the four cards and the list, `memories.memories` when
  `audit` is absent, the empty sentences, a failed memory read keeping the
  journal, a failed journal read keeping the memory, both retries, the loading
  state, the reflective kinds and the thirty cap, the subject cap) and three
  source-reading tests (the legacy pages and the V2 surfaces import
  `@/lib/knowledge`, no V2 surface imports a feature, and the App dispatch
  names all three).
- Untouched gates: the three legacy tests (6 tests) and the four discipline
  gates — `payloadtypes.ratchet` (3 tests, now with the two pins),
  `boundaries` (2), `ds.v2` (10), `tokens.v2` (11) — all green. With the 58 new
  tests that is the 9-file gate set's **90 tests**.

## 4. The gates

| gate | result |
|---|---|
| `tsc --noEmit` | exit 0 |
| `knip --reporter json` | `{"issues":[]}` |
| the whole vitest suite | **222 files / 2,661 tests passed** |
| the 9-file gate set (the one every mutation was asked of) | green (9 files / 90 tests) |
| the 14 Go gates (`v2_3e7b_go_gates.ps1`) | 0 findings on every one: gofmt · vet · build · test openapi · staticcheck · structure-md · archcheck · bodydoor · deadcodecheck · depscheck · sdkgen · changelog-lint · docclaimscheck · docsindex |
| `go test -count=1 ./...` | exit 0 |
| gitleaks, frontend (`--no-git`) | `no leaks found` (7.68 MB), exit 0 |
| gitleaks, repo with baseline | `no leaks found` (482.13 MB / 3,085 commits, 9m14s), exit 0 |
| `npm run build` + a second build | 160 files, **0 byte-differing, 0 disappeared** |
| `webui-e2e.ps1` | **134 passed**, `WEBUI-E2E PASS`, exit 0 (first local run, 2.0 m) |

The 9 gates are `lib/knowledge.test.ts` · `v2knowledge.test.tsx` ·
`Research.test.tsx` · `Analyst.test.tsx` · `Reflect.test.tsx` ·
`payloadtypes.ratchet.test.ts` · `boundaries.test.ts` · `ds.v2.test.ts` ·
`tokens.v2.test.ts`.

**The local set is not a subset of what CI runs.** CI runs the whole suite, the
Go gates and the bundle check on Linux; the local set here is a superset of the
files this slice touches, and the whole suite ran too.

## 5. The proof

### 5.1 The mutation table

**197 mutations over 8 files**, asked of the **same 9 gates for every
mutation** — narrowing the set per mutation would let a mutation "pass" by
being run against the wrong tests. Classes are separated because a harness that
cannot tell its own failure from a catch reports a green run over a red tree:
`CAUGHT` (an assertion failed **and** the failing test is the one whose name
carries this rule), `ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND`,
`UNKNOWN`. A crash is never a catch.

| range | file | what it breaks |
|---|---|---|
| m001–m060 | `lib/knowledge.ts` | the bounds and windows (each bound ±1), the tone map and its neutral fallback, `boundedCount` (min, max, the non-number guard, empty string), both distributions (every kind, every actor, the sort, the cap, both `limit+1` slices), `journalFilter` (the kind gate and its negation, the trimmed lower-case text, each of the six fields dropped from the blob, the space join, the case fold), `researchHasResult` (each OR arm and its fallthrough), `memoryAuditList` and `journalList` (audit-first, the `memories` fallback, a malformed answer), `reflectLessons` (the regex, `content` vs `subject`), `reflectCorrections` (the regex, the order, the journal half, `note` vs `subject`), `reflectSupersedes` (OR → AND, one arm), `reflectSubjects` (memory+journal, the sort, the cap), `reflectJournal` (the reflective set, its negation, the cap) |
| m061–m093 | `components/v2/knowledge/research.tsx` | the four initial states, the endpoint, all four payload fields, the answer store, the history cap and replay, the error toast and the busy release, the disabled Ask, `boundedCount` on the number field, the `LoadingState` label, the empty gate and title, the answer card, each section title and row, the two source fallbacks, the hash gate, the supported verdict, the pluralised count, the notes gate, the disclosure's `aria-expanded`, click, count label and empty-history branch |
| m094–m124 | `components/v2/knowledge/analyst.tsx` | the initial limit, `setLoading`, `setError(null)`, the endpoint, the limit payload, the events store, the error message, the `refresh` deps, both memos, the `journalFilter` arguments, the Select handler, the input min/max and the `boundedCount` call, the busy guard, both labels, the error gate and title, the retry, the loading gate and label, the caption, the time cell, the tone badge, the subject fallback, the empty row, the no-data sentence, the bar width and the snapshot footer |
| m125–m165 | `components/v2/knowledge/reflect.tsx` | both endpoints, the journal limit, both stores, both error stores and clears, `setLoading`, `setLoaded`, the five memos and their arguments, the two error gates, titles and messages, the first retry, the Refresh click and its busy guard and labels, the loaded gate and label, the four empty sentences, the four `isEmpty` flips, the correction body, the supersedes arrow, the journal tone badge, the `ReflectCard` empty gate |
| m166–m172 | `App.tsx` | each of the three lazy imports, each of the three `active` branches, the dispatch branch that draws `v2KnowledgeView` |
| m173–m182 | legacy `Research.tsx` | the placeholder, the heading, the empty-question guard, the textarea `onChange`, the answer store, the busy release, `researchHasResult`'s negation, the answer card, the sub-question text, the claim text |
| m183–m187 | legacy `Analyst.tsx` | the events store, the endpoint, the mount effect, the heading, the distribution title |
| m188–m197 | legacy `Reflect.tsx` | the audit endpoint, the memory store, the lessons memo, the mount effect, the heading, the two card titles, the list heading, the lesson body, the correction body |

**192 rows are single-occurrence; five carry `2/1` or `2/2`** — m031 and m032
are the two `journalActors` patterns (the sort and the cap) at their first
occurrence, m057 and m058 the same two patterns in `reflectSubjects` at their
second, and m147 the memory error's `onRetry` where Reflect has two
`ErrorState`s. The chosen index travels with the row, because mutating the
wrong occurrence would report a catch for a surface no test looks at.

### 5.2 Runs B and C

**197 mutations, all caught with the expected assertion, run twice, and the two
reports are byte-identical** — SHA-256
`544E3CFDEAB8919EFF11EE621414617FB7406DD22F018AFF0992C08F36D9CB68`, **80,474
bytes each, 0 lines differing of 197**. Both reports carry `CAUGHT=197` and no
other class, and all 197 ids appear exactly once. The reports carry no timing,
so the only thing that may differ between two identical runs is nothing at all.
Run B took 1,071 s and run C 1,062 s.

Run A is the discovery run described in §2 D4 — it is **not** the reported proof
(two rows were wrong, and the first fresh pair was rejected on one `Hits` cell
before its test was fixed). The recorded pair is the fresh B and C on the final
tree, after the test fix and the baseline re-capture.

**The failure mode 7b found is absent here, and it was looked for.** In 7b a
gate was RED for the whole run, so its failure appeared in the `Hits` column of
**every** row. Here the `Hits` column was read across all 197 rows: **386 hit
entries, 59 distinct failing tests, the most frequent appearing in 30 rows, none
in all 197**, and **no row with an empty `Hits` column**. A green verdict over
a set that contains a permanently red gate would have shown up as one test in
every row.

### 5.3 The residue scans

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence, so the **tree** is asked: the eight mutated files
compared **byte for byte** against a baseline captured **before** the pair, the
file set under `frontend` compared against the set captured at the same moment,
the 9 gates, and the whole frontend typecheck.

Two scans ran on the reported tree — **after run B** and **after run C** — and
both printed `compared 8 file(s) against the baseline`, `frontend file set: 12
line(s) before, 12 now`, `NO RESIDUE — the tree is the tree the gates were asked
about`, and exited 0. A third ran by hand on the finished tree, after the
documentation edits and before the commit, with the same output.

The twelve lines in the file set (six modified, six untracked) are exactly this
slice's, so no file appeared or vanished under the runs.

**The scan was probed, not assumed.** The probe points the same comparison at
three scratch trees under `.temp_files` (the repository is never touched): a
pristine copy exits 0; the same copy carrying mutation m001 (a leftover
`RESEARCH_HISTORY_SIZE = 7`) is rejected **on `src/lib/knowledge.ts`**; and a
copy carrying a mutated Reflect empty sentence is rejected **on
`src/components/v2/knowledge/reflect.tsx`** — `THE SCAN BITES: a pristine tree
passes, a one-line leftover is rejected on the right file`, exit 0.

### 5.4 The bundle

`kernel/webui/dist` is committed and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

**156 → 160 files, 2,947,220 → 2,969,260 bytes (+22,040).** No file vanished;
four appeared. Chunks are paired by **prefix**, because Vite renames a chunk
whose content changed: **157 prefixes, 148 identical in size, 9 changed, 85
paths hash-renamed.**

| prefix | before | after | delta |
|---|---|---|---|
| `assets/research.js` *(new)* | 0 | 8,128 | **+8,128** |
| `assets/reflect.js` *(new)* | 0 | 6,412 | **+6,412** |
| `assets/analyst.js` *(new)* | 0 | 5,923 | **+5,923** |
| `assets/knowledge.js` *(new)* | 0 | 2,115 | **+2,115** |
| `assets/Analyst.js` | 7,064 | 6,304 | **−760** |
| `assets/Reflect.js` | 6,476 | 5,930 | **−546** |
| `assets/index.js` | 219,361 | 220,008 | **+647** |
| `assets/index.css` | 138,342 | 138,424 | **+82** |
| `assets/Research.js` | 7,602 | 7,641 | **+39** |

The four new chunks are the three lazy V2 surfaces plus the shared
`knowledge.ts` module Vite emits as its own chunk; the three legacy pages'
chunks change because their rules now come from that shared chunk, and
`index.js` / `index.css` are the shell's own entry chunks.

Three prefixes carry more than one chunk and all three are unchanged in total
(`assets/oversight.js` 16,502, `assets/sandbox.js` 13,049, `assets/skills.js`
23,589 — two files each before and after).

The slice's own words resolve in one file and no second one, which is the
measurement that says this bundle is this slice: `No answer yet`, `Journal
events matching the current filter` and `The memory audit could not be read`
each appear in **exactly one** file under `dist/assets` — `research-CzgBgobN.js`,
`analyst-B5ZTcYd7.js` and `reflect-D9bFAo0x.js`, the three new lazy chunks.

**The rebuild reproduces the bundle byte for byte**: a second `npm run build`
produced **160 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of
the git object at `HEAD` (`394ffd3d`) and never from a remembered number — a
file that does not exist there counts 0 (which is how the four new production
files and the two new test files report). Two independent implementations —
PowerShell with .NET file IO, and Node with `git show` + `fs` — agree on
**every row, all three subtotals and the total** (21 lines each, normalized:
0 differing).

**Group 1, the 12 files this slice touched: 1,814 → 2,939 production (+1,125)
and 1,212 → 2,305 tests (+1,093). Group 2, the five files it did not: 1,294 →
1,294 (0).**

| file | before | after | delta |
|---|---|---|---|
| `lib/knowledge.ts` *(new)* | 0 | 236 | +236 |
| `components/v2/knowledge/research.tsx` *(new)* | 0 | 354 | +354 |
| `components/v2/knowledge/analyst.tsx` *(new)* | 0 | 303 | +303 |
| `components/v2/knowledge/reflect.tsx` *(new)* | 0 | 281 | +281 |
| `App.tsx` | 977 | 1,003 | +26 |
| `features/…/Research.tsx` | 318 | 322 | +4 |
| `features/…/Analyst.tsx` | 262 | 227 | **−35** |
| `features/…/Reflect.tsx` | 257 | 213 | **−44** |
| **group 1, production (8 files)** | **1,814** | **2,939** | **+1,125** |
| `lib/knowledge.test.ts` *(new)* | 0 | 293 | +293 |
| `src/v2knowledge.test.tsx` *(new)* | 0 | 809 | +809 |
| `app/api/payloadtypes.ratchet.test.ts` | 797 | 785 | −12 |
| `ds.v2.test.ts` | 415 | 418 | +3 |
| **group 1, tests (4 files)** | **1,212** | **2,305** | **+1,093** |
| `features/…/Research.test.tsx`, `Analyst.test.tsx`, `Reflect.test.tsx`, `nav.tsx` and `lib/council.ts` (5 files) | 1,294 | 1,294 | **0** |
| **TOTAL over the 17 measured files** | **4,320** | **6,538** | **+2,218** |

**Split by what it is: production +1,125, tests +1,093.** Production is the four
new files (236 + 354 + 303 + 281 = 1,174), `App.tsx` (+26), the legacy Research
page (+4) against the legacy Analyst (−35) and Reflect (−44) pages: 1,174 + 26
+ 4 − 35 − 44 = 1,125. Tests are the two new files (293 + 809 = 1,102), the
ratchet (−12) and `ds.v2.test.ts` (+3): 1,102 − 12 + 3 = 1,093.

**The 17-file window is this slice's own, so its TOTAL is not a trend line
against 7h's 24-file window (10,363)** — the two windows do not contain the
same files.

**The five untouched files are a measured zero**, which is what "the legacy
tests, the legacy console's lazy imports and the V2-3d-4 rules precedent did
not move in this slice" means as a number rather than as a promise.

### 5.6 The e2e gate

`scripts/webui-e2e.ps1` boots the real daemon with the `go:embed`-ded SPA and
drives it in headless Chromium — 24 specs, 134 `test()` calls. **A local run of
the artifact this slice commits: `134 passed` (2.0 m), `WEBUI-E2E PASS`, exit
0** — on the first attempt. CI, on Linux with its own retries (`retries: 2` in
`playwright.config.ts`), remains the authority for this gate.

## 6. What did not change

- **The daemon.** No Go file, no route, no schema, no payload: this is a
  frontend move plus three new surfaces.
- **The legacy surfaces.** `Research.tsx`, `Analyst.tsx` and `Reflect.tsx` keep
  their markup and their behaviour (including Reflect's dead `error` state and
  Analyst's native `<select>`); only their local types, bounds and rules are
  replaced by the `@/lib/knowledge` import.
- **The legacy tests.** `Research.test.tsx`, `Analyst.test.tsx` and
  `Reflect.test.tsx` are untouched (3 / 2 / 1 tests, 60 / 46 / 53 nonblank).
- **`nav.tsx` and `lib/council.ts`.** Untouched: the legacy console keeps its
  lazy imports and the V2-3d-4 precedent stays as it was (both measured zero).
- **The two R2 gates.** `boundaries.test.ts`'s `ALLOWED` is still empty;
  `ds.v2.test.ts`'s legacy-primitive allowance is still the single
  `components/ui/feedback` entry; the native `<select>` count is still five and
  the assertion is unchanged.
- **`tokens.v2.test.ts`.** Untouched and green over the three new surfaces.
- **The wire.** The three endpoints, their parameters, every bound, sentence
  and toast are the legacy ones verbatim.
- **No CHANGELOG entry** — V2 slices have none in the current practice.

### Documentation rows corrected here, and why they are in this slice

Four files, each edit asserted to match exactly once (a script that silently
matches nothing reports a documentation update that did not happen), plus the
evidence in the same commit:

| file | what changed |
|---|---|
| `architecture/11-frontend-console.md` | the three Thinking Partners surface rows gain the V2 surface and what it is; the `knowledge.ts` lib row is added; the `knowledge` feature line names the new files and the V2 dispatch |
| `architecture/NEXT.md` | the landed V2-3f-1 block (§5's numbers and no others), the legacy pages stay, and the next slice |
| `docs/CONSOLE-V2-PLAN.md` | the V2-3f row (V2-3f-1 SHIPPED) and the new O12 decision row |
| `docs/CONSOLE-IA.md` | the Thinking Partners row says what the V2 surfaces read and that the rules live in `lib/knowledge.ts` |

## 7. What comes next

**The rest of V2-3f, in O12's order:**

- **V2-3f-2 World** (`world`) — the world knowledge graph.
- **V2-3f-3 Data** (`data`) — the data lake.
- **V2-3f-4 Artifacts** (`artifacts`) — the artifacts gallery and its file
  manager mode.
- **V2-3f-5 Memory** (`memory`) — last, because it is the section's only write
  surface (teach / revise / forget / prune / tidy / clean / promote / supersede
  / bulk_forget) and carries the cursor pager; a wrong slice there mutates
  durable memory.

The open IA question in `nav.tsx` is still open and is not a panel's.
