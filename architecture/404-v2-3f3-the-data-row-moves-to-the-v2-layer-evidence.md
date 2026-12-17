# V2-3f-3 — Knowledge, part three: the Data Lake moves to the V2 layer

V2-3f is the **Knowledge** section. **O12** cut it into **five slices by
surface**: **V2-3f-1** (the Thinking Partners) landed first, **V2-3f-2**
(World) second, and this slice is **V2-3f-3: Data**, then **V2-3f-4**
Artifacts and **V2-3f-5** Memory last — because Memory is the section's only
write surface and carries the cursor pager.

This slice moves **Knowledge › Data & Files › Data** (`data`) behind the flag
and writes its one write form **once** for both shells.

They arrive as **three legacy files** plus the legacy test:

| legacy file | nonblank | legacy primitives it borrowed | the writes it owned |
|---|---|---|---|
| `features/data/components/page.tsx` | 839 | a hand-rolled `role="dialog"` `RecordEditor` with its own focus trap, Escape handling and scroll lock; local `windowSplit` / `fmtCell` / provenance / field-inference / coercion helpers; a `SkeletonList` / `ErrorText` pair; seven bespoke view components | `/api/data/insert`, `/api/data/update`, `/api/data/delete` |
| `features/data/components/Data.tsx` | 13 | a shim re-exporting `Data` and the provenance helpers from `page.tsx` | — |
| `features/data/lib/datalakedate.ts` | 89 | the lenient date keys, living inside the feature | — |

**The legacy page stays.** `nav.tsx` lazy-imports `features/data/components/Data`
for the legacy console (no `?v2=1`) and the e2e markers point at it, so the V2
surface is a new file under the flag, not a deletion — the same call V2-3f-1
and V2-3f-2 made.

The legacy test (`features/data/components/Data.test.tsx`, 412 nonblank / 14
tests) is adapted in one place only: where a money assertion was a substring
match that let the Total value satisfy the This-month card, it is now an exact
equality (`+2` nonblank lines); the behaviour it checks is the same.

## 1. What was there

Two facts decided the shape of this slice:

1. **The rules were behind the R2 wall.** `boundaries.test.ts` forbids shared →
   feature (`components/` and `lib/` may not import `features/`, and `ALLOWED`
   is empty). A V2 surface in `components/v2/knowledge/` therefore could not
   read a single rule or type the legacy page carried — the 60-row window, the
   provenance helpers, the field inference, the form coercion, the delete
   confirmation, the bespoke-view maths, and even the date keys in
   `features/data/lib/datalakedate.ts`. They move UP to `src/lib/data.ts` and
   `src/lib/datalakedate.ts`, and BOTH shells read the one copy.
2. **The record editor was the debt the ledger carried.** `ds.v2.test.ts`
   listed `features/data/components/page.tsx` with one hand-rolled
   `role="dialog"` — the `RecordEditor`, the one write form. Writing it once as
   a Radix dialog that both shells open pays the entry, like World's three
   dialogs paid its page's.

## 2. The decisions this slice carried

### D1 — the rules AND the wire views move UP; both shells read one copy

`src/lib/data.ts` (new) holds:

- the row views — `FieldDef`, `Collection`, `DataRecord`, each indexed on the
  generated catalogue so a renamed field is a compile error;
- the window — `DATA_RECORD_WINDOW` (60) and `windowSplit` (one render budget
  across two sections, the first drawing first);
- the cell formatters — `fmtCell`, `str`, `truthy`, `num`, `fmtMoney`,
  `tagList`;
- the provenance rules — `dataRecordWriter`, `dataLakeActorAgent`,
  `dataRecordAttribution`, `dataLakeAgents`, `filterDataRecordsByAgent`,
  `dataRecordEditTitle`;
- the field and form rules — `fieldDefsFor`, `recordFieldDefs`,
  `recordFormValues`, `coerceField`, `dataRecordDialogTitle`,
  `dataDeleteConfirm`;
- the bespoke-view rules — `expenseSummary`, `tasksSplit`, `calendarAgenda`,
  `habitRows`, `contactRows`.

