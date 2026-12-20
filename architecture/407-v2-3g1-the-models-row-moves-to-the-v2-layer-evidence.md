# V2-3g-1 — Connect, part one: the Models & Keys row moves to the V2 layer

V2-3g is the **Connect** section. This slice is **V2-3g-1: Models & Keys**
(`models`) — the first surface of the section, and the one where provider API
keys live.

This slice moves **Connect › Providers & Models** (`models`) behind the flag,
writes its **Add key dialog ONCE** as a shared Radix dialog for both shells,
and moves the surface's **rules UP** to `src/lib/models.ts`.

They arrive as **three legacy files**, the rules module this slice extends, and
the legacy tests:

| legacy file | nonblank | legacy primitives it borrowed | the rules / surfaces it owned |
|---|---|---|---|
| `features/models/components/page.tsx` | 420 | a hand-rolled `role="dialog"` `ModelsModal`, a hand-styled table, glass cards, `Bind` search hints, native `<select>`s, `ErrorText` / `SkeletonList`, a local `providerKeyEnv` / `syncedMs` / `fmtContext` / `fmtCost` copy | the Models & Keys page: catalog fetch and sync, the census line, provider rows, the keyring read and its add / activate / remove writes, the OAuth card |
| `features/models/components/Models.tsx` | 8 | a shim re-exporting `Models` and the types from `page.tsx` | — |
| `lib/models.ts` | 136 *(existing)* | — | the catalog flatten / filter / group helpers this slice extends (R2) |

**The legacy page stays.** `nav.tsx` lazy-imports
`features/models/components/Models` for the legacy console (no `?v2=1`) and the
e2e markers point at it, so the V2 surface is a new file under the flag, not a
deletion — the same call the Knowledge slices made. What left the legacy page
is its hand-rolled modal and every local rule copy; its chrome and its markup
stay.

The legacy test (`features/models/components/Models.test.tsx` 210
nonblank / 10 tests) is **untouched** and all green: the barrel
keeps every export it had. The test files this slice touches are
`lib/models.test.ts` (430 / 48 tests),
`v2models.test.tsx` (685 / 33 tests) and
`components/ui/v2/dialog.test.tsx` (221 / 6 tests) — the last one
for the Escape race the e2e gate exposed (§2 D5).

## 1. What was there

Two facts decided the shape of this slice:

1. **The rules were behind the R2 wall.** `boundaries.test.ts` forbids shared →
   feature (`components/` and `lib/` may not import `features/`, and `ALLOWED`
   is empty). A V2 surface in `components/v2/connect/` therefore could not read
   a single rule the legacy page carried — the key-env pick, the sync
   timestamp parser, the context and price labels, the keyed-first provider
   sort, the provider model count, the total count, the census sentence, the
   search filter, the empty copy, the sync toasts, the add-key dialog title and
   payload builder, and the `Provider` / `ModelsCatalog` wire views. They move
   UP to `src/lib/models.ts` and BOTH shells read the one copy.
2. **The add-key form lived in a hand-rolled modal.** `ModelsModal` sat inside
   `page.tsx` (`role="dialog"`, its own Escape listener, its own overlay and
   close button) wrapping the label / value / make-active fields. That modal was
   one debt `src/ds.v2.test.ts` still carried for
   `features/models/components/page.tsx` (the hand-rolled-dialog ledger). Writing
   the form **once** as a Radix `Dialog` on the V2 skin lets both shells open the
   same copy, deletes the legacy modal, and pays the ledger entry in the same
   slice.

## 2. The decisions this slice carried

### D1 — the rules move UP; both shells read one copy

`src/lib/models.ts` (136 → 303 nonblank) now also holds:

- the wire views `Provider` and `ModelsCatalog` (both narrowed from the
  generated catalogue, so a rename is a compile error), and the non-exported
  `CatalogModel` row type;
- `MODELS_TITLE` (`"Models & Keys"`),
  `MODELS_DESCRIPTION_UNSYNCED` (`"Every provider and model the daemon knows,
  synced from models.dev"`);
- `modelsProviderKeyEnv` — the first `*_API_KEY` / `*_KEY` / `*_TOKEN` env on
  the provider row, else its first env, else `null`;
- `modelsSyncedMs` — RFC3339 to millis, `null` for an absent, unparseable or Go
  zero time (`year <= 1`);
