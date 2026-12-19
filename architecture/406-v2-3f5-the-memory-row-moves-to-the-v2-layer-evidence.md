# V2-3f-5 — Knowledge, part five: the Memory row moves to the V2 layer

V2-3f is the **Knowledge** section. **O12** cut it into **five slices by
surface**: **V2-3f-1** (the Thinking Partners) landed first, **V2-3f-2**
(World) second, **V2-3f-3** (Data) third, **V2-3f-4** (Artifacts) fourth, and
this slice is **V2-3f-5: Memory** — the last cut in O12, and the section's
only write surface: teach, revise (supersede), forget, promote, bulk forget,
prune, tidy, clean, rebuild the operator profile, import/export, and the
cursor-paged write history.

This slice moves **Knowledge › Memory** (`memory`) behind the flag, writes its
**teach and revise (supersede) dialogs ONCE** as shared Radix dialogs for both
shells, and moves the surface's **rules UP** to `src/lib/memory.ts`.

They arrive as **three legacy files**, the rules module this slice creates, and
the legacy tests:

| legacy file | nonblank | legacy primitives it borrowed | the rules / surfaces it owned |
|---|---|---|---|
| `features/memory/components/page.tsx` | 1,029 | hand-styled cards, a hand-rolled `role="dialog"` `MemoryModal` + `MemoryFormBlock` disclosure, a legacy `Segmented` (radiogroup) scope filter, `BreakdownBar`, `MetricWidget` / `MetricGrid`, `SectionPanel`, `Page`, `SkeletonGrid` / `ErrorText`, `EmptyState`, `LoadMoreFooter`, `LogHistoryPanel`, native checkboxes | the whole rule set: the profile namespace and page sizes, `parseMemoryJSON`, the profile / scope / search / type folds, the brand-new test, the write-log row mapping, the teach / supersede payload builders, every confirm and toast, `memoryExportJSON` |
| `features/memory/components/Memory.tsx` | 11 | a shim re-exporting `Memory` and the helpers from `page.tsx` | — |
| `lib/memory.ts` | 0 *(new)* | — | the rules module this slice creates (R2) |

**The legacy page stays.** `nav.tsx` lazy-imports
`features/memory/components/Memory` for the legacy console (no `?v2=1`) and the
e2e markers point at it, so the V2 surface is a new file under the flag, not a
deletion — the same call V2-3f-1, V2-3f-2, V2-3f-3 and V2-3f-4 made. What left
the legacy page is its hand-rolled modal, its disclosure blocks and every local
rule copy; its chrome and its markup stay.

The legacy test (`features/memory/components/Memory.test.tsx` 318 nonblank /
23 tests) is **untouched** and all green: the barrel keeps every export it had.
The two new test files are `lib/memory.test.ts` (365 / 30 tests) and
`v2memory.test.tsx` (924 / 58 tests).

## 1. What was there

Two facts decided the shape of this slice:

1. **The rules were behind the R2 wall.** `boundaries.test.ts` forbids shared →
   feature (`components/` and `lib/` may not import `features/`, and `ALLOWED`
   is empty). A V2 surface in `components/v2/knowledge/` therefore could not
   read a single rule the legacy page carried — the profile-facet namespace,
   the record and audit views, the two cursor page sizes, the export limit and
   filename, the 30-day prune cutoff, the three teachable types and their
   icons, the JSON import parser and export writer, the record-scope read, the
   search haystack and match, the profile fold, the visible-record fold
   (profile facets out, newest first, then scope, then search), the type
   breakdown, the scope fold and its chip-id translation, the brand-new test,
   the two payload builders, the write-log row mapping, the dialog headings,
   and every confirm and toast sentence. They move UP to `src/lib/memory.ts`
   and BOTH shells read the one copy.
2. **The write forms lived in a hand-rolled modal.** `TeachFactForm` and
   `ReviseFactForm` sat inside `MemoryModal` (`role="dialog"`, its own Escape
   listener, its own overlay and close button) wrapping a legacy `Disclosure`
   block (`MemoryFormBlock`) that repeated the same title / meta / badge header.
   That modal was the one debt `src/ds.v2.test.ts` still carried for
   `features/memory/components/page.tsx`. Writing the two forms **once** as
   Radix `Dialog`s on the V2 skin — a flat stack of two labelled fields and a
   pressed-button type picker — lets both shells open the same copy, deletes
   the legacy modal, and pays the ledger entry in the same slice.

## 2. The decisions this slice carried

### D1 — the rules move UP; both shells read one copy

`src/lib/memory.ts` (new, 0 → 399 nonblank) now holds:

- the row views `MemRecord` and `MemoryAudit` (both narrowed from the generated
  catalogue, so a rename is a compile error), the `MemoryConfirm` shape, the
  `MemoryToastTone` union and the `MemoryType` union;
- `PROFILE_PREFIX` (`"operator profile: "` — the learned profile facets,
  M1000), `MEM_PAGE_SIZE` (100), `MEM_LOG_PAGE_SIZE` (50),
  `MEMORY_EXPORT_LIMIT` (`"1000"`), `MEMORY_EXPORT_FILE`
  (`"agezt-memory.json"`), `PRUNE_DAYS` (30), `MEM_TYPES` (`FACT`,
  `PREFERENCE`, `OBSERVATION`) and `MEM_TYPE_META` (value, lowercase label,
  icon);
