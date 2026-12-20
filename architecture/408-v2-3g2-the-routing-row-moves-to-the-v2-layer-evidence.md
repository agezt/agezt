# V2-3g-2 — Connect, part two: the Routing (Fallback Chains) row moves to the V2 layer

V2-3g is the **Connect** section. This slice is **V2-3g-2: Routing**
(`chains`) — the named fallback-ladder editor, the second surface of the
section.

This slice moves **Connect › Routing** (`chains`) behind the flag, writes its
**rename and delete dialogs ONCE** as shared Radix dialogs for both shells, and
moves the surface's **rules UP** to `src/lib/chains.ts`.

They arrive as **one legacy view**, the rules module this slice extends, and
the legacy tests:

| legacy file | nonblank | legacy primitives it borrowed | the rules / surfaces it owned |
|---|---|---|---|
| `features/workflows/components/Chains.tsx` | 375 | glass cards, `ErrorText` / `SkeletonList`, the legacy `Button` / `Badge` / `Page` / `EmptyState` / `ModelPicker` / `ModelChip`, the old `useUI()` `prompt()` / `confirm()` pair, a local `ChainUsage` interface and local rule copies | the Fallback Chains page: chains and catalog fetch, sorted chain cards, default badge and toggle, the ladder list with move / remove and health dots, usage badges, dangling notice, add-model picker, save validation and toast, rename / delete asks |
| `lib/chains.ts` | 79 *(existing)* | — | the pure chain reducers this slice extends (R2): `isChainRef`, `chainRef`, `validateChainName`, rename / delete / move / remove |

**The legacy page stays.** `nav.tsx` lazy-imports
`features/workflows/components/Chains` for the legacy console (no `?v2=1`) and
the e2e markers point at it, so the V2 surface is a new file under the flag, not
a deletion — the same call the earlier slices made. What left the legacy page is
its `prompt()` / `confirm()` pair and every local rule copy; its chrome and its
markup stay.

The legacy test (`features/workflows/components/Chains.test.tsx`
114 → 177 nonblank / 9
tests) is updated to open the shared dialogs and is green. The test files this
slice touches are `lib/chains.test.ts` (64 → 322
nonblank / 29 tests), `v2chains.test.tsx` (new, 791
nonblank / 37 tests) and `v2models.test.tsx` (685 →
685, the one dispatch pin the new chains branch made stale).

## 1. What was there

Three facts decided the shape of this slice:

1. **The rules were behind the R2 wall.** `boundaries.test.ts` forbids shared →
   feature (`components/` and `lib/` may not import `features/`, and `ALLOWED`
   is empty). A V2 surface in `components/v2/connect/` therefore could not read
   a single rule the legacy page carried — the usage map normaliser and its
   readers, the dangling list and its sentence, the ordering, the dirty test, the
   free new-chain name, the default toggle, the save validation and its toast
   sentences, the add / duplicate rule, the rename and delete validators and
   copy, the usage labels and titles, the model count and the health verdict and
   its copy. They move UP to `src/lib/chains.ts` and BOTH shells read the one
   copy.
2. **The rename and delete asks lived in the old provider.** The legacy page
   called `useUI()`'s `prompt()` and `confirm()` — the old provider's hand-rolled
   overlay, with no Radix contract of its own. Writing the two asks **once** as
   Radix `Dialog`s on the V2 skin lets both shells open the same copy and
   removes the `prompt()` / `confirm()` pair from the legacy page.
3. **A chain is an ordered ladder with live usage.** The daemon reports who
   still references each chain (`agents`, `tasks`, `default`) and any dangling
   `@name` under `__dangling__`; a chain whose primary (or every model) has no
   keyed provider draws a warning. The V2 surface had to draw all of that on the
   V2 layer without inventing a second copy of the rules.

## 2. The decisions this slice carried

### D1 — the rules move UP; both shells read one copy

`src/lib/chains.ts` (79 → 300 nonblank) now also holds:

- the Routing copy: `CHAINS_TITLE` (`"Fallback Chains"`), `CHAINS_DESCRIPTION`,
  `CHAINS_EMPTY_TITLE` (`"No fallback chains yet"`), `CHAINS_EMPTY_HINT`,
  `CHAINS_EMPTY_CHAIN_HINT`;