- `modelsContextLabel` — `64k`, `1M`-style page labels, `—` for none (beside
  the picker's `fmtContext`);
- `modelsCostLabel` — `$0.27` / `—` for none or zero;
- `modelsSortProviders` — keyed first, then name (or id), on a copy;
- `modelsProviderCount` / `modelsProviderCountLabel` — loaded models first, then
  `model_count`, and `1 model` / `N models`;
- `modelsTotalCount` — `model_count ?? models?.length ?? 0` per provider;
- `modelsCensus` — the page subtitle sentence (`N providers · N models ·
  synced … from models.dev`, or `never synced from models.dev`), with the
  locale-grouped model count;
- `modelsFilterProviders` — blank returns the list itself; otherwise a provider
  is kept whole when its id or name matches, and a non-matching provider keeps
  only the models whose id or name matches (a copy, never a mutation);
- `modelsEmptyCopy` — the two empty sentences (`No models match` /
  `No providers in the catalog`);
- the sync toasts (`modelsSyncedToast`, `modelsSyncFailedToast`);
- `modelsAddKeyTitle` (`Add ${env} key`) and `modelsAddKeyPayload`
  (trim label and value, blank → `null`, carry `active`).

The legacy page now imports `@/lib/models` and keeps its own chrome; the V2
surface and its shared dialog import the same copy.

### D2 — one implementation, two shells: the Add key dialog is a shared Radix dialog

`components/v2/connect/models-dialogs.tsx` (new, 186 nonblank)
holds the form **once**:

- `AddKeyDialog` — controlled `open` / `onOpenChange`, `env`, `busy`, and an
  `onSubmit(payload)` returning `true`/`false` (or a promise of it);
- a header plate with `KeyRound`, the title from `modelsAddKeyTitle(env)` and
  the description *"Values are write-only — only the last four characters are
  kept for display."*;
- the env chip, the `Label` field (`New key label`), the `Key value` field
  (`New key value`, password by default with a reveal toggle, Enter commits), a
  `Checkbox` for *make active*, and the footer `Cancel` plus `Save new key`;
- the payload comes from `modelsAddKeyPayload`; the dialog closes and resets
  only when `onSubmit` resolves `true`, and stays open with its fields intact
  when it resolves `false`.

**The legacy page opens the same dialog.** Its hand-rolled `ModelsModal` is
deleted; `page.tsx` keeps its own chrome, its legacy glass cards, native
table/selects and its `ErrorText` / `SkeletonList` states, and it renders the
shared `AddKeyDialog` exactly as the V2 surface does. The `ds.v2.test.ts` ledger
entry for the models page went with the modal.

### D3 — the V2 models surface

`components/v2/connect/models.tsx` (new, 422 nonblank) draws the same
contract on the V2 layer:

- the **`Page`** — icon `Layers`, title from `MODELS_TITLE`, description from
  `modelsCensus` (or `MODELS_DESCRIPTION_UNSYNCED`), width wide, mode scroll.
  Its actions: the search input (`aria-label="Search models"`, placeholder
  `Search models…`), `Sync` (icon `DownloadCloud` / `RefreshCw`, title
  *Pull the latest models from models.dev*, spinning while busy) and the icon
  `Reload` (`aria-label="Reload"`, disabled while loading);
- the **shared `ChatGPTSignInCard`** above the table, reloading on change;
- the **states**: `ErrorState` with a retry that reloads; the shared
  `LoadingState` labelled `Models` until the catalog arrives; the shared
  `EmptyState` with the copy from `modelsEmptyCopy(query)`;
- the **catalog `Table`** (caption *The providers and models the catalog knows*)
  — columns Provider, Key, Models; one row per provider, keyed providers first:
  a toggle button with `aria-expanded`, the provider name, the id in mono, a
  `Badge` (`KeyRound` *keyed* / *no key*), and `modelsProviderCountLabel`;
- the **expanded row** — a full-width cell holding the keyring when the provider
  has an env (`KeyManager`) and a nested model `Table` (caption *The models
  {name} serves in the catalog*) with columns Model, Context, In $/M, Out $/M,
  Caps; context and prices through the lib labels, `Badge` *tools* (`Zap`) and
  *reason* (`Brain`);
- the **keyring** — `API keys` heading with the env in a code chip; `Loading…`
  while the keys are in flight; *No keys saved in the local keyring.* plus
  `Add key` when empty; the shared `KeyListItem` list plus `Add key` when
  populated; add / activate / remove through the shared `useApiKeySubmit` hook,
  reloading the surface on change;
- the **shared `AddKeyDialog`**, opened from either `Add key` button;
- the **search** — `modelsFilterProviders` narrows the table, a non-blank query
  forces matching providers open, and the no-match `EmptyState` names the
  unmatched query.

Every sentence comes from `lib/models.ts`. The legacy page keeps the legacy
primitives while the V2 surface draws on the V2 layer (`Badge`s, `Table`s,
`ErrorState` / `LoadingState` / `EmptyState`).

### D4 — the discovery run and the corrections

Run A (126 rows, 709 s) was the discovery run: **125 CAUGHT, 1 ESCAPED
(m029)** and no other class. The row was wrong in the table definition, not
in the product code or the test: the trim mutation replaced
`const q = query.trim().toLowerCase();` in `modelsFilterProviders` with
`.trim().toLowerCase().slice(1)`. Because matching is a substring `includes`,
dropping the first character of a query that already matched still matched
(`gpt` → `pt` still matches `gpt-4o`), so no assertion could fail. The row
now uses `.trimStart()`, which leaves the trailing spaces of `"  gpt  "` in
the needle, so the rule's own test (*"trims the query before matching"*) fails
on a clean assertion. Probed alone: **CAUGHT by
*"modelsFilterProviders trims the query before matching"***, exit 0 (1/1
CAUGHT). A residue scan after the probe confirms the tree is byte-identical
(5 files compared, 9-line file set unchanged). The generator was re-run (no
NOT FOUND, no MULTI, 126/126 APPLIED in the dry run); source and tests did
not change, the baseline stayed fresh, and the fresh pair B and C ran on the
tree carrying the final mutated files — §5.2 (the shared-dialog fix of D5
landed later and touched none of those five).

### D5 — the Escape race the e2e gate exposed (`dialog.tsx`)

The slice's own bundle failed one e2e spec twice in a row on the local machine:
`v2-council.spec.ts:231` — Escape did not close the model picker opened from
the Council seat editor (received `1`, waited 10 s). The same spec passed on the
base bundle (`74723be7`, 134/134) and a throwaway spec that pressed Escape
immediately after the picker appeared closed it two times out of five — timing,
not a rule.

The cause is a latent race in `components/ui/v2/dialog.tsx`'s Escape guard.
Radix joins a new layer to its stack in a passive effect and only then attaches
the layer's Escape listener, so for a moment the only listener on the document
is the layer BELOW. That lower panel saw a newer `[role="dialog"]` in the
document, called `event.preventDefault()` to refuse the dismissal — and the
prevented key never reached the panel on top once its listener arrived. The
guard had stopped the editor from closing, but it swallowed the Escape entirely
when it ran in that window.

`Dialog` now wraps Radix's root only to publish its `onOpenChange` through a
context; `DialogContent` answers Escape itself from a **window-capture**
listener attached in a **layout effect** (commit-time, before any input can be
delivered; the window phase precedes Radix's document listeners, so a stale
layer below cannot veto the panel above), closes **only** the panel that
`isTopmostModal` names, and still runs the panel's own `onEscapeKeyDown` (a
`preventDefault` there keeps the dialog open). Radix's per-layer Escape
handler is stubbed to `preventDefault()` so it can never dismiss on its own.
The public API and every call site are unchanged.

