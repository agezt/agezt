# V2-3f-2 — Knowledge, part two: the World row moves to the V2 layer

V2-3f is the **Knowledge** section. **O12** cut it into **five slices by
surface**: **V2-3f-1** (the Thinking Partners — Research, Analyst, Reflect)
landed first, and this slice is **V2-3f-2: World**, then **V2-3f-3** Data,
**V2-3f-4** Artifacts and **V2-3f-5** Memory last — because Memory is the
section's only write surface and carries the cursor pager.

This slice moves **Knowledge › World** (`world`) behind the flag and writes
its three write forms **once** for both shells.

They arrive as **three legacy files** plus the legacy test:

| legacy file | nonblank | legacy primitives it borrowed | the writes it owned |
|---|---|---|---|
| `features/world/components/page.tsx` | 752 | a hand-rolled `role="dialog"` `WorldModal` with its own focus trap, Escape handling and scroll lock; a `WorldChipPicker` re-implementing the pressed-button picker for every field; local `kindBreakdown` / `parseWorldJSON`; a `WorldEntity` type in `components/types.ts`; a `SkeletonList` / `ErrorText` pair; an operations log that read `entity_type:entity_id` and `field` | `/api/world/add`, `/api/world/relate`, `/api/world/edit`, `/api/world/forget` |
| `features/world/components/World.tsx` | 18 | a shim re-exporting `World` from `page.tsx` | — |
| `features/world/components/types.ts` | 15 | `WorldEntity` | — |

**The legacy page stays.** `nav.tsx` lazy-imports `features/world/components/World`
for the legacy console (no `?v2=1`) and the e2e markers point at it, so the V2
surface is a new file under the flag, not a deletion — the same call V2-3f-1
made for the Thinking Partners.

The legacy test (`features/world/components/World.test.tsx`, 307 nonblank / 22
tests) is adapted where the shared dialog changed its close button and gains
five tests for the shared rules; the behaviour it checks is the same.

## 1. What was there

Two facts decided the shape of this slice:

1. **The rules were behind the R2 wall.** `boundaries.test.ts` forbids shared →
   feature (`components/` and `lib/` may not import `features/`, and `ALLOWED`
   is empty). A V2 surface in `components/v2/knowledge/` therefore could not
   read a single rule or type the legacy page carried. They move UP to
   `src/lib/world.ts` and BOTH shells read the one copy — the same move
   V2-3d-4 made for `lib/council.ts` and V2-3f-1 for `lib/knowledge.ts`.
2. **The legacy surface carried defects that were behavioural, not paint.**
   Its operations log read `entity_type:entity_id` and `field` — fields the
   daemon never sends (the row is `op`, `what`, `label`, `seq`, `ts_unix_ms`) —
   so every legacy row was a bare badge over blank text. Its `/api/world` read
   had no `LoadingState` and no `ErrorState` with a retry (a `SkeletonList` and
   a red `ErrorText` over an empty table). `relation_count` fell back to a
   `d.relations` field the answer never carried. And the three write forms sat
   in a hand-rolled `role="dialog"` modal with two nested folds inside a dialog
   that was already the thing the operator opened.

## 2. The decisions this slice carried

### D1 — the rules AND the wire views move UP; both shells read one copy

`src/lib/world.ts` (new) holds:

- the three daemon-row views — `WorldEntity`, `WorldEdge`, `WorldLogOp`;
- the windows and vocabularies — `WORLD_ROW_WINDOW` (60), `WORLD_KINDS` (9),
  `WORLD_VERBS` (7);
- the pure rules — `kindBreakdown`, `entityMatches` / `filterEntities`,
  `parseWorldJSON` / `worldExportJSON`, `worldEntityNames`,
  `worldRelationCount`, `worldEmptyMatch`, `worldAliases` / `worldAttrs` /
  `worldFactCount`, `worldRelateValid` / `worldRelateLabel`,
  `worldForgetEntityConfirm` / `worldForgetRelationConfirm`;
- the import rules — `WorldImportResult` (the shape), `importWorldText` (the
  writes), `worldImportSummary` / `worldImportTone`;
- `worldLogOp` — the log row picked with a type guard, so a wrong-typed or a
  legacy `entity_type` / `field` row reads as `—` instead of `"undefined"`.