- the wire view `ChainUsage` (agents / tasks / default) and `ChainUsageMap`,
  `chainsUsageMap` (a null map becomes an empty one), `chainUsageFor` (one
  chain's record; the `__dangling__` array or a missing entry reads as empty),
  `chainsDangling` (the array, or empty for absent / malformed) and
  `chainsDanglingSentence` (one sentence for one name, one for several);
- `chainNames` (display order, `localeCompare`), `chainsDirty` (the chains or
  the default changed), `newChainName` (`new-chain`, `new-chain-2`, …),
  `chainToggleDefault` (tapping the default clears it, tapping another sets it);
- `chainsSaveProblem` (slug first for every name, then the list of empty chains)
  and `chainsSaveToast` (the success count; an `info` notice listing unknown
  models when the daemon flagged some);
- `chainHasModel`, `chainWithModel` (append only when the id is non-empty and
  new; a duplicate or empty id returns the same map) and
  `chainDuplicateModelToast`;
- `chainRenameError` (the slug rule first, then the collision),
  `chainRenameTitle`, `chainDeleteTitle`, `chainDeleteMessage` (who still
  references the chain — agents, task types, the default — and what those
  references fall through to);
- `chainUsageLabel` (`N agent(s)` / `N task(s)`), `chainAgentsTitle` /
  `chainTasksTitle` and `chainModelCountLabel`;
- `ChainHealth` and the health rules: `chainHealth` (`ok` for no catalog, an
  empty ladder or a runnable primary; `all` when no model has a keyed provider;
  `primary` when the primary cannot run but a later model can),
  `chainHealthWarning`, `chainModelHealthLabel` (`no key` / `unknown` / `null`)
  and `chainModelHealthTitle`.

The legacy page now imports `@/lib/chains` and keeps its own chrome; the V2
surface and its shared dialogs import the same copy.

### D2 — one implementation, two shells: the rename and delete dialogs are shared Radix dialogs

`components/v2/connect/chains-dialogs.tsx` (new, 228 nonblank)
holds the two asks **once**:

- `RenameChainDialog` — controlled `open` / `onOpenChange`, `from`, the current
  `chains` map (the collision check reads it) and `onRename(to)`. The name field
  (`Chain name`) starts on the current name; the target is trimmed; the same
  name closes as a no-op; `chainRenameError`'s verdict is shown inline in a
  `role="alert"` paragraph and the dialog stays open; Enter commits; Cancel
  closes without touching anything.
- `DeleteChainDialog` — controlled `open` / `onOpenChange`, `name`, its `usage`
  record and `onDelete()`. The body is `chainDeleteMessage(name, usage)`; Delete
  is the danger button (busy while committing) and Cancel closes without
  deleting.

**The legacy page opens the same dialogs.** Its `prompt()` / `confirm()` calls
are gone; `Chains.tsx` keeps its own chrome, its legacy glass cards, its
`ErrorText` / `SkeletonList` states and its legacy `ModelPicker` / `ModelChip`,
and it renders the shared dialogs exactly as the V2 surface does.

### D3 — the V2 Routing surface

`components/v2/connect/chains.tsx` (new, 480 nonblank) draws the same
contract on the V2 layer:

- the **`Page`** — icon `Waypoints`, literal title `Fallback Chains` (the
  design-system guard reads literal `<Page title="…">` and matches it to the
  nav label), description from `CHAINS_DESCRIPTION`, width wide, mode scroll.
  Its actions: `New chain` (title *Create a new fallback chain*), `Save` (title
  *Save chains*, enabled only when the draft differs from the saved set and not
  while saving) and the icon `Reload` (`aria-label` / title *Reload*, disabled
  while loading);
- the **dangling-reference notice** — shown above the chains when the daemon's
  usage map names any undefined `@name`, with `chainsDanglingSentence`;
- the **states**: `ErrorState` with a retry that reloads; the shared
  `LoadingState` labelled `Fallback chains` until the set arrives; the shared
  `EmptyState` with `CHAINS_EMPTY_TITLE` / `CHAINS_EMPTY_HINT` and a `Create a
  chain` action;
- **one section per chain** (`aria-label="@name"`), in `chainNames` order:
  heading `@name`, the `default` `Badge` (accent, `Star`) when it is the
  default, `chainModelCountLabel`, the agent / task usage `Badge`s (titled with
  `chainAgentsTitle` / `chainTasksTitle`) and the three actions (star toggle
  with *Use as the default chain* / *Unset as the default chain*, *Rename
  chain*, *Delete chain*);
- the **ladder `Table`** (caption *The ordered fallback ladder for @name*) —
  columns Order, Model, Actions; the primary row carries a `primary` `Badge`
  (`Zap`), the rest a numbered `Badge`; each model row carries a health `Badge`
  (`no key` warn / `unknown` bad, titled with `chainModelHealthTitle`) only
  when it cannot run; the row actions are *Move up* (`i === 0` disabled), *Move
  down* (`i === models.length - 1` disabled) and *Remove*; an empty chain shows
  `CHAINS_EMPTY_CHAIN_HINT` instead of a table;
- the **health warning** when `chainHealthWarning(chainHealth(cat, models))`
  says so (`all` in bad tones, `primary` in warn tones); a failed catalog read
  hides the health badges and warnings rather than failing the page;
- the **add-model row** — the shared V2 `ModelPicker` (`value=""`,
  `allowChains={false}` so the ladder asks for a model id and never a
  chain-of-chains, label `Add a model to @name`, only runnable models offered);
  picking an existing id toasts `chainDuplicateModelToast` as `info` instead of
  doubling it;
- the **shared dialogs** — `RenameChainDialog` keyed by the target and only
  rendered while a target exists (the rename carries the default to the new
  name); `DeleteChainDialog` keyed the same way (a deleted default is cleared);
- **saving** — `chainsSaveProblem` blocks an invalid draft with an `error`
  toast and no request; otherwise `POST /api/chains/set` carries
  `{ chains, default }`, the saved copy follows, `chainsSaveToast` toasts the
  count (or the unknown models as `info`), and a failure toasts the daemon's own
  message as `error`.

Every sentence comes from `lib/chains.ts`. The legacy page keeps the legacy
primitives while the V2 surface draws on the V2 layer (`Badge`s, `Table`s,
`ErrorState` / `LoadingState` / `EmptyState`).

### D4 — the discovery run and the corrections

Run A (167 rows, 862 s) was the discovery run: **163 CAUGHT, 3 ESCAPED**
**(m020, m056, m131) and 1 UNKNOWN (m109)** and no other class. The three
escapes were unpinned edge arms, not wrong rules, and the UNKNOWN was a
mislabeled `own` rather than a miss:

- **m020** replaced `const n = r.chain_count ?? 0;` in `chainsSaveToast` with
  `?? 1`. The wire type always carries a number and the lib test's
  `chain_count: 0` is not nullish, so the `?? 0` arm never ran. The test now
  pins the absent count (*"an absent count still reads as 0"*, passed as
  `undefined`), and the row is **CAUGHT by *"builds the save toast: a count on
  success, the unknown models as info"***.
- **m056** replaced `setChains(r.chains ?? {});` in the V2 surface with a
  fallback map carrying one chain. The empty-state test mocked `chains: {}` (a
  non-nullish value), so `?? {}` was dead in the test. The daemon's chain map is
  nullable (`ChainsGetResponse.chains: … | null`); the test now mocks it as
  `chains: null`, and the row is **CAUGHT by *"shows the empty state and
  creates the first chain from it"***.
- **m131** replaced `aria-label="Chain name"` with `"Name"` on the rename
  field. `getByLabelText` matched the `<label for>` association, so the input's
  accessible name (where `aria-label` wins) was not asserted. The Enter/Cancel
  test now also asks for the textbox **by role and name** (`Chain name`), and
  the row is **CAUGHT by *"commits on Enter and closes on Cancel without
  changing anything"***.
- **m109** (`{models.length > 0 ? (` → `> 1`) was caught, just not by the test
  its `own` named: the mutation breaks a one-model chain, so the duplicate-model
  test (which renders a one-model chain) and the remove test fail while the
  two-model table test still passes. The `own` string now names **"refuses a
  duplicate model with an info toast"**, and the row is **CAUGHT**.

The four rows were probed together (`-Ids m020,m056,m109,m131`, report
`v2_3g2_report_probe.tsv`): **4 CAUGHT of 4**, exit 0, 18 s. The product source
did not change — only `lib/chains.test.ts` and `v2chains.test.tsx` (plus the
`own` string in the generator). The generator re-ran (167 mutations, no NOT
FOUND, no MULTI; the dry run applied 167 of 167), the baseline was re-captured
on the final source tree (5 files, the same 10-line frontend file set), the
residue-scan probe passed, and the fresh pair B and C ran on the tree carrying
the final mutated files — §5.2.

## 3. What this slice built

### 3.1 `lib/chains.ts` (79 → 300 nonblank)

A pure module: no React, no fetch, no render. The routing copy, the usage
readers, the ordering and derived rules, the save validation and toasts, the
add / duplicate and rename / delete rules, the labels and the health verdict —
§D1. Read by BOTH the V2 surface, the shared dialogs and the legacy page.

### 3.2 `components/v2/connect/chains.tsx` (new, 480 nonblank)

`ChainsV2` and `ChainCard` — §D3.

### 3.3 `components/v2/connect/chains-dialogs.tsx` (new, 228 nonblank)

`RenameChainDialog` and `DeleteChainDialog` — §D2.

### 3.4 the wiring, the legacy page and the gates

- `App.tsx` — 1,055 → 1,065 (+10): the lazy
  `ChainsV2` import and the `v2 && active === "chains"` branch of
  `v2ConnectView` beside Models & Keys.
- `features/workflows/components/Chains.tsx` — 375 →
  372 (−3): the local `ChainUsage` interface and every
  local rule copy are gone; it imports `@/lib/chains` and opens the shared
  dialogs, keeps its own chrome, its legacy primitives and its own markup.
- `ds.v2.test.ts` — 434 → 436 (+2): the
  `MIGRATED` note records that `components/v2/connect/` already covers the V2
  Routing surface; no ledger entry is added (the gates hold no
  `components/v2/connect/chains.tsx` entry).
- `v2models.test.tsx` — 685 → 685
  (0): its App-dispatch pin changes from `… : null;` to `… :`
  because the Connect dispatch now continues into the chains branch (the same
  shape the other V2 dispatch tests already used); no test was added or removed.
- The untouched five (`components/v2/connect/models.tsx`,
  `components/ui/v2/dialog.tsx`, `lib/models.ts`,
  `components/v2/model-picker.tsx`, `nav.tsx`) — carried as a measured zero in
  §5.5.

### 3.5 The tests

- `lib/chains.test.ts` (322 nonblank): **29 tests** across eight describes —
  the eight pre-existing tests (`chain references` 2, `validateChainName` 1,
  `list ops` 2, `map ops` 3) plus **21 new tests** across four describes:
  `Routing copy` (1: the five page / empty-state sentences), `usage` (5: the
  null map normaliser, one chain's usage and the dangling list, the dangling
  names with absent / malformed, the one / several sentence, the usage labels
  and hover titles), `the editor's derived rules` (10: sort, dirty, free new
  name, default toggle, draft validation, the save toast, the add / duplicate
  rule, the rename validation, the delete question, the model count) and
  `chain health` (5: ok cases, primary-bad, all-bad, the warning, the badge
  labels and titles).
- `v2chains.test.tsx` (new, 791 nonblank): **37 tests** across seven describes —
  the page and the sections (11: heading, description, sorted sections,
  default badge, counts, usage badges and titles, dangling notice / no
  notice, the ladder table with health badges, the empty-chain warning, the
  health verdicts, loading, error + retry, the empty state and its first
  chain, the failed-catalog read, reload), editing the draft (7: add /
  duplicate / Save gate / move / remove / default toggle / the shared picker),
  saving (5: payload + count toast + clean state, singular, unknown models,
  the empty-chain block, the failed save), the shared rename dialog (3: inline
  slug and collision, Enter + Cancel, the same-name no-op), the shared delete
  dialog (3: referrers, delete + default clear + payload, the plain sentence),
  the dialogs on their own (2) and the wiring / one-copy tests (6: App
  dispatch, the lib helpers, the surface imports, the one dialog pair + the
  legacy page's shared calls and no prompt/confirm, the legacy page's rule
  reads, the `ds.v2` entry).
- `features/workflows/components/Chains.test.tsx` (177 nonblank): **9 tests** —
  the seven pre-existing view tests (with the stale `default_chain` fixture
  field corrected to `default`) plus the two shared-dialog tests; the rename
  test now drives the shared dialog and asserts the default follows the new
  name in the next save's payload, and the delete test asserts the cleared
  default in the payload.
- `v2models.test.tsx` (685 nonblank): **33 tests**, no test added or removed —
  its App-dispatch pin became `… :` (was `… : null;`) because the Connect
  dispatch now continues into the chains branch, the shape the other V2
  dispatch tests already use.
- The 10-file gate set: `lib/chains.test.ts` (29) +
  `features/workflows/components/Chains.test.tsx` (9) + `v2chains.test.tsx`
  (37) + `payloadtypes.ratchet.test.ts` (3) + `viewrows.ratchet.test.ts` (2) +
  `requestrows.ratchet.test.ts` (2) + `viewtypes.ratchet.test.ts` (1) +
  `boundaries.test.ts` (2) + `ds.v2.test.ts` (10) + `tokens.v2.test.ts` (11) =
  **106 tests**.

## 4. The gates

| gate | result |
|---|---|
| `tsc --noEmit` | exit 0 |
| `knip --reporter json` | `{"issues":[]}` |
| the whole vitest suite | **231 files / 3,128 tests passed** |
| the 10-file gate set (the one every mutation was asked of) | green (10 files / 106 tests) |
| the 14 Go gates (`v2_3e7b_go_gates.ps1`) | 0 findings on every one: gofmt · vet · build · test openapi · staticcheck · structure-md · archcheck · bodydoor · deadcodecheck · depscheck · sdkgen · changelog-lint · docclaimscheck · docsindex |
| `go test -count=1 ./...` | exit 0 |
| gitleaks, frontend (`--no-git`) | `no leaks found` (8.25 MB), exit 0 |
| gitleaks, repo with baseline | `no leaks found` (491.31 MB in 54.9s), exit 0 |
| `npm run build` + a second build | 172 files, 0 byte-differing on rebuild |
| `webui-e2e.ps1` | **134 passed**, `WEBUI-E2E PASS`, exit 0 |

The 10 gates are `lib/chains.test.ts` · `Chains.test.tsx` ·
`v2chains.test.tsx` · `payloadtypes.ratchet.test.ts` ·
`viewrows.ratchet.test.ts` · `requestrows.ratchet.test.ts` ·
`viewtypes.ratchet.test.ts` · `boundaries.test.ts` · `ds.v2.test.ts` ·
`tokens.v2.test.ts`.

**The local set is not a subset of what CI runs.** CI runs the whole suite, the
Go gates and the bundle check on Linux; the local set here is a superset of the
files this slice touches, and the whole suite ran too.

## 5. The proof

### 5.1 The mutation table

**167 mutations over 5 files**, asked of the **same 10 gates for every
mutation** — narrowing the set per mutation would let a mutation "pass" by
being run against the wrong tests. Classes are separated because a harness that
cannot tell its own failure from a catch reports a green run over a red tree:
`CAUGHT` (an assertion failed **and** the failing test is the one whose name
carries this rule), `ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND`,
`UNKNOWN`. A crash is never a catch.

| range | file | what it breaks |
|---|---|---|
| m001–m054 | `lib/chains.ts` | the five copy constants; `chainsUsageMap` (null / undefined → empty; the raw map returned as is); `chainUsageFor` (the record, the `__dangling__` array, a missing entry); `chainsDangling` (the array; absent / malformed → empty); `chainsDanglingSentence` (one vs several, the create sentence); `chainNames` (order); `chainsDirty` (chains and default); `newChainName` (the free-name loop); `chainToggleDefault` (set and clear); `chainsSaveProblem` (the name loop with its prefix, the empty-chain list); `chainsSaveToast` (the count default, the singular, the info kind); `chainHasModel` / `chainWithModel` (the membership, the no-op copy, the empty id, the append order) and the duplicate toast; `chainRenameError` (slug first, the collision) and the title; `chainDeleteTitle` / `chainDeleteMessage` (the default ref, the task label, the join, the plain sentence); the usage labels and hover titles; the model count; `chainHealth` (the catalog / empty gate, all-bad, primary), `chainHealthWarning` (both branches), the health labels and titles |
| m055–m124 | `components/v2/connect/chains.tsx` | the chains / catalog fetch and every loaded state (chains, saved, def, saved def, usage, loaded, error); the sorted names; the dirty memo; New chain / the empty-state Create action and the free name; the duplicate toast and its kind; the save block, payload, endpoint, saved copies and toast; the failure toast; the page title and description; Save disabled / its handler, Reload and its titles; the dangling notice gate and sentence; Error / Loading / Empty states and their copies; each section's default badge, default toggle, rename / delete targets, default follow on rename and clear on delete, usage badges and their titles, heading and region label, model count; the ladder table (caption, primary badge, health status, move bounds and handlers, remove handler, add handler, `allowChains`, picker label, empty-chain hint, health warning gate, the health verdict) |
| m125–m137 | `components/v2/connect/chains-dialogs.tsx` | the rename trim, the same-name no-op, `chainRenameError` input, the inline error returns (stays open), `onRename(to)`, Enter, the field label, Cancel and the submit control, the title; the delete commit calling `onDelete` before closing, the usage-driven message and the title |
| m138–m163 | legacy `features/workflows/components/Chains.tsx` | the fetch and every loaded state; the new-chain action and the empty-state button; Save disabled / its handler, Reload; the saved copy after a save; the posted default; the default following a rename and clearing on delete; the rename / delete target state; the move bounds, the remove handler; the usage titles; `ErrorText`; the default toggle title; the delete usage prop |
| m164–m167 | `App.tsx` | the lazy import path, the default-export mapping, the `active === "chains"` dispatch branch and its render guard (the wiring test scans the source) |

**Every literal in the table occurs once; no `nth` was needed, and the generator reported no MULTI.** The dry run applied **167 of 167** and the
generator reported no NOT FOUND, no MULTI and no BAD-COMMAND.

### 5.2 Runs B and C

**167 mutations, all caught with the expected assertion, run twice, and
the two reports are byte-identical** — SHA-256 `C69E2E62CC73D1BE8B944C26BB161C3D605D6A7E681114863B8C33739E9BEAB5`, **75,544
bytes each, 0 lines differing of 167**. Both reports carry
`CAUGHT=167` and no other class, and all 167 ids appear exactly
once. The reports carry no timing, so the only thing that may differ between
two identical runs is nothing at all. Run B took 857 s and run C
864 s.

Run A is the discovery run described in §2 D4 — it is **not** the reported
proof. The recorded pair is the fresh B and C on the tree carrying the final
mutated files, after the row corrections and the baseline re-capture.

**The failure mode 7b found is absent here, and it was looked for.** In 7b a
gate was RED for the whole run, so its failure appeared in the `Hits` column of
**every** row. Here the `Hits` column was read across all 167 rows:
**464 hit entries, 65 distinct failing tests, the
most frequent appearing in 22 rows, none in all 167**, and **no
row with an empty `Hits` column**. A green verdict over a set that contains a
permanently red gate would have shown up as one test in every row.

### 5.3 The residue scans

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence, so the **tree** is asked: the five mutated files
compared **byte for byte** against a baseline captured **before** the pair, the
file set under `frontend` compared against the set captured at the same moment,
the 10 gates, and the whole frontend typecheck.

Two scans ran on the tree the mutations were recorded on — **after run B** and
**after run C** — and both printed `compared 5 file(s) against the baseline`,
`frontend file set: 10 line(s) before, 10 now`, `NO RESIDUE — the tree is the
tree the gates were asked about`, and exited 0. A third scan was run by hand
after the documentation edits (which touch no frontend file) and printed the
same three lines, exit 0.

The 10 lines in the file set are exactly this slice's, so no file appeared or
vanished under the runs.

**The scan was probed, not assumed.** The probe points the same comparison at
three scratch trees under `.temp_files` (the repository is never touched): a
pristine copy exits 0; the same copy carrying mutation m001 (a leftover
`return (raw ?? { __x: 1 }) as ChainUsageMap;` in `lib/chains.ts`) is rejected
**on `src/lib/chains.ts`**; and a copy carrying a mutated page title
(`title="Models"` in `chains.tsx`) is rejected **on
`src/components/v2/connect/chains.tsx`** — `THE SCAN BITES: a pristine tree
passes, a one-line leftover is rejected on the right file`, exit 0.

### 5.4 The bundle

`kernel/webui/dist` is committed and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

**170 → 172 files, 3,038,225 → 3,050,401 bytes (+12,176).** chunks are paired by **prefix**, because Vite renames a chunk whose content changed: **167 prefixes, 161 identical in size, 6 changed, 101 paths hash-renamed.**

| prefix | before | after | delta |
|---|---|---|---|
| `assets/chains.js` | 754 | 11,606 | **+10,852** |
| `assets/chains-dialogs.js` *(new)* | 0 | 3,173 | **+3,173** |
| `assets/Chains.js` | 9,413 | 7,233 | **−2,180** |
| `assets/index.js` | 226,030 | 226,269 | **+239** |
| `assets/index.css` | 139,045 | 139,136 | **+91** |
| `assets/AgentDetail.js` | 141,089 | 141,090 | **+1** |

One new prefix appeared — `chains-dialogs.js`, 3,173 bytes, the shared chunk that
carries the rename/delete dialogs (BOTH shells import it) — and none vanished.
The pre-existing shared `chains` prefix (the lib rules read by the legacy page,
`ModelPicker` and the V2 surface) now carries **two** chunks: the shared lib
chunk (`chains-CKkIyp7f.js`, 4,032 bytes, grown from 754 because the moved rules
and sentences live in it) and the V2 surface's own lazy chunk
(`chains-BpxCCNVE.js`, 7,574 bytes), 754 → 11,606 (+10,852). The legacy
`Chains.js` chunk shrinks from 9,413 to 7,233 (−2,180) because its local rule
copies and `prompt()`/`confirm()` pair left it for the shared lib and shared
dialogs. The shell's entry chunks move a little (`index.js` +239, `index.css`
+91) and `AgentDetail.js` +1; the remaining 161 prefixes are identical in size.