Two cases are pinned in `dialog.test.tsx`. The stale-stack test was rewritten
to assert the full outcome — the picker closes AND the editor stays open,
`data-state="open"`; against the old `dialog.tsx` it fails exactly on the
picker staying open (1 failed / 5 passed of 6), and with the fix all 6 pass. The
second test is new: a CLOSED dialog mounted beside an open one must not swallow
Escape. The first version of this fix registered its listener from every
mounted `DialogContent` (the component runs even while its Radix Portal is
empty, and `isTopmostModal(null)` answered true), so closed dialogs called
`preventDefault()` on every Escape on the page; the e2e run of that version
failed fifteen Escape specs (a Popover among them). The listener now returns
unless its own panel is mounted. The `dialog.tsx` diff is 266 →
334 nonblank (+68) and the test's is 192 →
221 (+29); both are in §5.5.

## 3. What this slice built

### 3.1 `lib/models.ts` (136 → 303 nonblank)

A pure module: no React, no fetch, no render. The wire views, the labels, the
sort / filter / census folds, the toasts and the add-key payload builder —
§D1. Read by BOTH the V2 surface, the shared dialog and the legacy page.

### 3.2 `components/v2/connect/models.tsx` (new, 422 nonblank)

`ModelsV2`, `ProviderRows`, `ProviderDetails` and `KeyManager` — §D3.

### 3.3 `components/v2/connect/models-dialogs.tsx` (new, 186 nonblank)

`AddKeyDialog` — §D2.