The legacy page now imports `@/lib/world` and keeps its own chrome; the V2
surface imports the same copy. `payloadtypes.ratchet.test.ts` is untouched:
the slice adds no wire shape the catalogue did not already carry.

### D2 — one implementation, two shells: the three forms are shared Radix dialogs

`components/v2/knowledge/world-dialogs.tsx` (new) holds the three write forms
**once**, as Radix `Dialog`s on the V2 skin:

- `WorldAddDialog` (`size="md"`, title *Add entity*) — `WorldAddForm`: the kind
  `FilterChips` ("Entity kind", default `person`), the name `Field`, Enter
  submits, `POST /api/world/add` `{ name: trimmed, kind }`, toast
  `Added {kind} “{name}”`;
- `WorldRelateDialog` (`size="md"`, title *Relate entities*) — `WorldRelateForm`:
  from / verb / to `FilterChips`, the first two entities pre-selected, a
  self-edge disabled by `worldRelateValid`, `POST /api/world/relate`
  `{ from, verb, to }`, toast `worldRelateLabel(...)`;
- `WorldEditDialog` (`size="lg"`, title `Edit {name || "entity"}`) —
  `WorldEditForm`: aliases input, key/value attribute rows with add / remove,
  the fact count badge, `POST /api/world/edit` `{ id, aliases: worldAliases,
  attrs: worldAttrs }`, toast `Updated “{name}”`.

**The legacy `WorldModal` and `WorldChipPicker` are deleted**, and
`features/world/components/types.ts` is deleted (`WorldEntity` lives in
`lib/world.ts`). `ds.v2.test.ts` drops the `features/world/components/page.tsx`
ledger entry — the world modal debt is paid — and `features/world/components/World.tsx`
becomes a barrel re-export of the shared rules and dialogs. Both the V2 surface
and the legacy page open the same three dialogs.

**The folds are gone, on purpose.** The legacy edit form folded aliases and
attributes behind two disclosures inside a dialog that was already a dialog;
the shared form draws each section flat, because a dialog is fold enough and a
labelled region that shares a name with the control inside it is an accessible
name that answers to two elements.

### D3 — the V2 surface, the V2 states, and the legacy defects that stop

`components/v2/knowledge/world.tsx` (new) draws the row behind the flag:

- a `Page` (icon `Globe`, title *World*, width `wide`, a ghost Refresh whose
  `RefreshCw` spins while loading and is disabled meanwhile);
- the **states** — `LoadingState` *"world model"* until the first read settles,
  `ErrorState` *"The world model could not be read"* with a retry (and the
  Refresh) instead of a skeleton over a red text line, `EmptyState` *"No
  entities yet"* before the first entity, and the shared `worldEmptyMatch`
  sentence when a filter matches nothing;
- the **counts and the actions** — `{ents.length} entities · {rels} relations`
  (through `worldRelationCount`, so `relation_count` including zero is
  preferred and the edge rows are the fallback — the dead `d.relations`
  fallback is gone), Import (opens the hidden JSON file input), Export
  (disabled when there are no entities), Add entity, Relate (disabled below
  two entities);
- the **kind breakdown** as a stacked bar (`aria-label="Entities by kind"`,
  each segment `title={`${count} ${label}`}`) beside the kind `FilterChips`
  (only when more than one kind is present; the "all" chip carries the total);
- the **graph** — the existing `components/WorldGraph.tsx` (not moved) for two
  or more entities, handed only the entities that carry an `id`;
- the **relations table** — *Relations (N)*, `caption="Relations in the world model"`,
  Figure *From / Verb / To / Actions*, endpoints resolved through
  `worldEntityNames` with the raw id as fallback, a Forget that asks
  `worldForgetRelationConfirm(from, verb, to)` and posts
  `/api/world/forget` `{ id }`, and the 60-row window;
- the **search** — the filter field appears past four entities and the
  `shown/total` count once a query is typed; a trimmed lower-case query matches
  name, kind or alias through `filterEntities`; changing the query or the kind
  resets the entity window to 60;
- the **entities table** — `caption="World entities matching the current filter"`,
  Figure *Kind / Entity / Weight / Actions*, `w={weight}` or `—`, Edit and
  Forget only when the row carries an `id` (a kernel view row without one
  cannot be written), a Forget that asks `worldForgetEntityConfirm(name)` and
  posts `/api/world/forget` `{ id }`, and the 60-row window;