Five prefixes carry more than one chunk before or after: `assets/chains.js`
(1 file → 2) 754 → 11,606 (+10,852), plus the four unchanged collisions
`assets/models.js` (2 → 2) 10,568, `assets/oversight.js` (2 → 2) 16,467,
`assets/sandbox.js` (2 → 2) 13,014 and `assets/skills.js` (2 → 2) 23,589.

The slice's own words resolve in one file each, which is the measurement that
says this bundle is this slice: `The ordered fallback ladder for` appears in
**exactly one** file under `dist/assets` — `chains-BpxCCNVE.js`, the V2
surface's chunk; `No fallback chains yet` and `Only the chain's own name changes`
each appear in **exactly one** — `chains-CKkIyp7f.js` (the shared lib rules) and
`chains-dialogs-BATu7KWb.js` (the new shared dialog chunk).

**The rebuild reproduces the bundle byte for byte**: a second `npm run build`
produced **172 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of
the git object at `HEAD` (`56273b3a`) and never from a remembered number — a
file that does not exist there counts 0 (which is how the two new production
files and the new test file report). Two independent implementations —
PowerShell with .NET file IO, and Node with `git show` + `fs` — agree on
**every row, all three subtotals and the total** (19 lines each, normalized:
0 differing).

**Group 1, the 10 files this slice touched: 1,509 → 2,445 production (+936)
and 1,297 → 2,411 tests (+1,114). Group 2, the 5 files it did not: 2,061 →
2,061 (0).**

| file | before | after | delta |
|---|---|---|---|
| `lib/chains.ts` | 79 | 300 | +221 |
| `components/v2/connect/chains.tsx` *(new)* | 0 | 480 | +480 |
| `components/v2/connect/chains-dialogs.tsx` *(new)* | 0 | 228 | +228 |
| `features/…/Chains.tsx` | 375 | 372 | **−3** |
| `App.tsx` | 1,055 | 1,065 | +10 |
| **group 1, production (5 files)** | **1,509** | **2,445** | **+936** |
| `lib/chains.test.ts` | 64 | 322 | +258 |
| `src/v2chains.test.tsx` *(new)* | 0 | 791 | +791 |
| `features/…/Chains.test.tsx` | 114 | 177 | +63 |
| `ds.v2.test.ts` | 434 | 436 | +2 |
| `v2models.test.tsx` | 685 | 685 | +0 |
| **group 1, tests (5 files)** | **1,297** | **2,411** | **+1,114** |
| `components/v2/connect/models.tsx`, `components/ui/v2/dialog.tsx`, `lib/models.ts`, `components/v2/model-picker.tsx`, `nav.tsx` (5 files) | 2,061 | 2,061 | **0** |
| **TOTAL over the 15 measured files** | **4,867** | **6,917** | **+2,050** |

**Split by what it is: production +936, tests +1,114.** Production is the
two new files (480 + 228 = 708),
the moved lib rules (221), `App.tsx` (+10) against
the legacy page (−3):
480 + 228 + 221 + 10 − 3 = 936. Tests are
the new surface test (791), the lib test's expansion (+258),
the legacy test's shared-dialog rewrite (+63),
the `ds.v2` note (+2) and the `v2models` dispatch pin (0):
791 + 258 + 63 + 2 + 0 = 1114.

**The 15-file window is this slice's own, so its TOTAL is not a trend line
against 3g-1's 14-file window (6,178)** — the two windows do not contain the
same files.

**The five untouched files are a measured zero**, which is what "Models & Keys,
the shared dialog, the model lib, the shared picker and the legacy console's
lazy import did not move in this slice" means as a number rather than as a
promise.

### 5.6 The e2e gate

`scripts/webui-e2e.ps1` boots the real daemon with the `go:embed`-ded SPA and
drives it in headless Chromium.

**Local run on the final tree: `134 passed` (1.9m), `WEBUI-E2E PASS`, exit 0.** No custom e2e spec was added in this slice (the recent V2 slices added none); the existing Playwright suite runs green against the bundle built from this tree. CI, on Linux with its own retries (`retries: 2` in `playwright.config.ts`), remains the authority for this gate.

## 6. What did not change

- **The daemon.** No Go file, no route, no schema, no payload: this is a
  frontend move plus one new surface and one shared V2 dialog file.
- **The legacy surface's behaviour.** `Chains.tsx` keeps its chrome, its markup
  and its legacy primitives; the shared dialogs replace the `prompt()` /
  `confirm()` pair with the same rename and delete outcomes, plus an inline
  verdict instead of a silent refusal (D2), and the shared rules are the same
  rules the page always carried.
- **The legacy test's coverage.** `Chains.test.tsx` stays green; its rename and
  delete tests now drive the shared dialogs and assert that the default follows
  a rename and is cleared by a deletion in the payload Save sends.
- **`nav.tsx`.** Untouched (measured zero, with the legacy barrel's neighbours):
  the legacy console keeps its lazy import of the workflows feature.
- **The R2 gates.** `boundaries.test.ts`'s `ALLOWED` is still empty;
  `ds.v2.test.ts` keeps `components/v2/connect/` in `MIGRATED` and adds no
  ledger entry for the Routing surface; its legacy-primitive allowance is still
  the single `components/ui/feedback` entry, and the native `<select>` count is
  still five.
- **`tokens.v2.test.ts`.** Untouched and green over the new surface.
- **The wire.** `/api/chains`, `/api/chains/set` and `/api/catalog` keep their
  parameters, bounds, sentences and toasts.
- **No CHANGELOG entry** — V2 slices have none in the current practice.

### Documentation rows corrected here, and why they are in this slice

Four files, each edit asserted to match exactly once (a script that silently
matches nothing reports a documentation update that did not happen), plus the
evidence in the same commit:

| file | what changed |
|---|---|
| `architecture/11-frontend-console.md` | the Connect › Routing row gains the V2 surface and what it is; the `chains.ts` lib row names the moved rules; the workflows feature line names the legacy view, the shared dialogs and the V2 surface |
| `architecture/NEXT.md` | the landed V2-3g-2 block (§5's numbers and no others), the shared dialogs, and the next slice |
| `docs/CONSOLE-V2-PLAN.md` | the V2-3g row (V2-3g-2 SHIPPED) |
| `docs/CONSOLE-IA.md` | the Connect › Routing row says what the V2 Routing surface is and where the rules live |

## 7. What comes next

**Connect is open.** The remaining Connect surfaces — Channels and Integrations
— move to the V2 layer in that order.

**The next slice is V2-3g-3 — Connect › Channels** (`channels`), the next
surface in the section.

**V2-4 (the cut)** — removing the legacy console — still needs an explicit
decision before it happens.

The open IA question in `nav.tsx` is still open and is not a panel's.