### 3.4 the wiring, the legacy page and the gates

- `App.tsx` — 1,039 → 1,055 (+16): the lazy
  `ModelsV2` import (with the comment naming the shared dialog), the
  `v2 && active === "models"` branch and its dispatch (placed before the
  Knowledge branch so the existing Knowledge chain is unchanged).
- `features/models/components/page.tsx` — 420 → 305
  (−115): its `ModelsModal`, `Provider` / `CatalogResp` / `KeyRow`
  types and every local rule copy are gone; it imports `@/lib/models` and opens
  the shared dialog, keeps its own chrome, its legacy primitives and its own
  markup.
- `features/models/components/Models.tsx` — 8 → 8
  (0): the barrel is untouched (measured zero in §5.5); `nav.tsx`'s
  lazy import is unchanged.
- `ds.v2.test.ts` — 431 → 434 (+3): the ledger entry
  for `features/models/components/page.tsx` (`1`) is gone, replaced by the
  comment naming the paid debt, and `components/v2/connect/` joins `MIGRATED`.
- `app/api/payloadtypes.ratchet.test.ts` — 786 → 785
  (−1): the `Provider` pin moves from
  `features/models/components/page.tsx:Provider` to `lib/models.ts:Provider`
  (with `CatalogListResponseProvidersItem` and `pinned=models`).
- `components/ui/v2/dialog.tsx` — 266 → 334
  (+68) and `components/ui/v2/dialog.test.tsx` — 192
  → 221 (+29): the shared Escape race fix and the
  stale-stack assertion that holds it (§2 D5).
- The untouched three (`features/models/components/Models.tsx`,
  `features/models/components/Models.test.tsx`, `nav.tsx`) — carried as a
  measured zero in §5.5.

### 3.5 The tests

- `lib/models.test.ts` (430 nonblank): **48 tests** across nineteen describes —
  the fourteen pre-existing tests (`flattenModels`, `filterModels`,
  `groupByProvider`, `fmtContext`, `findModelContext`, `pinnedOptions`,
  `modelHealth`) plus **34 new tests** across twelve describes:
  `modelsProviderKeyEnv` (3: empty, the env preference, the first-entry
  fallback), `modelsSyncedMs` (3: RFC3339, the Go zero time, absent /
  unparseable), `modelsContextLabel` (1), `modelsCostLabel` (1),
  `modelsSortProviders` (2: keyed first and name order; the copy),
  `modelsProviderCount` / `modelsProviderCountLabel` (3), `modelsTotalCount`
  (2), `modelsCensus` (3: sentence, never-synced, locale grouping),
  `modelsFilterProviders` (8: blank, provider name, provider id, display name,
  id-only, model matching by name and id, trim, no-match), the sync toasts
  (3), `modelsEmptyCopy` (2) and `modelsAddKeyTitle` / `modelsAddKeyPayload`
  (3: title, trims + active flag, blank refusal).
- `v2models.test.tsx` (685 nonblank): **33 tests** across five describes — the
  catalog table (12: census, provider order, key badges, model counts, expand /
  collapse and the nested model table's values, the reasoning badge, search
  forced-open, model-only filter, both empty copies, never-synced, sync toast +
  reload, sync failure, loading state, error + retry, ChatGPT card), the
  keyring (7: env pick and key list, empty keyring, loading, failed read as
  empty, no-env provider, activate, remove), the shared add-key dialog (3),
  `AddKeyDialog` on its own (4: closed / open, close button, trim + result
  gating + Enter, busy disables) and the wiring / one-copy tests (7: App lazy
  import + dispatch, the lib helpers and no feature import, the V2 surface +
  dialogs' imports, the dialog's one implementation, the legacy page's shared
  calls and removals, the `ds.v2` `MIGRATED` entry, the payload pin).
- `components/ui/v2/dialog.test.tsx` (221 nonblank): **6 tests** over the
  shared dialog's Escape rule; one of them, rewritten in this slice, asserts the
  stale-stack case end to end — an Escape pressed while Radix's layer stack
  still names the editor as the only layer closes the picker (the panel on
  top) and leaves the editor standing — and a new one holds that a CLOSED
  dialog mounted beside an open one does not swallow the Escape.
- The legacy `Models.test.tsx` — **10 tests**, untouched, all green.
- The 10-file gate set: `lib/models.test.ts` (48) +
  `features/models/components/Models.test.tsx` (10) + `v2models.test.tsx`
  (33) + `payloadtypes.ratchet.test.ts` (3) + `viewrows.ratchet.test.ts` (2) +
  `requestrows.ratchet.test.ts` (2) + `viewtypes.ratchet.test.ts` (1) +
  `boundaries.test.ts` (2) + `ds.v2.test.ts` (10) + `tokens.v2.test.ts` (11) =
  **122 tests**.