- `parseMemoryJSON` — bare array, `{memory:[…]}` and `{records:[…]}` wrappers,
  entries with content only (trimmed), optional subject (trimmed) / type
  (upper-cased) / confidence (positive only), drops kernel-assigned fields,
  throws on bad JSON, a non-array shape or nothing valid;
- `memoryExportJSON` — `{version: 1, memory: records}` pretty-printed;
- `memoryRecordScope` — `r.tags?.scope || ""` (the shared brain is `""`);
- `memorySearchHaystack` / `memoryMatchesQuery` — subject, content, type and
  every tag value, lowercased, empty needle matches all;
- `memoryProfile` — the `PROFILE_PREFIX` facets the general list leaves out;
- `memoryVisibleRecords` — facets out, newest first (`created_ms`), scope
  filter, then the search — in that order;
- `memoryByType` — counts over the LOADED records, a missing type as `FACT`,
  upper-cased;
- `memoryScopes` — the shared count and the per-scope counts, most populated
  first;
- the scope-chip translation (`MEMORY_SCOPE_ALL` `"*"`,
  `memoryScopeChipId` `scope:` prefix, `memoryScopeFilterId`,
  `memoryScopeFromChipId` — an id it did not mint falls back to every scope);
- `memoryBrandNew` — `!loading && recordCount === 0 && (total ?? 0) === 0 &&
  query.trim() === "" && usable === 0`;