- the **row windows** — `WindowMore`: `Load {min(60, remaining)} more
  entities/relations` while rows remain, `— end of entities/relations —` once
  every row is on screen, nothing when the list never exceeded 60;
- the **operations log** — `OperationsLog` on `useWorldLogPager(50)`: a V2
  Table `caption="World-model operations, newest first"` reading the **real**
  daemon fields (`op`, `what`, `label`, `ts_unix_ms`, through `worldLogOp`),
  the `(N)` count hidden while loading, a failed read as the pager's error
  message, `loading…` on the first page with no rows, `no entries yet` only
  when the page is empty and the cursor has no more, `nothing in the loaded
  pages — load more to search further back` when the cursor still has more,
  `moreError` beside the load button, and `Load 50 more operations` (disabled
  as `Loading…`) only while `hasMore`.

**Two legacy defects stop at the V2 surface (flagged).** The V2 operations log
reads the fields the daemon actually sends; the legacy log panel is
deliberately unchanged (the V2-3f-1 Reflect precedent — the legacy surface is
not repaired here, the V2 surface is). The `/api/world` read gains the V2
states. The dead `d.relations` fallback is gone through `worldRelationCount`.

### D4 — one discovery run, six corrected rows, a probe, a fresh pair

Run A (243 rows, 1,877 s) was the discovery run: **237 CAUGHT, 5 ESCAPED,
1 UNKNOWN** and no other class. Every non-caught row was wrong, not the code:

- **m057** (UNKNOWN) — the row's find lands in `worldForgetRelationConfirm`
  (`danger: true` → `false`), but its `own` label named the **entity** forget
  test. The relation test failed for it and the harness refused to call a
  failure by another rule a catch. The `own` label was corrected to
  `builds the relation forget confirmation naming the edge`; the row itself
  was already right.
- **m069** (ESCAPED) — `for (const r of relations)` → `relations.slice(0, 1)`:
  the import fixture carried **one** relation, so a one-relation loop satisfied
  it. The fixture now carries two relations and the test asserts both
  `postAction` calls by ordinal (and the reject-one test counts two relation
  attempts).
- **m172** (ESCAPED) — the log's `{pager.hasMore && (` → `{true && (`: the
  empty-log test never reaches that branch (it renders `no entries yet`
  instead), so nothing asked for the load button to be **absent** when rows
  are on screen and the cursor has no further page. A test now draws one row
  with `hasMore: false` and asserts the table is there and no load button is.
- **m218, m220** (ESCAPED) — `title="Add entity"` / `title="Relate entities"`
  occurs **twice** in `world-dialogs.tsx` (the submit button's `title`
  attribute first, the `DialogTitle` second); the table mutated occurrence 1,
  the tooltip, which changes nothing a test can see. Both rows now carry
  `nth: 2`, the dialog title — which the existing
  `findByRole("dialog", { name: "Add entity" })` /
  `{ name: "Relate entities" }` assertions catch.
- **m242** (ESCAPED) — `({ default: m.WorldV2 })` → `({ default: m.WorldV2x })`
  slipped past `toContain("m.WorldV2")`, a substring check that the broken
  name still satisfies. The wiring test now matches the whole lazy mapping
  `import("…/world").then((m) => ({ default: m.WorldV2 }))` as a regex.

The six corrected rows were probed alone: **6/6 CAUGHT in 42 s**, each by its
own rule test, no other class. Because two test files changed (one fixture, two
new/stronger assertions) and the mutation table changed (`own` on m057 and
m172, `nth` on m218/m220), the whole suite re-ran (**224 files / 2,751
tests**), the residue baseline was captured again, and a **fresh pair B and C**
ran on the final tree — that pair is §5.2.

## 3. What this slice built

### 3.1 `lib/world.ts` (new, 363 nonblank)

A pure module: no React, no fetch, no render. The three row views above, the
windows and vocabularies, `kindBreakdown`, `entityMatches`, `filterEntities`,
`parseWorldJSON`, `worldExportJSON`, `worldEntityNames`, `worldRelationCount`,
`worldEmptyMatch`, `worldAliases`, `worldAttrs`, `worldFactCount`,
`worldRelateValid`, `worldRelateLabel`, `worldForgetEntityConfirm`,
`worldForgetRelationConfirm`, `WorldImportResult` / `importWorldText`,
`worldImportSummary` / `worldImportTone` and `worldLogOp`. Read by BOTH the V2
surface (and its dialogs) and the legacy page.