## 4. The gates

| gate | result |
|---|---|
| `tsc --noEmit` | exit 0 |
| `knip --reporter json` | `{"issues":[]}` |
| the whole vitest suite | **230 files / 3,068 tests passed** |
| the 10-file gate set (the one every mutation was asked of) | green (10 files / 122 tests) |
| the 14 Go gates (`v2_3e7b_go_gates.ps1`) | 0 findings on every one: gofmt · vet · build · test openapi · staticcheck · structure-md · archcheck · bodydoor · deadcodecheck · depscheck · sdkgen · changelog-lint · docclaimscheck · docsindex |
| `go test -count=1 ./...` | exit 0 |
| gitleaks, frontend (`--no-git`) | `no leaks found` (8.17 MB), exit 0 |
| gitleaks, repo with baseline | `no leaks found` (489.82 MB in 56.1s), exit 0 |
| `npm run build` + a second build | 170 files, 0 byte-differing on rebuild |
| `webui-e2e.ps1` | **133 passed**, `WEBUI-E2E PASS`, exit 0 (1 skipped — `v2-policy.spec.ts:119` (*"the demo daemon governs no capability, so there is no level to change"*); see §5.6) |

The 10 gates are `lib/models.test.ts` · `Models.test.tsx` · `v2models.test.tsx` ·
`payloadtypes.ratchet.test.ts` · `viewrows.ratchet.test.ts` ·
`requestrows.ratchet.test.ts` · `viewtypes.ratchet.test.ts` ·
`boundaries.test.ts` · `ds.v2.test.ts` · `tokens.v2.test.ts`.

**The local set is not a subset of what CI runs.** CI runs the whole suite, the
Go gates and the bundle check on Linux; the local set here is a superset of the
files this slice touches, and the whole suite ran too.

## 5. The proof

### 5.1 The mutation table

**126 mutations over 5 files**, asked of the **same 10 gates for every
mutation** — narrowing the set per mutation would let a mutation "pass" by
being run against the wrong tests. Classes are separated because a harness that
cannot tell its own failure from a catch reports a green run over a red tree:
`CAUGHT` (an assertion failed **and** the failing test is the one whose name
carries this rule), `ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND`,
`UNKNOWN`. A crash is never a catch.

| range | file | what it breaks |
|---|---|---|
| m001–m043 | `lib/models.ts` | `modelsProviderKeyEnv` (empty, the env preference, the first-entry fallback); `modelsSyncedMs` (RFC3339, the Go zero time, absent / unparseable); `modelsContextLabel` (the dash, the `k` threshold, the 1000 cutoff); `modelsCostLabel` (the dash, the two decimals); `modelsSortProviders` (keyed first, name order, the copy); `modelsProviderCount` / `modelsProviderCountLabel` (loaded vs `model_count`, the singular); `modelsTotalCount` (`model_count ?? models`); `modelsCensus` (the recency, the locale grouping, `never synced`); `modelsFilterProviders` (blank, the id match, the name match, the model name / id match, the trim); the sync toasts (the counts, the zero default, the prefix); `modelsEmptyCopy` (the title, the query, the empty direction); `modelsAddKeyTitle`, `MODELS_TITLE`, `MODELS_DESCRIPTION_UNSYNCED`; `modelsAddKeyPayload` (both trims, the blank refusal, the active flag) |
| m044–m087 | `components/v2/connect/models.tsx` | the catalog fetch; the error state and its retry; sync (endpoint, toast counts, tone, failure, the button label); the derived memos (sort, total, synced, filter, empty copy, census); the search input (label, handler); the ChatGPT card; the branches (loading, empty); the table caption; the provider row (toggle, `aria-expanded`, forced open on a query, keyed / no-key badges, count label); the expanded row (env pick, keyring mount, the model table gate, the tools and reasoning badges, the three labels, the nested caption); the keyring (endpoint, keys, failed read, loading, empty, Add key, activate, remove, the dialog wiring, the active flag); the keyring's second Add key button |
| m088–m103 | `components/v2/connect/models-dialogs.tsx` | the payload builder and the active flag; the close-on-true rule; the close path; the reset of both fields; the async save error path; the title; the description; both input labels; the reveal toggle and its label; the make-active checkbox; the disabled gate; Enter; Cancel; the closed gate |
| m104–m122 | legacy `features/models/components/page.tsx` | the shared-rule reads (sort, filter, sync time, total, census, unsynced description, title, empty copy, sync failure, search handler, forced open, env pick, count label, context label, cost labels); the sync toast args; the shared-dialog wiring; the remaining local shell |
| m123–m126 | `App.tsx` | the lazy import path, the default-export mapping, the `active === "models"` dispatch branch and its JSX child (the wiring test scans the source) |