- `memoryTeachPayload` and `memorySupersedePayload` (old id, trimmed fields,
  the old record's confidence carried when it had one);
- `MEMORY_TEACH_TITLE`, `memoryReviseTitle` (subject, else `"memory"`) and
  `memoryReviseHeading` (typed subject, else record id, else
  `"Memory revision"`);
- `memoryWriteRow` — `seq` coerced, `record_id` → `recordId`, an absent
  `ts_unix_ms` kept `null`;
- every confirm (`memoryForgetConfirm`, `memoryPromoteConfirm`,
  `memoryBulkForgetConfirm`, `memoryPruneConfirm`, `memoryTidyConfirm`,
  `memoryCleanConfirm`) and every toast (`memoryPruneNothingToast`,
  `memoryPruneDoneToast`, `memoryTidyNothingToast`, `memoryTidyDoneToast`,
  `memoryCleanNothingToast`, `memoryCleanDoneToast`,
  `memoryBulkForgetDoneToast`, `memoryLearnedToast`, `memoryImportToast`,
  `memoryProfileRebuiltToast`, `memoryOpFailedToast` and the fixed
  `MEMORY_FORGOTTEN_TOAST` / `MEMORY_REVISED_TOAST` /
  `MEMORY_PROMOTED_TOAST`).

**One rule changed on the way up.** The legacy search built its haystack with a
template literal, so a subject-less record contributed the string
`"undefined"` and searching for `undefined` matched every such record.
`memorySearchHaystack` joins only fields that ARE non-empty strings — which is
what "searchable by subject / content / tag" always meant. `lib/memory.test.ts`
pins it (*"joins only defined fields into the haystack, so a subject-less record
cannot match 'undefined'"*) and `v2memory.test.tsx` repeats it at the surface
(*"makes the search haystack drop absent fields so 'undefined' never matches"*).

The legacy page now imports `@/lib/memory` and keeps its own chrome; the V2
surface and its two shared dialogs import the same copy;
`features/memory/components/Memory.tsx` re-exports the moved rules from
`@/lib/memory` and the two forms from the shared dialogs (11 → 27).

### D2 — one implementation, two shells: the teach and revise dialogs are shared Radix dialogs

`components/v2/knowledge/memory-dialogs.tsx` (new, 323 nonblank) holds the two
forms **once**:

- `MemoryTypePicker` — the three teachable types as pressed buttons inside one
  named `role="group"` (`aria-pressed` on each, not a radio group: the legacy
  picker and the legacy tests read `aria-pressed` off the chosen button);
  label `"Memory type"` in the teach form, `"Revise memory type"` in the revise
  form;
- `TeachFactForm` — the header (subject or `"New memory"`, `{type} record`,
  a `content ready` / `needs content` badge and a type badge), the required
  `Memory content` textarea, the optional `Memory subject` input, the type
  picker, and the `Remember it` button (disabled while empty or submitting);
  it posts `/api/memory/add` with `memoryTeachPayload` and calls
  `onAdded(subject.trim())` or `onError(message)`;
- `ReviseFactForm` — prefills subject / content / type (upper-cased) from the
  record, header names it through `memoryReviseHeading`, shows a
  `revision ready` / `needs content` badge and the record's confidence as a
  percent, the required `Revise memory content` textarea, the optional
  `Revise memory subject` input, the type picker, the audit footnote, and the
  `Save revision` button (disabled while empty or submitting), and it posts
  `/api/memory/supersede` with `memorySupersedePayload` only for a record with
  an id, calling `onRevised()` or `onError(message)`;
- `TeachFactDialog` — title `Teach memory`, the description *"Memory is
  content-addressed — teaching the same fact twice dedupes."*, the form in the
  dialog body, `open` / `onOpenChange` controlled by the row;
- `ReviseFactDialog` — `open={record !== null}`, the content is rendered only
  while a record exists, the title is `memoryReviseTitle(record)`, the
  description is the audit sentence, and the form is keyed by
  `record.id ?? "memory"`.

**The legacy page opens the same dialogs.** Its hand-rolled `MemoryModal` and
`MemoryFormBlock` are deleted; `page.tsx` keeps its own chrome, its legacy
cards, `Segmented`, `BreakdownBar`, `MetricWidget` / `MetricGrid`,
`SectionPanel`, `SkeletonGrid` / `ErrorText`, `LoadMoreFooter`,
`LogHistoryPanel` and its native checkboxes, and it renders the shared
`TeachFactDialog` / `ReviseFactDialog` exactly as the V2 row does. The
`ds.v2.test.ts` ledger entry for the memory page went with the modal.

**Two identical sentences are pinned on purpose.** The revise audit sentence
appears twice inside the revise dialog — once as the `DialogDescription` and
once as the form's footnote. The test asserts the exact sentence with
`getAllByText(…).toHaveLength(2)`, so neither copy can drift (this is the m234
correction of §2 D4).

### D3 — the V2 memory surface

`components/v2/knowledge/memory.tsx` (new, 889 nonblank) draws the same
contract on the V2 layer:

- the **`Page`** — icon `Brain`, title *Memory*, width wide. Its actions: the
  header count `{shown.length}/{records.length}` plus `· X of Y loaded` when the
  store has more records than the loaded pages; the search input
  (`aria-label="Search memories"`, placeholder `search memories...`); `Teach`
  (opens the shared teach dialog); a hidden `<input type="file" accept=".json">`
  behind `Import`; `Export` (disabled on an empty store); `Tidy`, `Clean`,
  `Prune` (whose title names the 30-day cutoff); and the icon `Reload`
  (`aria-label="Reload memory"`, disabled while loading, spinning icon);
- the **Operator Profile** panel (`MemoryPanel`): status
  `{n} facet` / `{n} facets`, the description, the `Rebuild` button, and the
  facets with the `PROFILE_PREFIX` stripped from the subject (or the empty line
  *"No profile yet — it builds up as you work, or click Rebuild to synthesize
  one now."*);
- the **Hygiene** panel — only when an audit arrived and the brain is not
  brand-new: status `{usable} usable`, and the four `StatTile`s `Usable`,
  `Expired`, `Suspended`, `Conflict load` with their tones;
- the **scope `FilterChips`** — only when a private scope exists: `All` (`*`,
  the total), `Shared` (`scope:`), and one chip per private scope with its
  count;
- the **states**: `ErrorState` titled *The memories could not be read* with a
  retry that reloads; the shared `LoadingState` labelled `memories` until the
  first page arrives; the shared `EmptyState` titled *No memories yet* with its
  description; and the no-match line `no memories match “…”` when a filter
  hides a non-empty store;
- the **type breakdown** as `Badge`s (`${label} ${count}`), the **select-all**
  `Checkbox` (`aria-label="Select all loaded records"`, label
  `Select all (N)`), and the bulk toolbar (`role="toolbar"`,
  `aria-label="Bulk memory actions"`) with `N selected`, `Forget selected` and
  `Clear selection` — shown only when something is selected;
- the **record list** — `<ul aria-label="Memory records">`: per-row selection
  `Checkbox` (`Select memory {subject||id}`), the type badge, the scope `Lock`
  badge (titled *Private to “{scope}” — only that agent recalls this note*),
  the subject or `—`, the confidence percent (`conf N%`), the promote button
  only on a private record (`Share {subject||id} with every agent`, title
  *Share with every agent (promote to shared memory)*), the revise button
  (`Revise {subject||id}`, title *Revise this memory*), the forget button
  (`Forget {subject||id}`, title *Forget this memory*), the content, and the
  footer (created time, `added_by` / `updated_by`, tags minus `scope`);
- the **pager footer** — `Load 100 more memory` (disabled while loading) or the
  end marker `— end of memory —`, and the `role="alert"` line
  `couldn't load more: …` when a page fails without dropping the loaded rows;
- the **shared dialogs**, wired exactly as the legacy page wires them:
  `TeachFactDialog` (closes, toasts `memoryLearnedToast(subject)`, reloads;
  errors toast) and `ReviseFactDialog` (closes, toasts `MEMORY_REVISED_TOAST`,
  reloads; errors toast);
- the **write history** — hidden on a brand-new brain (`!brandNew`): the
  `History` heading with the count `({writeLogRows.length})`, `loading…` while
  the first page is in flight, `no entries yet` when the log is empty and
  drained, `nothing in the loaded pages — load more to search further back`
  when the loaded page is empty but older entries exist, the
  `<ul aria-label="Write history entries">` (op badge, record id in mono, agent,
  summary, timestamp when present), and the footer `Load 50 more` /
  `— end of write history —` plus the `couldn't load more: …` alert. It is the
  same `/api/memory_log` cursor pager on V2 primitives — no `LogHistoryPanel`.

Every sentence comes from `lib/memory.ts`. The legacy page keeps the legacy
primitives (`BreakdownBar`, `LoadMoreFooter`, `LogHistoryPanel`, native
checkboxes, `Segmented`) while the V2 surface draws on the V2 layer
(`Badge`s, `FilterChips`, `StatTile`s, V2 `Checkbox`s, V2 `Page` states).

### D4 — one discovery run, three corrected rows, a probe, a fresh pair

Run A (270 rows, 1,718 s) was the discovery run: **267 CAUGHT, 1 UNKNOWN
(m204), 2 ESCAPED (m234, m244)** and no other class. Each row was wrong in the
test or the row definition, not in the product code:

- **m204** (UNKNOWN) — the write-history count mutation
  `({writeLogRows.length})` → `+ 1` let the empty pre-fetch frame render `(1)`
  (0 + 1), so the tests' `findByText("(1)")` resolved **before** the first log
  page arrived. The failure landed in another test (*"reports a failed
  write-log load-more in the footer"*), not in the rule's own test, so the row
  came out UNKNOWN. The mutation is now `+ 2` — no frame renders the expected
  `(1)`, and the failure lands where it belongs. Probed alone: **CAUGHT by
  *"lists the write log, counts it, and pages it with the cursor"***.
- **m234** (ESCAPED) — the revise form's audit footnote was mutated
  (`…and keeps the previous version for audit.` dropped) while the dialog's
  `DialogDescription` kept the full sentence; the test's regex matched either
  copy. The test now asserts the exact sentence **twice**:

  ```ts
  // The audit promise is stated twice on purpose: the dialog's description
  // and the form's footnote. Pinning both keeps either from drifting.
  expect(
    within(dialog).getAllByText(
      "A revision writes a replacement record and keeps the previous version for audit.",
    ),
  ).toHaveLength(2);
  ```

  Probed alone: **CAUGHT by *"renders ReviseFactDialog only for a record,
  named after it, and prefills the form"***.
- **m244** (ESCAPED) — `ui.toast(t.message, t.tone);` occurs twice in the
  legacy page (the import flow and the profile rebuild). The row carried
  `nth=1`, which mutated the import toast instead of the rebuild toast, so the
  rule's own test never saw it. The row is now `nth=2` (the rebuild call).
  Probed alone: **CAUGHT by *"Operator profile card (M1000) renders profile
  facets and rebuilds on demand"***.

The three corrected rows were probed together: **3/3 CAUGHT**, exit 0. Because
a test file changed (`v2memory.test.tsx`), the whole suite re-ran (**229 files /
3,000 tests**), the residue baseline was captured again, and a **fresh pair B
and C** ran on the final tree — that pair is §5.2.

## 3. What this slice built

### 3.1 `lib/memory.ts` (new, 399 nonblank)

A pure module: no React, no fetch, no render. The record and audit views
indexed on the generated catalogue, the constants, the folds, the payload
builders, the headings, the write-log row mapping, every confirm and every
toast — §D1. Read by BOTH the V2 surface, the two shared dialogs and the legacy
page.

### 3.2 `components/v2/knowledge/memory.tsx` (new, 889 nonblank)

`MemoryV2` and the local `MemoryPanel` — §D3.

### 3.3 `components/v2/knowledge/memory-dialogs.tsx` (new, 323 nonblank)

`MemoryTypePicker`, `TeachFactForm`, `ReviseFactForm`, `TeachFactDialog`,
`ReviseFactDialog` — §D2.

### 3.4 the wiring, the legacy page and the gates

- `App.tsx` — 1,029 → 1,039 (+10): the lazy `MemoryV2` import (with the
  comment naming the shared dialogs) and the `v2 && active === "memory"` branch
  placed first in `v2KnowledgeView` (before `world`), so the dispatch's tail
  is unchanged.
- `features/memory/components/page.tsx` — 1,029 → 675 (−354): its
  `MemoryModal`, `MemoryFormBlock`, its type picker and every local rule copy
  are gone; it imports `@/lib/memory` and opens the shared dialogs, keeps its
  own chrome, its legacy primitives and its own markup.
- `features/memory/components/Memory.tsx` — 11 → 27 (+16): barrel re-export of
  `Memory`, the moved rules from `@/lib/memory`, the two forms from the shared
  dialogs and the two view types. `nav.tsx`'s lazy import is unchanged.
- `ds.v2.test.ts` — 427 → 431 (+4): the ledger entry for
  `features/memory/components/page.tsx` (`1`) is gone, replaced by the comment
  naming the paid debt; stale 0.
- `app/api/payloadtypes.ratchet.test.ts` — 785 → 786 (+1): the
  `// @own v2memory.test.tsx:ApiOpts | the V2 Memory test's mock-routing
  options, not a daemon row` pin for the test fixture's local type.
- The untouched two (`features/memory/components/Memory.test.tsx`, `nav.tsx`)
  — 1,118 → 1,118 (0).

### 3.5 The tests

- `lib/memory.test.ts` (new, 365 nonblank): **30 tests** across seven
  describes — `parseMemoryJSON` (4: the three shapes, content plus optionals
  and kernel-field drops, blanks and zero confidence skipped, the three
  throws), the memory record fold (9: the profile namespace, newest-first sort,
  the scope read, the scope fold, the scope-then-search order, the
  case-insensitive search, the defined-fields haystack, the type breakdown, the
  write-log row), the brand-new brain test (1: all five clauses), the scope
  chip translation (2: round-trip, unminted fallback), the memory write
  payloads and headings (5: teach trims, supersede old id and carried
  confidence, zero vs absent confidence, the revise title and heading, the
  export wrapper and the constants), the memory confirm sentences (4: forget
  with and without a subject, promote, bulk forget, prune / tidy / clean) and
  the memory toast sentences (5: the three nothing lines, the three done
  lines plus bulk / learned / import / rebuild, the failure format).
- `v2memory.test.tsx` (new, 924 nonblank): **58 tests** across seven
  describes — the record list (11: first page with facets out and newest
  first, type / scope / confidence / attribution, the type breakdown and
  `N of TOTAL loaded`, the loading state, the empty state hiding diagnostics,
  the error state with retry, search and its no-match line, the scope chips and
  back to All, no chips when every record is shared, the cursor pager and its
  end marker, a failed load-more), the operator profile and hygiene (6: the
  facets, the empty profile, Rebuild and its toast, an empty-store rebuild
  toast, the four tiles and the brand-new hide, the no-usable hide), the row
  actions (17: teach through the shared dialog, the no-subject `Memory added`
  toast, the failed add keeping the dialog open, revise through the shared
  dialog, forget with confirm / decline / failure, promote and the shared
  record's absent control, export the whole store and its failure, import with
  skip-and-count and a bad file, bulk forget with confirm and a failure, the
  tick and clear), the hygiene writes (8: tidy dry-run / nothing / cancelled /
  failure, clean dry-run / nothing, prune dry-run / nothing), the shared write
  dialogs (4: the teach dialog's close button posting nothing, the teach dialog
  open gate and post, the revise dialog's record gate, name and prefill, the
  subject-less `Revise memory` name), the write history (5: the count and
  cursor page, `no entries yet`, the empty loaded page with older entries, the
  failed load-more footer, the brand-new hide) and the wiring (7: the V2
  surface and dialogs read the lib and no feature, the lib imports no feature
  or component, the legacy page reads the shared rules and opens the shared
  dialogs, the legacy barrel re-exports them, the App dispatch names the
  surface, the paid `ds.v2` ledger entry and the payload pin, the haystack
  rule).
- The legacy `Memory.test.tsx` — **23 tests**, untouched, all green.
- The 10-file gate set: `lib/memory.test.ts` (30) +
  `features/memory/components/Memory.test.tsx` (23) + `v2memory.test.tsx`
  (58) + `payloadtypes.ratchet.test.ts` (3) + `viewrows.ratchet.test.ts` (2) +
  `requestrows.ratchet.test.ts` (2) + `viewtypes.ratchet.test.ts` (1) +
  `boundaries.test.ts` (2) + `ds.v2.test.ts` (10) + `tokens.v2.test.ts` (11) =
  **142 tests**.

## 4. The gates

| gate | result |
|---|---|
| `tsc --noEmit` | exit 0 |
| `knip --reporter json` | `{"issues":[]}` |
| the whole vitest suite | **229 files / 3,000 tests passed** |
| the 10-file gate set (the one every mutation was asked of) | green (10 files / 142 tests) |
| the 14 Go gates (`v2_3e7b_go_gates.ps1`) | 0 findings on every one: gofmt · vet · build · test openapi · staticcheck · structure-md · archcheck · bodydoor · deadcodecheck · depscheck · sdkgen · changelog-lint · docclaimscheck · docsindex |
| `go test -count=1 ./...` | exit 0 |
| gitleaks, frontend (`--no-git`) | `no leaks found` (8.09 MB), exit 0 |
| gitleaks, repo with baseline | `no leaks found` (488.29 MB / 3,093 commits, 1m10.2s), exit 0 |
| `npm run build` + a second build | 167 files, 0 byte-differing on rebuild |
| `webui-e2e.ps1` | **133 passed**, `WEBUI-E2E PASS`, exit 0 (first local run; 1 skipped — `v2-policy.spec.ts:119`, the demo-daemon capability skip; see §5.6) |

The 10 gates are `lib/memory.test.ts` · `Memory.test.tsx` ·
`v2memory.test.tsx` · `payloadtypes.ratchet.test.ts` ·
`viewrows.ratchet.test.ts` · `requestrows.ratchet.test.ts` ·
`viewtypes.ratchet.test.ts` · `boundaries.test.ts` · `ds.v2.test.ts` ·
`tokens.v2.test.ts`.

**The local set is not a subset of what CI runs.** CI runs the whole suite, the
Go gates and the bundle check on Linux; the local set here is a superset of the
files this slice touches, and the whole suite ran too.

## 5. The proof

### 5.1 The mutation table

**270 mutations over 5 files**, asked of the **same 10 gates for every
mutation** — narrowing the set per mutation would let a mutation "pass" by
being run against the wrong tests. Classes are separated because a harness that
cannot tell its own failure from a catch reports a green run over a red tree:
`CAUGHT` (an assertion failed **and** the failing test is the one whose name
carries this rule), `ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND`,
`UNKNOWN`. A crash is never a catch.

| range | file | what it breaks |
|---|---|---|
| m001–m091 | `lib/memory.ts` | every constant (`PROFILE_PREFIX`'s trailing space, `MEM_PAGE_SIZE`, `MEM_LOG_PAGE_SIZE`, `MEMORY_EXPORT_LIMIT`, `MEMORY_EXPORT_FILE`, `PRUNE_DAYS`, `MEM_TYPES`, `MEM_TYPE_META`'s preference row); `parseMemoryJSON` (bare array, both wrappers, the throw, content trim / skip, subject trim / omit, type upper-case / omit, confidence zero / omit, the nothing-valid throw); `memoryExportJSON` (wrapper key, indent); `memoryRecordScope`; `memorySearchHaystack` / `memoryMatchesQuery` (tag values, the defined-only filter, empty needle, trim / lower-case, `includes`); `memoryProfile` / `memoryVisibleRecords` (prefix in and out, newest-first sort, scope filter, empty-query shortcut, match filter); `memoryByType` (default, upper-case, count); `memoryScopes` (scoped count, shared count, sort); the scope chip translation (`memoryScopeChipId`, `memoryScopeFilterId`, the all / prefix parse, the unminted fallback); `memoryBrandNew` (each of its five clauses); the payload builders (`memoryTeachPayload`'s two trims, `memorySupersedePayload`'s old id and fields, confidence carried and absent); the headings (`memoryReviseTitle`, `memoryReviseHeading`, `MEMORY_TEACH_TITLE`); `memoryWriteRow` (seq, record id, absent timestamp); the six confirm objects (forget message / title, promote title / scope, bulk title plural / soft-delete sentence, prune default days, tidy confirm label, clean confirm label); the nothing / done toasts (prune days, tidy, clean, the three done counts, bulk plural, learned sentence, import count and tone, rebuild empty-store line and facet plural, the three fixed toasts) and `memoryOpFailedToast`'s format |
| m092–m211 | `components/v2/knowledge/memory.tsx` | the two pagers' page sizes; the `sawLoad` / `loadedOnce` gate; the meta read (the audit fetch, the `limit=1` probe, both stores, the mount effect); export (`limit`, the failure toast); import (the post, skip-and-count, the bad-file toast); rebuild (endpoint, the toast args, the error toast); forget (confirm, decline, endpoint id, toast, reload, failure); prune / tidy / clean (the dry-run flag and its count field, the zero branch, the confirm, the decline, the execute flag, the done count, the failure toast); the derived memos (`byType`, `scopes`, `shown`, `profile`, `editingRecord`, `brandNew`'s args); selection (per-row tick, select-all, clear, the live-id filter); bulk forget (confirm, ids, the `forgotten` fallback, toast, clear, reload, failure); the header (count and loaded-of-total, the search placeholder and handler, Teach / Import / Export disabled-empty / Tidy / Clean / Prune titles, labels and presses, Reload's title, label, press, disabled and spinner); the panels (Operator Profile status / plural / description / Rebuild, the prefix strip, the empty-profile line; Hygiene's `!brandNew` gate, status, four tiles and tones); the scope `FilterChips` (gate, ids, labels, counts, change); the states (error title and retry, loading gate and label, the two empty sentences, the no-match line); the type badge text; the select-all checkbox and label; the toolbar (count, Forget selected, Clear selection); the records list and every row part (selection aria-label, type badge, scope badge and title, subject fallback, confidence, the promote / revise / forget gates and labels, content, created, attribution, tags minus scope); the pager footer (hasMore, step, end marker, error line); the two dialogs' callbacks (open, added, revise error, close); the write history (the `!brandNew` gate, the count, the loading / no-entries / empty-loaded-page lines, the `ul`, the row fields and timestamp, the footer step / end marker / error line) |
| m212–m240 | `components/v2/knowledge/memory-dialogs.tsx` | the type picker's group label and pressed state; the teach form's header (subject fallback, type line, the ready / needs-content badge, the type badge), the two field labels and placeholders, the type picker labels, `Remember it`'s label, disabled gate, press and spinner, the post (endpoint, payload, `onAdded(subject.trim())`, `onError`); the revise form's prefill (subject, content, upper-cased type), its header (heading, badge, confidence percent), its two fields, its type label, the audit footnote, `Save revision`'s disabled gate, post, payload, `onRevised`, `onError`; the two dialogs (titles, descriptions, the teach `open` gate, the revise `open={record !== null}` gate and the record key) |
| m241–m267 | legacy `features/memory/components/page.tsx` | the audit and meta reads and both stores; the profile facets and Rebuild (its toast and reload); the scope `Segmented` (gate, the `*` translation, option labels and counts); select-all and the bulk toolbar; bulk forget (confirm, ids, toast, clear, reload, failure); promote and forget gates; the clean flow (dry run, nothing branch, confirm, execute, done toast); the pager footer; the shared dialog wiring |
| m268–m270 | `App.tsx` | the lazy import path, the default-export mapping, the `active === "memory"` dispatch branch and its JSX child (the wiring test scans the source) |

**Six literals occur more than once and carry a deliberate `nth`** — m196
(`nth=1`), m214 (`nth=1`), m218 (`nth=1`), m227 (`nth=2`), m230 (`nth=2`) and
m244 (`nth=2`, the §D4 correction); the rest are single-occurrence `nth=1`.
The dry run applied **270 of 270** and the generator reported no NOT FOUND, no
MULTI and no BAD-COMMAND.

### 5.2 Runs B and C

**270 mutations, all caught with the expected assertion, run twice, and the
two reports are byte-identical** — SHA-256
`8904BC5178D51EE5EA0E28EB28F0B569091A36A6FE03B13400222CE52353FDB5`, **102,333 bytes each, 0 lines differing of 270**. Both
reports carry `CAUGHT=270` and no other class, and all 270 ids appear exactly
once. The reports carry no timing, so the only thing that may differ between
two identical runs is nothing at all. Run B took 1,810 s and run C
1,681 s.

Run A is the discovery run described in §2 D4 — it is **not** the reported
proof (one UNKNOWN row and two escaped rows). The recorded pair is the fresh B
and C on the final tree, after the three row/test corrections and the baseline
re-capture.

**The failure mode 7b found is absent here, and it was looked for.** In 7b a
gate was RED for the whole run, so its failure appeared in the `Hits` column of
**every** row. Here the `Hits` column was read across all 270 rows:
**618 hit entries, 106 distinct failing tests, the
most frequent appearing in 21 rows, none in all 270**, and **no row
with an empty `Hits` column**. A green verdict over a set that contains a
permanently red gate would have shown up as one test in every row.

### 5.3 The residue scans

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence, so the **tree** is asked: the five mutated files
compared **byte for byte** against a baseline captured **before** the pair, the
file set under `frontend` compared against the set captured at the same moment,
the 10 gates, and the whole frontend typecheck.

Two scans ran on the reported tree — **after run B** and **after run C** — and
both printed `compared 5 file(s) against the baseline`,
`frontend file set: 10 line(s) before, 10 now`, `NO RESIDUE —
the tree is the tree the gates were asked about`, and exited 0. A third ran by
hand on the finished tree, after the documentation edits and before the
commit, with the same output.

The 10 lines in the file set are exactly this slice's, so no file
appeared or vanished under the runs.

**The scan was probed, not assumed.** The probe points the same comparison at
three scratch trees under `.temp_files` (the repository is never touched): a
pristine copy exits 0; the same copy carrying mutation m002 (a leftover
`MEM_PAGE_SIZE = 99`) is rejected **on `src/lib/memory.ts`**; and a copy
carrying a mutated empty-state title (`No memory yet`) is rejected **on
`src/components/v2/knowledge/memory.tsx`** — `THE SCAN BITES: a pristine tree
passes, a one-line leftover is rejected on the right file`, exit 0.

### 5.4 The bundle

`kernel/webui/dist` is committed and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

**165 → 167 files, 3,009,147 → 3,027,534 bytes (+18,387).** Two files appeared (`memory-*.js`, `memory-dialogs-*.js`) and none vanished; chunks are paired by **prefix**, because Vite renames a chunk whose content changed: **164 prefixes, 159 identical in size, 5 changed, 94 paths hash-renamed.**

| prefix | before | after | delta |
|---|---|---|---|
| `assets/memory.js` *(new)* | 0 | 16,402 | **+16,402** |
| `assets/memory-dialogs.js` *(new)* | 0 | 12,455 | **+12,455** |
| `assets/Memory.js` | 24,791 | 14,092 | **−10,699** |
| `assets/index.js` | 225,007 | 225,250 | **+243** |
| `assets/index.css` | 138,992 | 138,978 | **−14** |

The two new prefixes are the V2 surface's own lazy chunk (`memory.js`, 16,402) and the shared chunk (`memory-dialogs.js`, 12,455) that carries the teach and revise dialogs — BOTH shells import it; `Memory.js` (the legacy page's chunk) shrinks from 24,791 to 14,092 (−10,699) because its hand-rolled modal and every local rule copy left it for the shared lib and that shared chunk. The shell's entry chunks move by a few bytes (`index.js` +243, `index.css` −14) and the other 159 prefixes are identical in size.

Three prefixes carry more than one chunk before and after: `assets/oversight.js` (2 files → 2) 16,467 → 16,467, `assets/sandbox.js` (2 → 2) 13,014 → 13,014 and `assets/skills.js` (2 → 2) 23,589 → 23,589.

The slice's own words resolve in one file each, which is the measurement that says this bundle is this slice: `Search memories` and `— end of memory —` each appear in **exactly one** file under `dist/assets` — `memory-Cc3_iHnw.js`, the V2 surface's chunk — and `Teach memory` and `Memory is content-addressed` each in **exactly one** — `memory-dialogs-D7U8pfZX.js`, the new shared chunk.

**The rebuild reproduces the bundle byte for byte**: a second `npm run build`
produced **167 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of
the git object at `HEAD` (`4ad9f854`) and never from a remembered number — a
file that does not exist there counts 0 (which is how the three new production
files and the two new test files report). Two independent implementations —
PowerShell with .NET file IO, and Node with `git show` + `fs` — agree on
**every row, all three subtotals and the total** (16 lines each, normalized:
0 differing).

**Group 1, the 12 files this slice touched: 2,069 → 3,352 production (+1,283)
and 1,212 → 2,506 tests (+1,294). Group 2, the two files it did not: 1,118 →
1,118 (0).**

| file | before | after | delta |
|---|---|---|---|
| `lib/memory.ts` *(new)* | 0 | 399 | +399 |
| `components/v2/knowledge/memory.tsx` *(new)* | 0 | 889 | +889 |
| `components/v2/knowledge/memory-dialogs.tsx` *(new)* | 0 | 323 | +323 |
| `features/…/page.tsx` | 1,029 | 675 | **−354** |
| `features/…/Memory.tsx` | 11 | 27 | +16 |
| `App.tsx` | 1,029 | 1,039 | +10 |
| **group 1, production (6 files)** | **2,069** | **3,352** | **+1,283** |
| `lib/memory.test.ts` *(new)* | 0 | 365 | +365 |
| `src/v2memory.test.tsx` *(new)* | 0 | 924 | +924 |
| `ds.v2.test.ts` | 427 | 431 | +4 |
| `app/api/payloadtypes.ratchet.test.ts` | 785 | 786 | +1 |
| **group 1, tests (4 files)** | **1,212** | **2,506** | **+1,294** |
| `features/…/Memory.test.tsx` and `nav.tsx` (2 files) | 1,118 | 1,118 | **0** |
| **TOTAL over the 12 measured files** | **4,399** | **6,976** | **+2,577** |

**Split by what it is: production +1,283, tests +1,294.** Production is the
three new files (399 + 889 + 323 = 1,611), the barrel (+16) and `App.tsx`
(+10) against the legacy page (−354): 1,611 + 16 + 10 − 354 = 1,283. Tests are
the two new test files (365 + 924 = 1,289), the `ds.v2` ledger comment (+4)
and the payload pin (+1): 1,289 + 4 + 1 = 1,294.

**The 12-file window is this slice's own, so its TOTAL is not a trend line
against 3f-4's 15-file window (6,227)** — the two windows do not contain the
same files.

**The two untouched files are a measured zero**, which is what "the legacy
tests and the legacy console's lazy import did not move in this slice" means as
a number rather than as a promise.

### 5.6 The e2e gate

`scripts/webui-e2e.ps1` boots the real daemon with the `go:embed`-ded SPA and
drives it in headless Chromium — 24 specs, 134 `test()` calls.

**First local run: `133 passed` (2.0 m), 1 skipped, `WEBUI-E2E PASS`, exit 0.** The one skipped test is `v2-policy.spec.ts:119` (*"the trust-level dialog is a radiogroup that Escape closes"*), the demo-daemon capability skip the 3f-4 discovery run also reported — a spec and a row untouched by this slice. No test failed and no retry fired; the 134 `test()` calls are 133 passed plus that one skip. CI, on Linux with its own retries (`retries: 2` in `playwright.config.ts`), remains the authority for this gate.

## 6. What did not change

- **The daemon.** No Go file, no route, no schema, no payload: this is a
  frontend move plus one new surface and two shared V2 dialogs.
- **The legacy surface's behaviour.** `page.tsx` keeps its chrome, its markup
  and its legacy primitives; the shared dialogs replace the hand-rolled
  `MemoryModal` with the same fields, payloads, confirmations and toasts, and
  the shared rules are the same rules the page always carried.
- **The legacy test.** `Memory.test.tsx` (23) is untouched and green.
- **`nav.tsx`.** Untouched (measured zero, with the legacy test): the legacy
  console keeps its lazy import of the memory feature barrel.
- **The R2 gates.** `boundaries.test.ts`'s `ALLOWED` is still empty;
  `ds.v2.test.ts`'s ledger entry for the memory page is **paid** (removed, with
  the comment saying why), its legacy-primitive allowance is still the single
  `components/ui/feedback` entry, and the native `<select>` count is still
  five, Memory carrying none.
- **`tokens.v2.test.ts`.** Untouched and green over the new surfaces.
- **`payloadtypes.ratchet.test.ts`.** The one added line is a `@own` pin for
  the V2 test's local `ApiOpts` mock-routing type — a test fixture, not a
  daemon row.
- **The wire.** `/api/memory` and its cursor parameters,
  `/api/memory/{add,audit,forget,prune,tidy,clean,promote,bulk_forget,supersede}`,
  `/api/profile/rebuild` and `/api/memory_log` (limit / cursor) keep their
  parameters, bounds, sentences and toasts.
- **No CHANGELOG entry** — V2 slices have none in the current practice.

### Documentation rows corrected here, and why they are in this slice

Four files, each edit asserted to match exactly once (a script that silently
matches nothing reports a documentation update that did not happen), plus the
evidence in the same commit:

| file | what changed |
|---|---|
| `architecture/11-frontend-console.md` | the Knowledge › Memory row gains the V2 surface and what it is; the `memory.ts` lib row names the moved rules; the `memory` feature line names the barrel, the legacy page, the shared dialogs and the V2 surface |
| `architecture/NEXT.md` | the landed V2-3f-5 block (§5's numbers and no others), the shared dialogs, and the next slice |
| `docs/CONSOLE-V2-PLAN.md` | the V2-3f row (V2-3f-5 SHIPPED) and the O12 marker |
| `docs/CONSOLE-IA.md` | the Knowledge Memory row says what the V2 memory surface is and where the rules live |

## 7. What comes next

**O12 is complete.** All five Knowledge surfaces (the Thinking Partners, World,
Data, Artifacts and Memory) are on the V2 layer behind the flag.

**The next slice is V2-3g — Connect** (Providers, Routing, Channels,
Integrations), the next section on the V2 layer.

**V2-4 (the cut)** — removing the legacy console — still needs an explicit
decision before it happens.

The open IA question in `nav.tsx` is still open and is not a panel's.