`features/data/lib/datalakedate.ts` moves UP to `src/lib/datalakedate.ts`
(byte-identical, 89 → 89, the directory is gone), with its table moved beside
it (`lib/datalakedate.test.ts`, 148 → 148). The date keys live there because
the lake stores fields verbatim; the shared rules import them from `@/lib`.

The legacy page now imports `@/lib/data` and `@/lib/datalakedate` and keeps its
own chrome; the V2 surface imports the same copy.
`payloadtypes.ratchet.test.ts` moves its `Collection` pin from
`features/data/components/page.tsx` to `lib/data.ts` in the same slice (the
file counts 0 → 0 nonblank; only the path moved).

### D2 — one implementation, two shells: the record editor is a shared Radix dialog

`components/v2/knowledge/data-dialogs.tsx` (new) holds the one write form
**once**, as a Radix `Dialog` on the V2 skin:

- `DataRecordDialog` — `size="md"`, title `Add`/`Edit {title || name} record`
  through `dataRecordDialogTitle`, a `DialogDescription` carrying
  `{view || "table"} · {n} fields[ · id {id}]`, and a `RecordForm` keyed on
  `{collection}:{record?.id ?? "new"}` so switching records re-seeds the form;
- `RecordForm` — one `Field` per field def (`f.label || f.name` plus a type
  badge), a `textarea` for `type: "note"` and an `input` otherwise
  (`true / false` / `comma,separated` placeholders), Cancel and Save/Add;