**Four literals occur more than once and carry a deliberate `nth` — m023 (`nth=2`), m024 (`nth=2`), m029 (`nth=2`) and m083 (`nth=1`); the rest are single-occurrence `nth=1`.** The dry run applied **126 of 126** and the
generator reported no NOT FOUND, no MULTI and no BAD-COMMAND.

### 5.2 Runs B and C

**126 mutations, all caught with the expected assertion, run twice, and
the two reports are byte-identical** — SHA-256 `2146F5CA9D24A1775313246488C3B928796AA7558AD08A56202EE7C83CB56046`, **51,314
bytes each, 0 lines differing of 126**. Both reports carry
`CAUGHT=126` and no other class, and all 126 ids appear exactly
once. The reports carry no timing, so the only thing that may differ between
two identical runs is nothing at all. Run B took 662 s and run C
667 s.

Run A is the discovery run described in §2 D4 — it is **not** the reported
proof. The recorded pair is the fresh B and C on the tree carrying the final
mutated files, after the row corrections and the baseline re-capture; the
shared-dialog fix of §2 D5 landed later and touched none of the five.

**The failure mode 7b found is absent here, and it was looked for.** In 7b a
gate was RED for the whole run, so its failure appeared in the `Hits` column of
**every** row. Here the `Hits` column was read across all 126 rows:
**306 hit entries, 68 distinct failing tests, the
most frequent appearing in 24 rows, none in all 126**, and **no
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
`frontend file set: 9 line(s) before, 9 now`, `NO RESIDUE —
the tree is the tree the gates were asked about`, and exited 0. The e2e gate
then forced the shared-dialog fix (§2 D5), so the byte-exact baseline was
re-captured on the final source tree before a third scan. The five mutated
files were unchanged since the first baseline (the fix touched only
`dialog.tsx` and `dialog.test.tsx`), and the re-captured file set now carries
those two files as well: the third scan printed `compared 5 file(s) against the
baseline`, `frontend file set: 11 line(s) before,
11 now`, the same `NO RESIDUE` line and exit 0.

The 9 lines (then) and 11 lines (now) in the file set
are exactly this slice's, so no file appeared or vanished under the runs.

**The scan was probed, not assumed.** The probe points the same comparison at
three scratch trees under `.temp_files` (the repository is never touched): a
pristine copy exits 0; the same copy carrying mutation m001 (a leftover
`if (!envs.length) return "NONE";`) is rejected **on `src/lib/models.ts`**; and
a copy carrying a mutated table caption (`Providers`) is rejected **on
`src/components/v2/connect/models.tsx`** — `THE SCAN BITES: a pristine tree
passes, a one-line leftover is rejected on the right file`, exit 0.

### 5.4 The bundle

`kernel/webui/dist` is committed and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

**167 → 170 files, 3,027,534 → 3,038,225 bytes (+10,691).** Three files appeared, and none vanished (`models-*.js` split into the pre-existing shared chunk and the V2 surface's own chunk, `models-dialogs-*.js` is the new shared dialog chunk and `chains-*.js` the re-split chain helper); chunks are paired by **prefix**, because Vite renames a chunk whose content changed: **166 prefixes, 156 identical in size, 10 changed, 100 paths hash-renamed.**

| prefix | before | after | delta |
|---|---|---|---|
| `assets/models.js` | 2,301 | 10,568 | **+8,267** |
| `assets/models-dialogs.js` *(new)* | 0 | 3,432 | **+3,432** |
| `assets/Models.js` | 9,418 | 6,673 | **−2,745** |
| `assets/index.js` | 225,250 | 226,030 | **+780** |
| `assets/chains.js` *(new)* | 0 | 754 | **+754** |
| `assets/index.css` | 138,978 | 139,045 | **+67** |
| `assets/Chains.js` | 9,379 | 9,413 | **+34** |
| `assets/model-picker.js` | 5,409 | 5,443 | **+34** |
| `assets/ModelChip.js` | 1,245 | 1,279 | **+34** |
| `assets/ModelPicker.js` | 8,516 | 8,550 | **+34** |

The two new prefixes are the V2 surface's own lazy chunk (`models-EyUMGoDd.js`, 7,220 bytes) and the shared chunk (`models-dialogs-CVjc8UIx.js`, 3,432) that carries the add-key dialog — BOTH shells import it; the pre-existing shared `models` chunk (the lib rules read by ModelChip, ModelPicker and the legacy page) grows from 2,301 to 3,348 (+1,047) and the prefix now carries two files (the lib chunk and the V2 surface), 2,301 → 10,568 (+8,267). `Models.js` (the legacy page's chunk) shrinks from 9,418 to 6,673 (−2,745) because its hand-rolled modal and every local rule copy left it for the shared lib and that shared chunk. Lazy-loading the shared key widget also re-splits the shared chain helper out of `Chains.js` into its own `chains.js` chunk (754) and adds a 34-byte import line to the four chunks that read it (`Chains.js`, `model-picker.js`, `ModelChip.js`, `ModelPicker.js`). The shell's entry chunks move a few bytes (`index.js` +780 — including the shared dialog's Escape fix — and `index.css` +67) and the other 156 prefixes are identical in size.