### 3.2 `components/v2/knowledge/world.tsx` (new, 560 nonblank)

`WorldV2` with its three local pieces — `Breakdown` (the stacked bar and its
legend, largest-first, `SEG_SHADE`), `WindowMore` (the 60-row footer) and
`OperationsLog` (the cursor-paged table, `LOG_PAGE = 50`). State: `q`,
`kindFilter`, the three dialog states (`addOpen`, `relateOpen`, `editEntity`),
the two window counters, `data`, `error`, `loading`; `reload` is a `useCallback`
reading `/api/world`, the mount effect reads once, and an effect resets the
entity window on `q` / `kindFilter`. The rules and the exact sentences are
§D3's.

### 3.3 `components/v2/knowledge/world-dialogs.tsx` (new, 415 nonblank)

`WorldAddForm`, `WorldRelateForm`, `WorldEditForm` (each its own component and
its own POST), `DialogHead` (icon plate, `DialogTitle`, `DialogDescription`),
and the three dialogs — `WorldAddDialog`, `WorldRelateDialog`, `WorldEditDialog`
— each a Radix `Dialog` with `DialogContent` (`md` / `md` / `lg`) and a
`DialogBody` holding the form. The labels the legacy modal carried are kept
verbatim: "Entity name", the FilterChips "Entity kind" / "Relation from" /
"Relation verb" / "Relation to", "Edit entity aliases", "Attribute key N" /
"Attribute value N" / "Remove attribute N", "add attribute", "Save", and the
empty-attribute hint "none - add a preference or constraint".

### 3.4 the wiring, the legacy page and the gates

- `App.tsx` — 1,003 → 1,011 (+8): the lazy `WorldV2` import (with the comment
  naming the shared dialogs) and the `v2 && active === "world"` branch in the
  V2 dispatch.
- `features/world/components/page.tsx` — 752 → 338 (−414): its `WorldModal`,
  `WorldChipPicker` and local rule copies are gone; it imports `@/lib/world`
  and the three shared dialogs, and keeps its own chrome and its own log panel.
- `features/world/components/World.tsx` — 18 → 16 (−2): barrel re-export.
- `features/world/components/types.ts` — 15 → 0 (−15): deleted.
- `features/world/components/World.test.tsx` — 307 → 402 (+95): the close
  button is `Close`; the relations test resolves endpoints to names and checks
  the shared confirm sentence; the Relate test asserts from/verb/to; a new
  describe, *World legacy page shares the V2 rules (V2-3f-2)*, pins
  `worldRelationCount`'s edge fallback, the kind Segmented filter, the Export
  document, Import + reload, and the entity-forget confirm sentence.
- `ds.v2.test.ts` — 418 → 423 (+5): the world page ledger entry is dropped and
  the `MIGRATED` comment notes V2-3f-2.
- The untouched three (`nav.tsx`, `components/WorldGraph.tsx`,
  `app/api/payloadtypes.ratchet.test.ts`) — 1,658 → 1,658 (0).

### 3.5 The tests

- `lib/world.test.ts` (new, 428 nonblank): **38 tests** across ten describes —
  the constants (1), `kindBreakdown` (2), `entityMatches` / `filterEntities`
  (5), `parseWorldJSON` (10), `worldExportJSON` (1), `worldEntityNames` and
  `worldRelationCount` (2), the sentence and form rules (8), `importWorldText`
  (4, the fixture now carrying two relations), `worldImportSummary` and
  `worldImportTone` (2) and `worldLogOp` (3).