- on submit, `coerceField` runs over every declared field, so a freehand
  `date` leaves the console already canonical (the write-side rule beside
  `dayKey`'s read-side tolerance).

**The legacy `RecordEditor` is deleted**, `ds.v2.test.ts` drops the
`features/data/components/page.tsx` ledger entry — the record-editor debt is
paid — and `features/data/components/Data.tsx` becomes a barrel re-export of
`Data`, the shared rules and the shared dialog (13 → 18). Both the V2 surface
and the legacy page open the same dialog.

**The barrel's line endings were normalized (flagged).** The working-tree
`Data.tsx` had carried CRLF while its git index and `.gitattributes` (`eol=lf`)
said LF; the rewrite writes LF, so the file is now consistent with its own
attribute. The five added nonblank lines are the re-exports.

### D3 — the V2 surface, the V2 states, and the legacy defects that stop

`components/v2/knowledge/data.tsx` (new) draws the row behind the flag:

- a `Page` (icon `Database`, title *Data Lake*, description *The structured
  collections agents build and fill*, width `full`, mode `fill`, a ghost
  Reload whose `RefreshCw` spins while loading and is disabled meanwhile);
- the **collection rail** — an `<aside aria-label="Collections">` of real
  `<button>`s, the active one marked `aria-current="true"`, each carrying the
  title, a lock when built-in and the count; the first collection is selected
  automatically on the first read;
- the **records panel** — the active collection's title, a view `Badge`, its
  description, a search box (`aria-label="Search records"`, debounced 250 ms,
  trimmed, sent as `search` only when non-empty), the writer `FilterChips`
  (`Filter records by agent`, the agent set folded through `dataLakeAgents`,
  hidden when no record names a writer) and Add;
- the **states** — `LoadingState` *"collections"* until the first read settles
  and *"records"* while a collection's rows arrive; `ErrorState` *"The data
  lake could not be read"* with a retry on a failed first collections read;
  *"The collections could not be refreshed"* with a retry beside the still
  loaded panel; *"The records could not be read"* with a retry on a failed
  records read; `EmptyState` *"No collections"*, *"No records yet"* (with the
  collection's name in the sentence) and *"No records for this writer"*;
- the **default table** — a V2 `Table` with `caption="Records in {title}"`,
  real header cells (the schema's fields, or the union of the visible records'
  keys when the schema declares none), `fmtCell` cells, the writer badge with
  `dataRecordAttribution` as its tooltip, and `RowActions` (edit / delete);
- the **seven bespoke views** on V2 primitives — `ExpenseView` (three
  `StatTile`s, the category bars, the recent list), `TasksView` (`tasksSplit`
  pending above done with a working toggle that posts `{ done: !truthy }`),
  `CalendarView` (`calendarAgenda` upcoming above past, the day plate printing
  the stored spelling's tail), `HabitsView` (`habitRows`, streak cards),
  `NotesView` (title / body / tags), `BookmarksView` (links only through
  `safeHref`, a non-navigable url blocked and labelled) and `ContactsView`
  (`contactRows`, `mailto:` and phone);
- the **record writes** — Add/Edit open the shared dialog, `POST
  /api/data/insert` or `/api/data/update` with the coerced record, toast
  `record added` / `record updated`, then the records and collections re-read;
  delete asks `dataDeleteConfirm(r)` (one object, naming the record id), posts
  `POST /api/data/delete`, toasts `record deleted` and re-reads both; a failed
  write or delete toasts the error and leaves the row;
- the **windows** — every view is windowed at `DATA_RECORD_WINDOW` (60),
  `WindowMore`: `Load {min(60, remaining)} more records` while rows remain,
  `— end of records —` once every row is on screen, nothing when the list
  never exceeded 60; aggregates keep the FULL record set; the window resets
  when the collection, the query or the writer filter changes.

**The legacy page's loose error line is not repaired here (flagged — the
V2-3f-1/3f-2 precedent).** The V2 row draws separate `ErrorState`s; the legacy
page keeps its own single `ErrorText` and its own chrome, unchanged.

### D4 — one discovery run, six corrected rows, a probe, a fresh pair

Run A (230 rows, 1,736 s) was the discovery run: **224 CAUGHT, 5 ESCAPED,
1 UNKNOWN** and no other class. Every non-caught row was wrong, not the code:

- **m025** (ESCAPED) — `dataLakeAgents`'s `flatMap` dropped the `updated_by`
  actor; the test fixture had every agent also appearing as a creator, so the
  list did not change. The fixture now carries a record that only an agent
  *updated* (`reviewer:corr-9`) and the expected list names it.
- **m156** (ESCAPED) — the V2 expense `StatTile label="This month"` was given
  `fmtMoney(total)` instead of `fmtMoney(thisMonth)`. In this runner's locale
  `115,00` **contains** `15,00`, so `toContain` passed. The assertion is now an
  exact `toBe("This month" + fmtMoney(15))` (and `"Total"` / `"Records"` are
  exact too).
- **m225** (UNKNOWN) — the legacy `MetricWidget label="This month"` given
  `fmtMoney(total)` failed `totals the operator's month, not UTC's` (45 vs 40)
  but the row's own label named `counts a non-canonical current-month date in
  the This-month total`, whose `toContain(money(15))` passed against `115,00`.
  The test was loose, not the label: every `metricText` money assertion in the
  legacy test is now an exact equality (`"Total" + money(115)`, and the 45/40
  and 45/5 cases too).
- **m165, m173, m178** (ESCAPED) — the tasks / calendar / habits title
  mutations only changed the `"—"` fallback to `"untitled"`, and the fixtures
  always carry a title, so nothing the tests see changed. They now print the
  wrong field (`str(r.fields?.body)`) instead, which is the mutation the title
  rule actually needs.

The six corrected rows were probed alone: **6/6 CAUGHT in 39 s**, each by its
own rule test, no other class. Because three test files changed
(`lib/data.test.ts`, `v2data.test.tsx`, `features/data/components/Data.test.tsx`),
the whole suite re-ran (**226 files / 2,827 tests**), the residue baseline was
captured again, and a **fresh pair B and C** ran on the final tree — that pair
is §5.2.

## 3. What this slice built

### 3.1 `lib/data.ts` (new, 279 nonblank)

A pure module: no React, no fetch, no render. The three row views, the window,
the formatters, the provenance helpers, the field/form rules and the
bespoke-view rules above. Read by BOTH the V2 surface (and its dialog) and the
legacy page.

### 3.2 `components/v2/knowledge/data.tsx` (new, 862 nonblank)

`DataV2` with its local pieces — `WindowMore` (the 60-row footer), `RowActions`
and the seven bespoke view components (`ExpenseView`, `TasksView`,
`CalendarView`, `HabitsView`, `NotesView`, `BookmarksView`, `ContactsView`).
State: `cols`, `active`, `records`, `search`, `agentFilter`, `colsError`,
`recsError`, `loadingCols`, `loadingRecs`, `editing`, `win`; two effects read
the collections once and the records per active collection, a debounced effect
owns the search, an effect resets `win` on `active` / `search` / `agentFilter`.
The rules and the exact sentences are §D3's.

### 3.3 `components/v2/knowledge/data-dialogs.tsx` (new, 147 nonblank)

`RecordForm` (field rows, `note` textarea, coercion on submit) and
`DataRecordDialog` (the Radix `Dialog` / `DialogContent size="md"`,
`DialogHeader`, `DialogBody`, `DialogFooter`). No `role="dialog"` and no
`useUI` — the save callback belongs to the surface that opened it.

### 3.4 the wiring, the legacy page and the gates

- `App.tsx` — 1,011 → 1,019 (+8): the lazy `DataV2` import (with the comment
  naming the shared dialog) and the `v2 && active === "data"` branch in the V2
  dispatch, placed after World and before the Thinking Partners so the
  dispatch's tail is unchanged.
- `features/data/components/page.tsx` — 839 → 624 (−215): its `RecordEditor`
  and every local rule copy are gone; it imports `@/lib/data` and the shared
  dialog, keeps its own chrome and its own markup.
- `features/data/components/Data.tsx` — 13 → 18 (+5): barrel re-export of
  `Data`, the shared rules and the shared dialog (line endings normalized to
  LF, §D2).
- `lib/datalakedate.ts` — 89 → 89 (0): moved from `features/data/lib/`.
- `lib/datalakedate.test.ts` — 148 → 148 (0): moved with it.
- `ds.v2.test.ts` — 423 → 427 (+4): the data page ledger entry is dropped and
  the comment notes V2-3f-3.
- `app/api/payloadtypes.ratchet.test.ts` — 785 → 785 (0): the `Collection` pin
  moved to `lib/data.ts`.
- The untouched two (`nav.tsx`, `app/api/viewrows.ratchet.test.ts`) —
  1,060 → 1,060 (0).

### 3.5 The tests

- `lib/data.test.ts` (new, 364 nonblank): **34 tests** across nine describes —
  the window (2), the cell and value formatters (6), the provenance rules (6,
  the agents fixture now carrying an updated-only actor), the field inference
  and the record form (8), the dialog title and delete confirmation (2),
  `expenseSummary` (4), `tasksSplit` (1), `calendarAgenda` (3) and
  `habitRows` / `contactRows` (2).
- `v2data.test.tsx` (new, 977 nonblank): **42 tests** across seven describes —
  the collections and records panel (10), search / writer filter / table (5),
  the shared record dialog (7), deleting (3), the seven bespoke views (7), the
  60-row window (5, including the task-window budget and the end-of-records
  marker) and the wiring (5: the date helpers moved, the barrel, the V2
  surfaces read `lib/data.ts` and never a feature, `lib/data.ts` imports no
  feature or component, and the App dispatch names the surface and keeps
  `nav.tsx`'s lazy import).
- `features/data/components/Data.test.tsx` — 14 → 14 tests (unchanged count;
  three money assertions made exact, `+2` nonblank); all 14 green.
- `lib/datalakedate.test.ts` — 16 tests (moved unchanged); all 16 green.
- The 9-file gate set: `lib/data.test.ts` (34) + `lib/datalakedate.test.ts`
  (16) + `v2data.test.tsx` (42) + `features/data/components/Data.test.tsx`
  (14) + `payloadtypes.ratchet.test.ts` (3, unchanged) +
  `viewrows.ratchet.test.ts` (2, unchanged) + `boundaries.test.ts` (2) +
  `ds.v2.test.ts` (10) + `tokens.v2.test.ts` (11, unchanged) = **134 tests**.

## 4. The gates

| gate | result |
|---|---|
| `tsc --noEmit` | exit 0 |
| `knip --reporter json` | `{"issues":[]}` |
| the whole vitest suite | **226 files / 2,827 tests passed** |
| the 9-file gate set (the one every mutation was asked of) | green (9 files / 134 tests) |
| the 14 Go gates (`v2_3e7b_go_gates.ps1`) | 0 findings on every one: gofmt · vet · build · test openapi · staticcheck · structure-md · archcheck · bodydoor · deadcodecheck · depscheck · sdkgen · changelog-lint · docclaimscheck · docsindex |
| `go test -count=1 ./...` | exit 0 |
| gitleaks, frontend (`--no-git`) | `no leaks found` (7.89 MB), exit 0 |
| gitleaks, repo with baseline | `no leaks found` (485.01 MB / 3,089 commits, 2m28s), exit 0 |
| `npm run build` + a second build | 164 files, 0 byte-differing on rebuild |
| `webui-e2e.ps1` | **134 passed**, `WEBUI-E2E PASS`, exit 0 |

The 9 gates are `lib/data.test.ts` · `lib/datalakedate.test.ts` ·
`v2data.test.tsx` · `features/data/components/Data.test.tsx` ·
`payloadtypes.ratchet.test.ts` · `viewrows.ratchet.test.ts` ·
`boundaries.test.ts` · `ds.v2.test.ts` · `tokens.v2.test.ts`.

**The local set is not a subset of what CI runs.** CI runs the whole suite, the
Go gates and the bundle check on Linux; the local set here is a superset of the
files this slice touches, and the whole suite ran too.

## 5. The proof

### 5.1 The mutation table

**230 mutations over 6 files**, asked of the **same 9 gates for every
mutation** — narrowing the set per mutation would let a mutation "pass" by
being run against the wrong tests. Classes are separated because a harness that
cannot tell its own failure from a catch reports a green run over a red tree:
`CAUGHT` (an assertion failed **and** the failing test is the one whose name
carries this rule), `ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND`,
`UNKNOWN`. A crash is never a catch.

| range | file | what it breaks |
|---|---|---|
| m001–m062 | `lib/data.ts` | the window (`DATA_RECORD_WINDOW` ±1, both halves of `windowSplit`), every formatter (`fmtCell` branches, `str`, `truthy` bool/number/string, `num`'s currency strip and finite fallback, `fmtMoney`, `tagList`), the provenance rules (writer precedence/unknown, actor prefix, attribution sentence, agents fold/sort/filter, the compose filter, the edit tooltip), the field/form rules (`fieldDefsFor`, `recordFieldDefs`, `recordFormValues`, `coerceField`'s empty gate and each type branch, the dialog title, the delete confirmation fields), `expenseSummary` (total, this-month frame, non-canonical month filter, category fold, category order, recent order both ways), `tasksSplit` both buckets, `calendarAgenda` (canonical day, sort, today key, upcoming gate, past reverse, unreadable sink) and `habitRows` / `contactRows` |
| m063–m081 | `lib/datalakedate.ts` | `dayKey` (whitespace, slash separator, month/day extraction, range checks both ends, fixed-width padding both halves, both regex uses), `monthKey` (slice length, full key), `localDayKey` / `localMonthKey` (invalid Date, padding, month off-by-one, slice length), `canonicalDate` (anchored regex, trim, non-match return, range return, padding at its second occurrence) |
| m082–m193 | `components/v2/knowledge/data.tsx` | the two reads and their params, the error and loading stores, the reload button, both mount effects, the debounced search, the window-reset effect (all three deps), the agent and record memos, the field defs, the Page title/description, the collection rail (gate, active mark, press, count), every state gate and sentence (first-read errors, refresh error, records error, both loading states, three empty states), the writer chips (gate, label, change), the search input (handler, label), Add, the table (caption, window, writer badge and tooltip), `WindowMore` (gate, remaining, end state, label, press), every bespoke view (expense tiles/categories/item/category badge; tasks split, window budget, toggle and its payload, done gate, titles, priority, due, counts; calendar today, headings, day plate, title, time, location, past count; habits order, name, cadence, last; notes title fallback, body, tags; bookmarks `safeHref`, target, rel, blocked title, tags; contacts order, mailto, email, company, phone), the dialog props (open, record) |
| m194–m209 | `components/v2/knowledge/data-dialogs.tsx` | `recordFieldDefs` preference, the form's initial values, the per-field coercion, the save callback's id, both change handlers (note textarea, input), both placeholders, the note-vs-input branch, the Save/Add label, Cancel, the dialog title, the description count, the id suffix, the Dialog's `onOpenChange`, `onCancel` |
| m210–m227 | legacy `features/data/components/page.tsx` | the reads and their params, the record/collection stores, the first-selection, the active match, the writer filter, the chip press, Add, the mount effect, the two bespoke-view gates, the expense summary clock, both metric values, the expense item field, the calendar clock, the shared dialog gate, the insert endpoint |
| m228–m230 | `App.tsx` | the lazy import path, the default-export mapping, the `active === "data"` dispatch branch |

**226 rows are single-occurrence; four carry a repeated literal**: m068,
m069 and m081 are the two identical template literals (`dayKey`'s padding and
`canonicalDate`'s padding) at their first / first / second occurrence, and
m124 is the first of the two `onRetry={() => void loadCollections()}` lines
(the first-read `ErrorState`, not the refresh one). The chosen index travels
with the row, because mutating the wrong occurrence would report a catch for a
surface no test looks at.

### 5.2 Runs B and C

**230 mutations, all caught with the expected assertion, run twice, and the two
reports are byte-identical** — SHA-256
`2836E8BA1C85DCD527B19C73368416F1CA40F73BDB9EED721B7095E435E8A1A9`, **140,547 bytes each, 0 lines differing of 230**. Both
reports carry `CAUGHT=230` and no other class, and all 230 ids appear exactly
once. The reports carry no timing, so the only thing that may differ between
two identical runs is nothing at all. Run B took 1,881 s and run C
1,720 s.

Run A is the discovery run described in §2 D4 — it is **not** the reported
proof (one row mislabelled, five real gaps in the tests / the table). The
recorded pair is the fresh B and C on the final tree, after the corrections and
the baseline re-capture.

**The failure mode 7b found is absent here, and it was looked for.** In 7b a
gate was RED for the whole run, so its failure appeared in the `Hits` column of
**every** row. Here the `Hits` column was read across all 230 rows:
**880 hit entries, 100 distinct failing tests, the
most frequent appearing in 29 rows, none in all 230**, and **no row
with an empty `Hits` column**. A green verdict over a set that contains a
permanently red gate would have shown up as one test in every row.

### 5.3 The residue scans

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence, so the **tree** is asked: the six mutated files
compared **byte for byte** against a baseline captured **before** the pair, the
file set under `frontend` compared against the set captured at the same moment,
the 9 gates, and the whole frontend typecheck.

Two scans ran on the reported tree — **after run B** and **after run C** — and
both printed `compared 6 file(s) against the baseline`,
`frontend file set: 13 line(s) before, 13 now`, `NO RESIDUE —
the tree is the tree the gates were asked about`, and exited 0. A third ran by
hand on the finished tree, after the documentation edits and before the
commit, with the same output.

The 13 lines in the file set are exactly this slice's, so no file
appeared or vanished under the runs.

**The scan was probed, not assumed.** The probe points the same comparison at
three scratch trees under `.temp_files` (the repository is never touched): a
pristine copy exits 0; the same copy carrying mutation m001 (a leftover
`DATA_RECORD_WINDOW = 59`) is rejected **on `src/lib/data.ts`**; and a copy
carrying a mutated data page title (`title="Data Lakes"`) is rejected **on
`src/components/v2/knowledge/data.tsx`** — `THE SCAN BITES: a pristine tree
passes, a one-line leftover is rejected on the right file`, exit 0.

### 5.4 The bundle

`kernel/webui/dist` is committed and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

**162 → 164 files, 2,982,196 → 3,001,182 bytes (+18,986).** No file vanished; two appeared. Chunks are paired by **prefix**, because Vite renames a chunk whose content changed: **161 prefixes, 156 identical in size, 5 changed, 88 paths hash-renamed.**

| prefix | before | after | delta |
|---|---|---|---|
| `assets/data-dialogs.js` *(new)* | 0 | 6,559 | **+6,559** |
| `assets/data.js` *(new)* | 0 | 18,231 | **+18,231** |
| `assets/Data.js` | 23,752 | 17,691 | **−6,061** |
| `assets/index.js` | 220,249 | 220,502 | **+253** |
| `assets/index.css` | 138,425 | 138,429 | **+4** |

The two new chunks are the V2 data surface and the shared record dialog (which the shared rules land in with it), emitted as their own lazy chunks; `Data.js` (the legacy page's chunk) shrinks because the `RecordEditor` and the local rules left it for the shared chunks, and `index.js` / `index.css` are the shell's own entry chunks.

Three prefixes carry more than one chunk and all three are unchanged in total (`assets/oversight.js` 16,502, `assets/sandbox.js` 13,049, `assets/skills.js` 23,589 — two files each before and after).

The slice's own words resolve in one file and no second one, which is the measurement that says this bundle is this slice: `The structured collections agents build and fill` and `— end of records —` each appear in **exactly one** file under `dist/assets` — `data-BVi4xtac.js` — and `Delete record?` in **exactly one** — `data-dialogs-aMKMWiBm.js` — the two new lazy chunks.

**The rebuild reproduces the bundle byte for byte**: a second `npm run build`
produced **164 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of
the git object at `HEAD` (`cecd8ba9`) and never from a remembered number — a
file that does not exist there counts 0 (which is how the three new production
files and the two new test files report) and a moved file reads its BEFORE from
the old path so the move is measured as a move. Two independent
implementations — PowerShell with .NET file IO, and Node with `git show` + `fs`
— agree on **every row, all three subtotals and the total** (15 lines each,
normalized: 0 differing).

**Group 1, the 13 files this slice touched: 1,952 → 3,038 production (+1,086)
and 1,768 → 3,115 tests (+1,347). Group 2, the two files it did not: 1,060 →
1,060 (0).**

| file | before | after | delta |
|---|---|---|---|
| `lib/data.ts` *(new)* | 0 | 279 | +279 |
| `components/v2/knowledge/data.tsx` *(new)* | 0 | 862 | +862 |
| `components/v2/knowledge/data-dialogs.tsx` *(new)* | 0 | 147 | +147 |
| `lib/datalakedate.ts` *(moved)* | 89 | 89 | 0 |
| `App.tsx` | 1,011 | 1,019 | +8 |
| `features/…/page.tsx` | 839 | 624 | **−215** |
| `features/…/Data.tsx` | 13 | 18 | +5 |
| **group 1, production (7 files)** | **1,952** | **3,038** | **+1,086** |
| `lib/data.test.ts` *(new)* | 0 | 364 | +364 |
| `src/v2data.test.tsx` *(new)* | 0 | 977 | +977 |
| `lib/datalakedate.test.ts` *(moved)* | 148 | 148 | 0 |
| `app/api/payloadtypes.ratchet.test.ts` | 785 | 785 | 0 |
| `ds.v2.test.ts` | 423 | 427 | +4 |
| `features/…/Data.test.tsx` | 412 | 414 | +2 |
| **group 1, tests (6 files)** | **1,768** | **3,115** | **+1,347** |
| `nav.tsx` and `app/api/viewrows.ratchet.test.ts` (2 files) | 1,060 | 1,060 | **0** |
| **TOTAL over the 15 measured files** | **4,780** | **7,213** | **+2,433** |

**Split by what it is: production +1,086, tests +1,347.** Production is the
three new files (279 + 862 + 147 = 1,288), the moved date keys (0), `App.tsx`
(+8), `Data.tsx` (+5) against the legacy page (−215): 1,288 + 8 + 5 − 215 =
1,086. Tests are the two new files (364 + 977 = 1,341), `ds.v2.test.ts` (+4)
and the legacy test's exact assertions (+2): 1,341 + 4 + 2 = 1,347.

**The 15-file window is this slice's own, so its TOTAL is not a trend line
against 3f-2's 14-file window (6,505)** — the two windows do not contain the
same files.

**The two untouched files are a measured zero**, which is what "the legacy
console's lazy import and the view-rows ratchet did not move in this slice"
means as a number rather than as a promise.

### 5.6 The e2e gate

`scripts/webui-e2e.ps1` boots the real daemon with the `go:embed`-ded SPA and
drives it in headless Chromium — 24 specs, 134 `test()` calls. **A local
run of the artifact this slice commits: `134 passed` (1.9 m),
`WEBUI-E2E PASS`, exit 0** — on the first attempt. CI, on Linux with its own
retries (`retries: 2` in `playwright.config.ts`), remains the authority for
this gate.

## 6. What did not change

- **The daemon.** No Go file, no route, no schema, no payload: this is a
  frontend move plus one new surface and one shared dialog.
- **The legacy surface's behaviour.** `page.tsx` keeps its chrome, its markup
  and its single error line (flagged, §D3); the shared dialog replaces the
  hand-rolled `RecordEditor` with the same fields, labels, payloads and toasts.
- **The legacy test's contract.** `Data.test.tsx` is tightened in three money
  assertions (substring → exact equality, the m156/m225 lesson); the behaviour
  it checks is the same.
- **`nav.tsx` and `app/api/viewrows.ratchet.test.ts`.** Untouched (measured
  zero, 1,060 → 1,060): the legacy console keeps its lazy import, and the
  view-rows ratchet has no data row to move.
- **The two R2 gates.** `boundaries.test.ts`'s `ALLOWED` is still empty;
  `ds.v2.test.ts`'s legacy-primitive allowance is still the single
  `components/ui/feedback` entry (its data ledger entry is **gone** — the
  record-editor debt is paid) and the native `<select>` count is still five,
  Data carrying none.
- **`tokens.v2.test.ts`.** Untouched and green over the two new surfaces.
- **The wire.** `/api/data/collections`, `/api/data/records` (`collection`,
  `limit: "500"`, `search` when non-empty) and the writes
  `/api/data/{insert,update,delete}` keep their parameters, bounds, sentences
  and toasts.
- **No CHANGELOG entry** — V2 slices have none in the current practice.

### Documentation rows corrected here, and why they are in this slice

Four files, each edit asserted to match exactly once (a script that silently
matches nothing reports a documentation update that did not happen), plus the
evidence in the same commit:

| file | what changed |
|---|---|
| `architecture/11-frontend-console.md` | the Data & Files `data` row gains the V2 surface and what it is; the `data.ts` lib row is added and `datalakedate.ts` moves to `lib/`; the `data` feature line names the barrel, the legacy page, the shared dialog and the rules |
| `architecture/NEXT.md` | the landed V2-3f-3 block (§5's numbers and no others), the shared record dialog, and the next slice |
| `docs/CONSOLE-V2-PLAN.md` | the V2-3f row (V2-3f-3 SHIPPED) and the O12 marker |
| `docs/CONSOLE-IA.md` | the Data & Files row says what the V2 data surface is and where the rules live |

## 7. What comes next

**The rest of V2-3f, in O12's order:**

- **V2-3f-4 Artifacts** (`artifacts`) — the artifact gallery by category and
  its workspace file-manager mode.
- **V2-3f-5 Memory** (`memory`) — last, because it is the section's only write
  surface (teach / revise / forget / prune / tidy / clean / promote / supersede
  / bulk_forget) and carries the cursor pager; a wrong slice there mutates
  durable memory.

The open IA question in `nav.tsx` is still open and is not a panel's.