Four prefixes carry more than one chunk before or after: `assets/models.js` (1 file → 2) 2,301 → 10,568 (+8,267), plus `assets/oversight.js` (2 → 2) 16,467 → 16,467, `assets/sandbox.js` (2 → 2) 13,014 → 13,014 and `assets/skills.js` (2 → 2) 23,589 → 23,589.

The slice's own words resolve in one file each, which is the measurement that says this bundle is this slice: `The providers and models the catalog knows` and `serves in the catalog` each appear in **exactly one** file under `dist/assets` — `models-EyUMGoDd.js`, the V2 surface's chunk — and `Values are write-only` in **exactly one** — `models-dialogs-CVjc8UIx.js`, the new shared chunk.

**The rebuild reproduces the bundle byte for byte**: a second `npm run build`
produced **170 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of
the git object at `HEAD` (`74723be7`) and never from a remembered number — a
file that does not exist there counts 0 (which is how the two new production
files and the new test file report). Two independent implementations —
PowerShell with .NET file IO, and Node with `git show` + `fs` — agree on
**every row, all three subtotals and the total** (18 lines each, normalized:
0 differing).

**Group 1, the 11 files this slice touched: 1,861 → 2,605 production (+744)
and 1,565 → 2,555 tests (+990). Group 2, the 3 files it did not: 1,018 →
1,018 (0).**

| file | before | after | delta |
|---|---|---|---|
| `lib/models.ts` | 136 | 303 | +167 |
| `components/v2/connect/models.tsx` *(new)* | 0 | 422 | +422 |
| `components/v2/connect/models-dialogs.tsx` *(new)* | 0 | 186 | +186 |
| `features/…/page.tsx` | 420 | 305 | **−115** |
| `App.tsx` | 1,039 | 1,055 | +16 |
| `components/ui/v2/dialog.tsx` | 266 | 334 | +68 |
| **group 1, production (6 files)** | **1,861** | **2,605** | **+744** |
| `lib/models.test.ts` | 156 | 430 | +274 |
| `src/v2models.test.tsx` *(new)* | 0 | 685 | +685 |
| `ds.v2.test.ts` | 431 | 434 | +3 |
| `app/api/payloadtypes.ratchet.test.ts` | 786 | 785 | **−1** |
| `components/ui/v2/dialog.test.tsx` | 192 | 221 | +29 |
| **group 1, tests (5 files)** | **1,565** | **2,555** | **+990** |
| `features/…/Models.tsx`, `features/…/Models.test.tsx`, `nav.tsx` (3 files) | 1,018 | 1,018 | **0** |
| **TOTAL over the 14 measured files** | **4,444** | **6,178** | **+1,734** |

**Split by what it is: production +744, tests +990.** Production is the
three new files (422 + 186 = 608),
the moved lib rules (167), `App.tsx` (+16), the shared
dialog's Escape fix (`dialog.tsx` +68) against the
legacy page (−115):
422 + 186 + 167 + 16 + 68 − 115 = 744. Tests are
the new surface test (685), the lib test's expansion (+274),
the shared dialog's Escape tests (+29),
the `ds.v2` ledger (+3) and the payload pin (−1):
685 + 274 + 29 + 3 − 1 = 990.

**The 14-file window is this slice's own, so its TOTAL is not a trend line
against 3f-5's 12-file window (6,976)** — the two windows do not contain the
same files.