- `v2world.test.tsx` (new, 891 nonblank): **47 tests** across nine describes —
  the entities, relations and counts (6), the breakdown, the kind chips and
  the graph window (4), searching entities (2), forgetting entities and
  relations (4), the shared dialogs (9), Import and Export (6), the operations
  log (8, including the no-load-button row the discovery run asked for), the
  row windows (3) and the wiring (5: legacy page/types/modal gone, legacy
  barrel, the V2 surfaces read `lib/world.ts` and never a feature, `lib/world.ts`
  imports no feature or component, and the App dispatch names the surface and
  keeps `nav.tsx`'s lazy import).
- `features/world/components/World.test.tsx` — 22 → 27 tests (+5, the new
  shared-rules describe); all 27 green.
- The 8-file gate set: `lib/world.test.ts` (38) + `v2world.test.tsx` (47) +
  `World.test.tsx` (27) + `payloadtypes.ratchet.test.ts` (3, unchanged) +
  `viewrows.ratchet.test.ts` (2, unchanged) + `boundaries.test.ts` (2) +
  `ds.v2.test.ts` (10) + `tokens.v2.test.ts` (11, unchanged) = **140 tests**.

## 4. The gates

| gate | result |
|---|---|
| `tsc --noEmit` | exit 0 |
| `knip --reporter json` | `{"issues":[]}` |
| the whole vitest suite | **224 files / 2,751 tests passed** |
| the 8-file gate set (the one every mutation was asked of) | green (8 files / 140 tests) |
| the 14 Go gates (`v2_3e7b_go_gates.ps1`) | 0 findings on every one: gofmt · vet · build · test openapi · staticcheck · structure-md · archcheck · bodydoor · deadcodecheck · depscheck · sdkgen · changelog-lint · docclaimscheck · docsindex |
| `go test -count=1 ./...` | exit 0 |
| gitleaks, frontend (`--no-git`) | `no leaks found` (7.78 MB), exit 0 |
| gitleaks, repo with baseline | `no leaks found` (483.55 MB / 3,087 commits, 2m21s), exit 0 |
| `npm run build` + a second build | 162 files, **0 byte-differing, 0 disappeared** |
| `webui-e2e.ps1` | **134 passed**, `WEBUI-E2E PASS`, exit 0 |

The 8 gates are `lib/world.test.ts` · `v2world.test.tsx` ·
`World.test.tsx` · `payloadtypes.ratchet.test.ts` · `viewrows.ratchet.test.ts` ·
`boundaries.test.ts` · `ds.v2.test.ts` · `tokens.v2.test.ts`.

**The local set is not a subset of what CI runs.** CI runs the whole suite, the
Go gates and the bundle check on Linux; the local set here is a superset of the
files this slice touches, and the whole suite ran too.

## 5. The proof

### 5.1 The mutation table

**243 mutations over 5 files**, asked of the **same 8 gates for every
mutation** — narrowing the set per mutation would let a mutation "pass" by
being run against the wrong tests. Classes are separated because a harness that
cannot tell its own failure from a catch reports a green run over a red tree:
`CAUGHT` (an assertion failed **and** the failing test is the one whose name
carries this rule), `ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND`,
`UNKNOWN`. A crash is never a catch.

| range | file | what it breaks |
|---|---|---|
| m001–m082 | `lib/world.ts` | the constants (the window ±1, kinds, verbs), `kindBreakdown` (blank-kind fold, sort, tie-break), `entityMatches` / `filterEntities` (query gate, case fold, alias list, kind gate, composition, trim), `parseWorldJSON` (wrapper/bare shape, name/kind/aliases/attrs normalisation, id→name resolution, `relations` vs `edges`, blank verb/endpoint skip, the no-valid-entities throw), `worldExportJSON` (version, edges, indent), `worldEntityNames` / `worldRelationCount` (`relation_count` including zero, edge fallback, id-less entity), the sentence and form rules (`worldEmptyMatch`, `worldAliases`, `worldAttrs`, `worldFactCount`, `worldRelateValid`, `worldRelateLabel`), the two forget confirmations (message, title, label, danger), `importWorldText` (endpoints, payloads, both loops, both counters, both skip paths, parse failure), `worldImportSummary` / `worldImportTone` (relation part, plurals, swap, tone) and `worldLogOp` (each field, each type guard) |
| m083–m180 | `components/v2/knowledge/world.tsx` | `LOG_PAGE`, the `/api/world` read, the data/error/loading stores, the retry and Refresh, the mount effect, the window-reset effect, the pager call, the four derived values and their arguments, the counts, Import (file click, toast, reload, failure toast), Export, the Page title/description/actions/icon, the ErrorState title/retry, LoadingState, the counter, Export disabled, Relate disabled, the hidden input's accept, Add/Relate open, `Breakdown` (empty, shade, width, title, legend), the FilterChips gate/label/chips/counts/handler, the graph gate and its id-only entities, the Relations table (gate, heading, caption, endpoint resolution, row key, forget confirm, forget post, toast, reload), the search gate/label/placeholder/query/count, `worldEmptyMatch` arguments, the EmptyState, the entities table (caption, kind, name, weight fallback, id gate, Edit, Forget, confirm, post, toast), `WindowMore` (total gate, remaining, end sentence, next page, labels), the operations log (count, error, loading, empty, nothing-in-pages, caption, four cells, forget — the table itself), the three dialogs' props |
| m181–m222 | `components/v2/knowledge/world-dialogs.tsx` | `WorldAddForm` (kind default, kind chips, name store, trim, Enter, empty guard, submit, endpoint, payload, toast, close, busy, button label/title), `WorldRelateForm` (from/verb/to defaults and handlers, chips, `worldRelateValid`, self-edge, endpoint, payload, toast, close), `WorldEditForm` (prefill aliases and attrs, `setPair`, add/remove pair, fact count, aliases text, attrs text, empty hint, edit endpoint, `worldAliases` / `worldAttrs` payload, save, toast, close, labels), `DialogHead` (both `DialogTitle`s, both `DialogDescription`s, the Edit title template), the `DialogBody` entity gate and the dialog sizes |
| m223–m240 | legacy `features/world/components/page.tsx` | `worldRelationCount`, `worldEntityNames`, the Export document, Import and reload, `kindBreakdown`, the query, `filterEntities`, the kind filter, the endpoint resolution, the relation confirm, the Add dialog open/change/names, the entity confirm, the Edit dialog entity, the empty-match sentence |
| m241–m243 | `App.tsx` | the lazy import path, the default-export mapping, the `active === "world"` dispatch branch |

**240 rows are single-occurrence; three carry `2/1` or `2/2`** — m115 is the
failed-forget toast `"error"` → `"success"` at its first occurrence (the entity
forget; the relation forget has the same line), m218 and m220 are the two
dialog titles at their second occurrence (`nth: 2` — the `DialogTitle`, not the
submit button's `title` tooltip that also carries the same words). The chosen
index travels with the row, because mutating the wrong occurrence would report
a catch for a surface no test looks at.

### 5.2 Runs B and C

**243 mutations, all caught with the expected assertion, run twice, and the two
reports are byte-identical** — SHA-256
`2762BFD2B8851FB6AA63D152BDABAE8AD20299A98F363BE0D0DE3EAC9871503F`, **127,306
bytes each, 0 lines differing of 243**. Both reports carry `CAUGHT=243` and no
other class, and all 243 ids appear exactly once. The reports carry no timing,
so the only thing that may differ between two identical runs is nothing at all.
Run B took 1,707 s and run C 1,702 s.

Run A is the discovery run described in §2 D4 — it is **not** the reported proof
(one row was mislabelled, two rows mutated the wrong occurrence, three rows
were real gaps in the tests). The recorded pair is the fresh B and C on the
final tree, after the corrections and the baseline re-capture.

**The failure mode 7b found is absent here, and it was looked for.** In 7b a
gate was RED for the whole run, so its failure appeared in the `Hits` column of
**every** row. Here the `Hits` column was read across all 243 rows: **721 hit
entries, 107 distinct failing tests, the most frequent appearing in 27 rows,
none in all 243**, and **no row with an empty `Hits` column**. A green verdict
over a set that contains a permanently red gate would have shown up as one test
in every row.

### 5.3 The residue scans

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence, so the **tree** is asked: the five mutated files
compared **byte for byte** against a baseline captured **before** the pair, the
file set under `frontend` compared against the set captured at the same moment,
the 8 gates, and the whole frontend typecheck.

Two scans ran on the reported tree — **after run B** and **after run C** — and
both printed `compared 5 file(s) against the baseline`, `frontend file set: 11
line(s) before, 11 now`, `NO RESIDUE — the tree is the tree the gates were
asked about`, and exited 0. A third ran by hand on the finished tree, after the
documentation edits and before the commit, with the same output.

The eleven lines in the file set (five modified, one deleted, five untracked)
are exactly this slice's, so no file appeared or vanished under the runs.

**The scan was probed, not assumed.** The probe points the same comparison at
three scratch trees under `.temp_files` (the repository is never touched): a
pristine copy exits 0; the same copy carrying mutation m001 (a leftover
`WORLD_ROW_WINDOW = 59`) is rejected **on `src/lib/world.ts`**; and a copy
carrying a mutated world page title (`title="Worlds"`) is rejected **on
`src/components/v2/knowledge/world.tsx`** — `THE SCAN BITES: a pristine tree
passes, a one-line leftover is rejected on the right file`, exit 0.

### 5.4 The bundle

`kernel/webui/dist` is committed and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

**160 → 162 files, 2,969,260 → 2,982,196 bytes (+12,936).** No file vanished;
two appeared. Chunks are paired by **prefix**, because Vite renames a chunk
whose content changed: **159 prefixes, 154 identical in size, 5 changed, 86
paths hash-renamed.**

| prefix | before | after | delta |
|---|---|---|---|
| `assets/world-dialogs.js` *(new)* | 0 | 13,464 | **+13,464** |
| `assets/world.js` *(new)* | 0 | 11,224 | **+11,224** |
| `assets/World.js` | 19,621 | 7,627 | **−11,994** |
| `assets/index.js` | 220,008 | 220,249 | **+241** |
| `assets/index.css` | 138,424 | 138,425 | **+1** |

The two new chunks are the V2 World surface and the shared dialogs module,
emitted as their own lazy chunks; `World.js` (the legacy page's chunk) shrinks
because the modal, the chip picker and the local rules left it for the shared
chunks, and `index.js` / `index.css` are the shell's own entry chunks.

Three prefixes carry more than one chunk and all three are unchanged in total
(`assets/oversight.js` 16,502, `assets/sandbox.js` 13,049, `assets/skills.js`
23,589 — two files each before and after).

The slice's own words resolve in one file and no second one, which is the
measurement that says this bundle is this slice: `World entities matching the
current filter` and `World-model operations, newest first` each appear in
**exactly one** file under `dist/assets` — `world-B9LsV9TK.js` — and
`Relate entities` in **exactly one** — `world-dialogs-WSgslwLl.js`, the two new
lazy chunks.

**The rebuild reproduces the bundle byte for byte**: a second `npm run build`
produced **162 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of
the git object at `HEAD` (`566fcb1b`) and never from a remembered number — a
file that does not exist there counts 0 (which is how the three new production
files and the two new test files report) and a file deleted here counts 0 after.
Two independent implementations — PowerShell with .NET file IO, and Node with
`git show` + `fs` — agree on **every row, all three subtotals and the total**
(14 lines each, normalized: 0 differing).

**Group 1, the 11 files this slice touched: 1,788 → 2,703 production (+915)
and 725 → 2,144 tests (+1,419). Group 2, the three files it did not: 1,658 →
1,658 (0).**

| file | before | after | delta |
|---|---|---|---|
| `lib/world.ts` *(new)* | 0 | 363 | +363 |
| `components/v2/knowledge/world.tsx` *(new)* | 0 | 560 | +560 |
| `components/v2/knowledge/world-dialogs.tsx` *(new)* | 0 | 415 | +415 |
| `App.tsx` | 1,003 | 1,011 | +8 |
| `features/…/page.tsx` | 752 | 338 | **−414** |
| `features/…/World.tsx` | 18 | 16 | −2 |
| `features/…/types.ts` *(deleted)* | 15 | 0 | −15 |
| **group 1, production (7 files)** | **1,788** | **2,703** | **+915** |
| `lib/world.test.ts` *(new)* | 0 | 428 | +428 |
| `src/v2world.test.tsx` *(new)* | 0 | 891 | +891 |
| `features/…/World.test.tsx` | 307 | 402 | +95 |
| `ds.v2.test.ts` | 418 | 423 | +5 |
| **group 1, tests (4 files)** | **725** | **2,144** | **+1,419** |
| `nav.tsx`, `components/WorldGraph.tsx` and `app/api/payloadtypes.ratchet.test.ts` (3 files) | 1,658 | 1,658 | **0** |
| **TOTAL over the 14 measured files** | **4,171** | **6,505** | **+2,334** |

**Split by what it is: production +915, tests +1,419.** Production is the three
new files (363 + 560 + 415 = 1,338), `App.tsx` (+8) against the legacy page
(−414), the barrel (−2) and the deleted types file (−15): 1,338 + 8 − 414 − 2
− 15 = 915. Tests are the two new files (428 + 891 = 1,319), the legacy test
(+95) and `ds.v2.test.ts` (+5): 1,319 + 95 + 5 = 1,419.

**The 14-file window is this slice's own, so its TOTAL is not a trend line
against 3f-1's 17-file window (6,538)** — the two windows do not contain the
same files.

**The three untouched files are a measured zero**, which is what "the legacy
console's lazy imports, the untouchable graph component and the payload ratchet
did not move in this slice" means as a number rather than as a promise.

### 5.6 The e2e gate

`scripts/webui-e2e.ps1` boots the real daemon with the `go:embed`-ded SPA and
drives it in headless Chromium — 24 specs, 134 `test()` calls. **A local
run of the artifact this slice commits: `134 passed` (1.9 m),
`WEBUI-E2E PASS`, exit 0** — on the first attempt. CI, on Linux with its own
retries (`retries: 2` in `playwright.config.ts`), remains the authority for
this gate.

## 6. What did not change

- **The daemon.** No Go file, no route, no schema, no payload: this is a
  frontend move plus three new surfaces.
- **The legacy surface's behaviour.** `page.tsx` keeps its chrome and its own
  operations log panel (including the legacy field names — flagged, §D3); the
  three shared dialogs replace the hand-rolled modal with the same fields,
  labels, payloads and toasts.
- **The legacy test's contract.** `World.test.tsx` is adapted where the modal
  became the shared Radix dialog (close button `Close` instead of
  `Close world modal`); the behaviour it checks is the same, and the new
  shared-rules describe adds five assertions.
- **`nav.tsx`, `components/WorldGraph.tsx` and
  `app/api/payloadtypes.ratchet.test.ts`.** Untouched (measured zero,
  1,658 → 1,658): the legacy console keeps its lazy import, the graph component
  is reused by the V2 surface, and the payload ledger has no world pin to move.
- **The two R2 gates.** `boundaries.test.ts`'s `ALLOWED` is still empty;
  `ds.v2.test.ts`'s legacy-primitive allowance is still the single
  `components/ui/feedback` entry (its world ledger entry is **gone** — the
  modal debt is paid) and the native `<select>` count is still five, World
  carrying none.
- **`tokens.v2.test.ts`.** Untouched and green over the two new surfaces.
- **The wire.** `/api/world`, `/api/world_log`, and the writes
  `/api/world/{add,relate,forget,edit}` keep their parameters, bounds,
  sentences and toasts.
- **No CHANGELOG entry** — V2 slices have none in the current practice.

### Documentation rows corrected here, and why they are in this slice

Four files, each edit asserted to match exactly once (a script that silently
matches nothing reports a documentation update that did not happen), plus the
evidence in the same commit:

| file | what changed |
|---|---|
| `architecture/11-frontend-console.md` | the World surface row gains the V2 surface and what it is; the `world.ts` lib row is added; the `world` feature line names the new files, the barrel, the shared dialogs and the rules. One formatting correction carried here: V2-3f-1's `knowledge.ts` lib row had been glued to the `skills.ts` row (a missing line break in that slice's edit script); both rows now sit on their own lines |
| `architecture/NEXT.md` | the landed V2-3f-2 block (§5's numbers and no others), the shared dialogs, and the next slice |
| `docs/CONSOLE-V2-PLAN.md` | the V2-3f row (V2-3f-2 SHIPPED) and the O12 marker |
| `docs/CONSOLE-IA.md` | the World row says what the V2 surface reads and that the rules live in `lib/world.ts` |

## 7. What comes next

**The rest of V2-3f, in O12's order:**

- **V2-3f-3 Data** (`data`) — the Data Lake collections and records (windowed
  60), insert/update/delete, per-agent attribution filter.
- **V2-3f-4 Artifacts** (`artifacts`) — the artifact gallery and its file
  manager mode.
- **V2-3f-5 Memory** (`memory`) — last, because it is the section's only write
  surface (teach / revise / forget / prune / tidy / clean / promote / supersede
  / bulk_forget) and carries the cursor pager; a wrong slice there mutates
  durable memory.

The open IA question in `nav.tsx` is still open and is not a panel's.