**The three untouched files are a measured zero**, which is what "the legacy
barrel, the legacy tests and the legacy console's lazy import did not move in
this slice" means as a number rather than as a promise.

### 5.6 The e2e gate

`scripts/webui-e2e.ps1` boots the real daemon with the `go:embed`-ded SPA and
drives it in headless Chromium — 24 specs, 134 `test()` calls (133 passed, 1
skipped on the keyless demo daemon).

**Local run on the final tree, after the `dialog.tsx` fix: `133 passed` (1.9m), 1 skipped, `WEBUI-E2E PASS`, exit 0.** The first two runs of this slice's pre-fix bundle failed one spec — `v2-council.spec.ts:231` (*"the shared seat editor round-trips a membership and reports the daemon's own answer"*), the model picker's Escape close — while the base bundle (`74723be7`) passed 134/134; an intermediate version of the fix failed the gate on fifteen Escape specs (closed dialogs still mounted their listener and swallowed the key), which is why the listener is now gated on the mounted panel and `dialog.test.tsx` carries a closed-dialog case (§2 D5). No test failed on this run; the 134 `test()` calls are 133 passed plus that 1 skip. CI, on Linux with its own retries (`retries: 2` in `playwright.config.ts`), remains the authority for this gate.

The spec that failed was also repeated on its own against the same bundle:
`npx playwright test e2e/v2-council.spec.ts -g "the shared seat editor"
--repeat-each=10` → **10 passed** (16.0 s), where the pre-fix bundle closed the
picker only two times out of five under an immediate Escape and failed the spec
twice out of two full runs.

## 6. What did not change

- **The daemon.** No Go file, no route, no schema, no payload: this is a
  frontend move plus one new surface and one shared V2 dialog.
- **The legacy surface's behaviour.** `page.tsx` keeps its chrome, its markup
  and its legacy primitives; the shared dialog replaces the hand-rolled
  `ModelsModal` with the same fields, payloads, confirmations and toasts, and
  the shared rules are the same rules the page always carried.
- **The legacy test.** `Models.test.tsx` (10) is untouched and
  green.
- **`nav.tsx`.** Untouched (measured zero, with the legacy test): the legacy
  console keeps its lazy import of the models feature barrel.
- **The R2 gates.** `boundaries.test.ts`'s `ALLOWED` is still empty;
  `ds.v2.test.ts`'s ledger entry for the models page is **paid** (removed, with
  the comment saying why), `components/v2/connect/` joined `MIGRATED`, its
  legacy-primitive allowance is still the single `components/ui/feedback`
  entry, and the native `<select>` count is still five, Models carrying none on
  the V2 surface.
- **`tokens.v2.test.ts`.** Untouched and green over the new surface.
- **`payloadtypes.ratchet.test.ts`.** The `Provider` pin moved from the legacy
  page to `lib/models.ts` (one pin fewer: the same row lives in one place).
- **The wire.** `/api/catalog`, `/api/catalog/sync`, `/api/provider/keys` and
  `/api/provider/keys/{add,activate,remove}` keep their parameters, bounds,
  sentences and toasts.
- **The V2 dialog's public API and every call site.** `Dialog` wraps Radix's
  root only to publish the close callback Escape needs; props pass through
  unchanged, and the fix lives inside `dialog.tsx` (§2 D5).
- **No CHANGELOG entry** — V2 slices have none in the current practice.

### Documentation rows corrected here, and why they are in this slice

Four files, each edit asserted to match exactly once (a script that silently
matches nothing reports a documentation update that did not happen), plus the
evidence in the same commit:

| file | what changed |
|---|---|
| `architecture/11-frontend-console.md` | the Connect › Providers & Models row gains the V2 surface and what it is; the `models.ts` lib row names the moved rules; the `models` feature line names the legacy page, the shared dialog and the V2 surface |
| `architecture/NEXT.md` | the landed V2-3g-1 block (§5's numbers and no others), the shared dialog, and the next slice |
| `docs/CONSOLE-V2-PLAN.md` | the V2-3g row (V2-3g-1 SHIPPED) |
| `docs/CONSOLE-IA.md` | the Connect › Providers & Models row says what the V2 models surface is and where the rules live |

## 7. What comes next

**Connect is open.** The remaining Connect surfaces — Routing, Channels and
Integrations — move to the V2 layer in that order.

**The next slice is V2-3g-2 — Connect › Routing** (`chains`), the next surface
in the section.

**V2-4 (the cut)** — removing the legacy console — still needs an explicit
decision before it happens.

The open IA question in `nav.tsx` is still open and is not a panel's.
