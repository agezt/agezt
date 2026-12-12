# V2-3e-6b — Fleet, part eight: the Roster form becomes one Radix dialog both shells open

> Every number below was measured on the tree this slice commits, after the
> mutation runs, the residue scan, the rebuild and the measurement — and each
> one has a second, independent witness behind it.

## 1. What was there

V2-3e-6a shipped the Roster row as a table and **filed the capability gap it
left**: under `?v2=1` the row had no "New agent" and no "Edit", and
`/api/agents/add` and `/api/agents/edit` were reached only from the legacy form.
An operator who wanted a new identity had to turn the flag off.

That form was `features/agents/components/roster/form.tsx`, **714 nonblank
lines** at `05d6ed3e`:

- **Two components built the same thirty-field `profileFields` argument
  twice** — once in `NewAgentForm` and once in `EditAgentForm` — and the two
  copies had **already drifted in what they defaulted**. A third copy would have
  started from a fourth set of defaults.
- **Three derivations were computed twice**: the lifecycle answer, the tasklist
  and the section counts were computed once for the PREVIEW the operator reads
  before agreeing, and once again inside `profileFields` for the payload. A
  preview that disagrees with the payload is the worst defect this form can
  have: the operator is shown one contract and the daemon is sent another.
- **The overlay was hand-rolled.** `RosterModal` was a `fixed inset-0` div with
  no `role="dialog"`, so no focus trap, no Escape handling, no scroll lock, no
  focus restore and no portal.
- **The soul, the standing rules and the durable tasks each sat behind their own
  `Disclosure`**, and the **task contract preview sat inside the "Tools, tasks &
  overrides" fold** — so the sentence describing what the operator is about to
  agree to was hidden behind a fold they had no reason to open. Those
  disclosures kept their children **mounted** (the legacy
  `components/ui/disclosure.tsx` says so in its own comment), so the preview was
  in the DOM and invisible.
- **The V2 model picker could not choose a chain.** An agent's model may be a
  `@chain` reference rather than a model id, and the legacy
  `components/ModelPicker.tsx` offered chains; `components/v2/model-picker.tsx`
  did not.

And `src/boundaries.test.ts` holds **R2** — `components/` and `lib/` may not
import a feature — so a form **both shells open** cannot live in a feature.

## 2. The decisions this slice carried

### D1 — the scope is the form, and it is one implementation both shells open

`components/v2/fleet/roster-form.tsx` is a single Radix `Dialog` on the V2
primitives, opened by the **V2 row** ("New agent" in the page actions, an "Edit"
on every row) **and** by the legacy page. `roster/form.tsx` is deleted, with the
two components, the duplicated argument, the duplicated derivations and the
hand-rolled overlay in it. This is the same "one implementation, two shells"
shape 6a used for the two confirmations.

### D2 — the rules live in `lib/rosterform.ts`, and `rosterFormInput` is the one mapping

`profileFields` and `agentFormDraft` were already there; what 6b adds is
`rosterFormInput(draft)` — **the** draft → `profileFields`-argument mapping,
written once, so the two copies that had drifted cannot drift again. The
**preview-equals-payload invariant** is pinned directly: every derivation the
form draws with (`rosterDraftLifecycle`, `rosterDraftTasklist`,
`rosterFormCounts`) is asserted EQUAL to what `profileFields` writes for the same
draft.

**The return type is deliberately inferred, not declared** — `profileFields(rosterFormInput(draft))`
is the compile-time check that all thirty fields are still mapped, and a named
`AgentFormInput` would have carried seven of the daemon row's field names under
the browser's own `string` types, which is exactly what
`payloadtypes.ratchet.test.ts` and `viewrows.ratchet.test.ts` exist to refuse.
The one place a type IS named is the lifecycle answer, and the reason is the
rule itself: it **is** the daemon's own `AgentLifecycle`.

### D3 — chain support is an additive prop, off by default

The question of how the form should offer chains **went unanswered** and the
slice went with the proposed option rather than stopping: `allowChains` is
additive on `components/v2/model-picker.tsx` and **defaults to `false`**, so
neither the Talk composer nor the Council's seat editor changes — a chain offered
to a surface that chooses a model id would be a value that surface never meant to
carry. The chains are read **when the picker opens**, like the catalog, because
a surface that draws one picker per row must not fire one read per row per
render; a chains read that fails leaves the model list alone.

### D4 — the contract preview is not behind a fold

The soul, the standing rules, the durable tasks and the **task contract preview**
are drawn flat. Only the two genuinely optional policy groups — *Resilience &
repair* and *Tool policy & overrides* — are Radix `Accordion` folds, and a
closed fold is **not in the DOM at all**. This is a **behaviour change on the
legacy shell too**, because the legacy page opens the same dialog (§6.2).

### D5 — the dialog owns the draft and the two writes

`roster-form.tsx` builds the draft, validates the slug and POSTs to
`/api/agents/add` or `/api/agents/edit`. `use-roster.ts` keeps the **sentence**
(`agent ${slug} created` / `agent ${slug} updated`) and the re-read, so a create
from the V2 row and one from the legacy page say the same words.

### D6 — the identity being edited is held as the OBJECT

`editing` is the `AgentProfile` the dialog was opened with, not a slug. Deriving
it from `list` on every render would hand the form a new object identity on every
8-second poll, and a form that rebuilt its draft from a new identity would wipe
what the operator was typing. The caller renders the dialog keyed by the slug, so
a new identity is a new mount.

### D7 — two defaults stay blank, and two do not

`lifecycleMode` and `selfRepairEnabled` stay **blank** when the operator never
chose, because `profileFields` writes `lifecycle` only when the mode or the cap
is set: defaulting them here would write a lifecycle onto **every** new agent, a
behaviour change nobody would notice until a daemon default moved.
`directCallable` (`"true"`) and `trustCeiling` (`"L4"`) ARE defaulted, because the
daemon's payload always carries them and a blank would be a value the form
invented.

### D8 — Edit is offered on every row, exactly as the legacy page did

System guardians and retired identities are editable too. The legacy page's Edit
button was unconditional; no restriction was added, and none was silently
removed.

### D9 — what stays where

`components/ModelPicker.tsx` (the legacy picker) is **not** replaced: four other
surfaces still use it (`Chains.tsx`, `AgentDetail.tsx`,
`agentdetail/ModelTab.tsx`, `chat/impl/Chat.tsx`), so its `ds.v2` ledger entry
stays (§6.3).

## 3. What this slice built

### 3.1 `lib/rosterform.ts` — the one mapping

`rosterFormInput` is added (30 fields, four defaults, each one a decision), and
`lifecycleShape` / `rosterDraftLifecycle` now answer in the daemon's own
`AgentLifecycle`. The file is **428 nonblank lines**, all of it new to this
slice's diff.

### 3.2 `lib/rosterform.test.ts` — the rule's witnesses

**25 tests**, new. The six pure `profileFields` witnesses moved here from
`Roster.test.tsx`'s `describe("NewAgentForm")` **with their bodies unchanged** — a
moved test that was also rewritten would prove nothing about the move — plus the
refusal sentences, `agentFormDraft`, the **preview-equals-payload invariant**
across eight drafts chosen to turn a different branch each, and the three
`rosterFormInput` witnesses.

### 3.3 `components/v2/fleet/roster-form.tsx` — the form

**772 nonblank lines**, new. `AgentFormDialog({open, onOpenChange, profile,
onSaved, onError})`: a Radix `Dialog` (`size="lg"`) whose `Form` wraps the body
and the footer; local `TextField` / `TextAreaField` / `ChoiceField` / `Section`
helpers on the shared `Field` contract; `ToggleGroup type="single"` for the
four two- and three-way choices (which Radix renders as a real `radiogroup`, so
the moved witnesses ask for `radio`, not `button`); a `RadioGroup` for the five
trust ceilings; two `Accordion` folds; and the `ModelPicker` with `allowChains`.
A group control is labelled by a `<span id>` + `aria-labelledby`, **not** by
`Field` — `Field` wires ONE control to its label, and a `<label for>` pointing at
a div is a `for` the browser ignores. The model field is not a `Field` either:
its control is a trigger that opens a second dialog, so the picker carries its
own accessible name.

### 3.4 `components/v2/model-picker.tsx` — `allowChains`

**+63 nonblank lines.** The prop, the chains read guarded on `open && allowChains`,
`chainOptions` under the heading `Fallback chains` in name order and searchable by
the model ids each chain carries, and a trigger that prints `⛓ name`. Five
witnesses were added to `model-picker.test.tsx` (**12 tests**), and they pin
**both** arms: a surface that did not ask for chains is not offered one **and
never reads `/api/chains`**, and a surface that did gets the daemon's own `@name`
token — never a chain's display name, which the governor cannot route.

### 3.5 The V2 row's two affordances

`use-roster.ts` gains `saved(slug, created)` and `failed(message)` (**+21
lines**); `roster.tsx` gains "New agent" in the page actions, an "Edit" per row,
and the two keyed `AgentFormDialog`s (**+57 lines**).

### 3.6 The legacy page

`features/agents/components/Roster.tsx` opens the shared dialog (**+12 lines**),
`roster/form.tsx` is deleted (**−714**), and the re-export block that carried
`NewAgentForm`, `EditAgentForm` and `profileFields` is gone. `Roster.test.tsx`
lost the `describe("NewAgentForm")` block and its `chooseAgentOption` helper
(**1,839 → 1,503 nonblank**); `rosterrules.test.ts` gained `profileFields` to its
`ONE_HOME` map.

### 3.7 `src/v2roster.test.tsx` and `e2e/v2-roster.spec.ts`

**41 tests** in `v2roster.test.tsx` (the 29 of 6a, the four RENDER witnesses the
legacy file carried, six new ones, and two more — §5.1), and **13 Playwright
tests** (8 + 5) against a real daemon with the embedded SPA.

## 4. The gates

| Gate | What it holds |
|---|---|
| `src/lib/rosterform.test.ts` (new, 25 tests) | the wire shape, the draft, the three derivations, the one mapping, and the preview-equals-payload invariant |
| `src/v2roster.test.tsx` (41 tests) | the row, the dialogs, and the form's own behaviour — the slug gate, the payload it POSTs, the read-only slug, the chain-hidden fallback field, the fold, and both sentences |
| `src/features/agents/components/Roster.test.tsx` (49 tests) | the legacy page still reads the same rules through `lib/` and opens the same dialogs |
| `src/components/v2/model-picker.test.tsx` (12 tests) | only credentialed models, the read on open, and both arms of `allowChains` |
| `src/rosterrules.test.ts` (3 tests) | `profileFields` has exactly one home, in `lib/rosterform.ts` |
| `src/boundaries.test.ts` (2 tests) | R2: `components/` and `lib/` import no feature, and the `ALLOWED` list is empty |
| `src/ds.v2.test.ts` (9 tests) | no legacy primitive in the V2 layer, no hand-rolled dialog, no native `<select>` above 6, no `role="menu|listbox|switch|combobox"` |
| `src/tokens.v2.test.ts` (11 tests) | no legacy flat colour name and no raw colour literal in a V2 file |
| `src/app/api/payloadtypes.ratchet.test.ts` (3), `src/app/api/viewrows.ratchet.test.ts` (2) | no new own-type declaration in the new files, and the path-keyed pins still hold |

## 5. The proof

### 5.1 The mutation table

**49 mutations** over **5 files**, asked of **10 gates** — and the gate set is
the same array for every mutation, because narrowing it per mutation would let a
mutation "pass" by being run against the wrong tests. A harness that cannot tell
its own failure from a catch reports a green run over a red tree, so the outcomes
are separated: `CAUGHT` (a gate's assertion failed **and** the failing test is
the one that owns this rule — its name carries the expected text), `ESCAPED`,
`BUILDERR`, `NO-TESTS`, `BAD-COMMAND` and `UNKNOWN`. A crash is never a catch.

| range | what it breaks |
|---|---|
| 001–022 | `lib/rosterform.ts` — the one mapping's four defaults and its field reads, the lifecycle's effective mode and `retire_on_complete`, the forgiving cap reader, the tasklist order, the counts, the draft's microcents → dollars and its boolean words, the retired-task filter, the chain fallback rule, the three "write no policy" gates, the non-negative-integer refusal, the sorted override text, and the preview's mode default |
| 023–030 | `model-picker.tsx` — the `allowChains` default, the chains read's two guards (on open, and opt-in), the group heading, the name order, the search keywords, the chains answer, and the trigger's chain label |
| 031–042 | `roster-form.tsx` — the slug gate, the refusal arm's `return`, the edit endpoint, both `onSaved` flags, the draft reset, the chain-hidden fallback field and the flag that drives it, the preview's accessible name, the submit gate, the slug field in an edit, and the fold's default |
| 043–044 | `use-roster.ts` — the two sentences `saved` prints |
| 045–049 | `roster.tsx` — the Edit action, the New agent action, the create dialog closing on save, the Edit button's accessible name, and the edit dialog closing on save |

**Two witnesses were written BEFORE the first run, and the reason is the
discipline rather than a finding.** The e2e spec already proved two rules in a
real browser — that a closed fold is not in the DOM, and that an edit says
`agent <slug> updated` — but the mutation harness asks **vitest** only. A rule
no vitest witness holds is a rule the harness cannot bite, so both were pinned in
`v2roster.test.tsx` first: *draws no fold the operator did not open* and *says
which write happened when an edit is saved from the row*. Mutations **042**,
**043** and **049** are caught by exactly those two tests, and would have escaped
without them.

**The first run found nothing, and that is reported as what it is.** Run A came
back **49 CAUGHT, 0 ESCAPED, 0 UNKNOWN, 0 BUILDERR** over 49 mutations in
**349 s**. A first run that finds nothing is the weakest evidence there is — it
is the run whose own harness bugs are still in it — so it is **not** the
measurement. Runs **B** (332 s) and **C** (337 s) are the comparable pair, and
they confirm each other without anyone reading them: **49 mutations, all caught
with the expected assertion, run twice, and the two reports are byte-identical**
— SHA-256 `63C753D4947C2CC921D0E8A89A277AAB747CF5A7AFB1B3B320CE4ECA355BBD23`,
49 lines each, **0 lines differing** under `[System.StringComparison]::Ordinal`
(case-sensitively — PowerShell's `-eq` is case-INsensitive and would have called
two different lines equal). Run A's report carries the same hash, so this
slice's three runs are one answer said three times; the reports carry no timing,
so the only thing that may differ between two identical runs is nothing at all.

**What the table does not cover is said rather than implied.** The `ChoiceField`
display defaults (`draft.directCallable || "true"`, `draft.trustCeiling || "L4"`,
`draft.lifecycleMode || "persistent"`, `draft.retryBackoff || "exponential"`,
`draft.selfRepairEnabled || "false"`) are **display-only**: the payload's
defaults live in `rosterFormInput`, so a mutation of a display value cannot
change the wire and is deliberately absent. The same is true of the dialog's two
draft-reset mechanisms — the caller's `key={slug}` and the dialog's `[slug]`
effect — which are redundant with each other, so the table pins the OUTCOME
(mutation 036, through the rebuilt draft) and cannot pin either mechanism on its
own (§6.7).

### 5.2 The residue scan

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence. `.temp_files/v2_3e6b_residue_scan.ps1` asks the **tree**:
the five mutated files compared **byte for byte** against a baseline captured
**before** the first run, plus the file set under `frontend` against the exact
set captured at the same moment, the ten gates, and the whole frontend typecheck.

**A probe shows it bites.** A pristine scratch tree passes (exit 0); a one-line
leftover is rejected **on the right file** — mutation 004 in
`src/lib/rosterform.ts` (`trustCeiling: draft.trustCeiling || "L4"` → `"L3"`) and
mutation 045 in `src/components/v2/fleet/roster.tsx`
(`onClick={() => setEditing(p)}` → `setEditing(null)`), both lines that parse and
read as intentional, which is exactly what a marker scan would miss.

**The scan was run after every one of the three runs**: 5 files compared, 13
frontend file-set lines before and 13 now, the gate set green, the typecheck
clean — **NO RESIDUE**, three times.

**One thing the scan cannot say, and the reason the baseline is captured first.**
The first attempt at run A was **stopped** so the baseline could be captured
before it, and stopping a harness mid-mutation does not run its `finally`:
mutation 003 was left in `lib/rosterform.ts`. The targeted gate set named it
immediately (`expected '' to be 'true'`), it was restored, and the baseline was
captured from the restored tree — which is the only reason the three scans above
mean anything.

### 5.3 The bundle

`kernel/webui/dist` is committed, and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

**155 → 155 files, 2,937,995 → 2,941,274 bytes (+3,279).** One chunk is new and
one is gone, and they are the same story: Vite regrouped the two modules that
exactly the same pair of shells imports.

| prefix | before | after | delta |
|---|---|---|---|
| `assets/roster-form.js` *(new)* | 0 | 54,640 | **+54,640** |
| `assets/roster-dialogs.js` | 34,030 | 0 | **−34,030** |
| `assets/Roster.js` | 52,317 | 33,590 | **−18,727** |
| `assets/roster.js` | 24,203 | 25,026 | +823 |
| `assets/models.js` | 1,535 | 2,301 | +766 |
| `assets/ModelPicker.js` | 9,140 | 8,516 | −624 |
| `assets/model-picker.js` | 4,833 | 5,290 | +457 |
| `assets/index.css` | 139,162 | 139,111 | −51 |
| `assets/ModelChip.js` | 1,279 | 1,245 | −34 |
| `assets/AgentDetail.js` | 149,934 | 149,965 | +31 |
| `assets/controls.js` | 4,524 | 4,538 | +14 |
| `assets/policy-dialogs.js` | 12,529 | 12,539 | +10 |
| `assets/index.js` | 219,108 | 219,117 | +9 |
| `assets/council.js` | 8,004 | 7,999 | −5 |

`roster-dialogs.js` did not vanish: its strings are in `roster-form.js`, which
now carries **both** modules the two shells share (the chunk contains
`remove with retained resources` **and** `Task contract preview`). `Roster.js`
lost **18,727 B** because the legacy form it used to carry is no longer compiled
into it — a relocation, not a deletion.

**Two prefixes carry more than one chunk** — `oversight` and `sandbox` — and both
are **unchanged in total** (16,502 → 16,502 and 13,049 → 13,049), which is the
collision the measurement script reports rather than silently pairing one chunk
against the other.

**The rebuild reproduces the bundle byte for byte**: a second `npm run build` on
the tree produced **155 files, 0 byte-differing, 0 disappeared**.

### 5.4 The lines

Nonblank lines, counted the same way on both sides, the base side read out of the
git object at `05d6ed3e` and never from a remembered number. Two independent
implementations — PowerShell with .NET file IO, and Node with `git show` + `fs` —
agree on every row and on the total.

**6,122 → 7,491 nonblank (+1,369).** Split by what it is:

- **production code: +639**
- **tests: +730**

| file | before | after | delta |
|---|---|---|---|
| `lib/rosterform.ts` | 0 | 428 | +428 |
| `lib/rosterform.test.ts` *(new)* | 0 | 615 | +615 |
| `components/v2/model-picker.tsx` | 109 | 172 | +63 |
| `components/v2/model-picker.test.tsx` | 131 | 227 | +96 |
| `components/v2/fleet/roster-form.tsx` *(new)* | 0 | 772 | +772 |
| `components/v2/fleet/use-roster.ts` | 437 | 458 | +21 |
| `components/v2/fleet/roster.tsx` | 822 | 879 | +57 |
| `features/agents/components/Roster.tsx` | 1,085 | 1,097 | +12 |
| `features/agents/components/Roster.test.tsx` | 1,839 | 1,503 | **−336** |
| `features/agents/components/roster/form.tsx` *(deleted)* | 714 | 0 | **−714** |
| `rosterrules.test.ts` | 77 | 85 | +8 |
| `v2roster.test.tsx` | 601 | 808 | +207 |
| `e2e/v2-roster.spec.ts` | 307 | 447 | +140 |
| **TOTAL** | **6,122** | **7,491** | **+1,369** |

**This slice adds more production code than it removes, and the evidence says so
rather than hiding it behind the test column.** The form (772) and its rules
(428) are 1,200 lines that did not exist; the legacy form lost **714**, and the
legacy suite lost **336** because ten of its tests moved with the rule they pin.
The rules are not duplicated: both shells save through the same
`rosterFormInput`, and the payload is built once.

### 5.5 The tree

**The frontend gates.**

| gate | result |
|---|---|
| `npm run typecheck` | clean |
| `npm run deadcode` (knip) | `{"issues":[]}` |
| the 10 gate files, targeted | **10 files / 157 tests**, all passing |
| `npm test` — full vitest (`--maxWorkers=2`) | **199 files / 2,233 tests**, all passing, 90.55 s |
| `npm run test:coverage:voice` | 7 files / 77 tests, **100 %** statements (553/553), branches (434/434), functions (154/154) and lines (470/470) |
| Roster Playwright, real daemon, embedded SPA | **13 passed, 0 failed** |
| dist rebuild | all **155** files reproduced byte for byte |

The targeted gate count was **measured, not derived**: a JSON-reporter run of the
same ten files reports 157 tests across 10 suites — 25 + 41 + 49 + 12 + 3 + 2 +
9 + 11 + 3 + 2.

**The Go-side gates**, all green: `gofmt -l cmd internal kernel plugins sdk
tools`, `go vet ./...`, `go build ./...`, `go test ./tools/openapi/`,
`staticcheck ./...` (on the pinned `go1.27.1`, which is the only toolchain the
pinned staticcheck can read), `structure-md -check -out
.project/STRUCTURE.generated`, `archcheck`, `bodydoor`, `deadcodecheck`,
`depscheck`, `sdkgen -check`, `changelog-lint`, `docclaimscheck -base
origin/main`, `docsindex`, and gitleaks over the whole history (**3,066 commits,
468.55 MB, no leaks found**) and over `frontend/` (5.84 MB).

`go vet` and `go build` were run on the **local** toolchain, not the pinned one:
the pin exists because staticcheck 2026.2.1 cannot read Go 1.27.3's export data,
and pinning every step would have made the compiler gates run on a different
toolchain than CI uses for them. **This slice changes no Go source**, so
`go test ./...`, the two race passes and the cross-build are CI's to run and were
not run locally.

**The e2e run is the one that proves the slice is wired.** The thirteen
Playwright tests drive a real daemon with the embedded SPA — the
`kernel/webui/dist` this slice commits. Five of them are new: a create from the
row with the slug gate and the contract preview, an edit that never offers its
slug, Escape abandoning a draft without writing and a fold that is not in the
DOM, a named chain chosen in the picker that drops the per-agent fallback field,
and — the fifth — the **legacy** console's create form, which is now the same
Radix dialog.

## 6. What did not change

- **`nav.tsx` is untouched** — the IA question from V2-3e-4 is still open.
- **The inline activity panel is still not moved** (a row opens the identity page).
- **No CHANGELOG entry** — V2 slices have none in the current practice.
- **No legacy primitive is imported by the V2 layer**, and
  `components/ui/feedback` remains the single exception the strangler allows.

### Flagged, out of scope, not changed

Each of these was found while building this slice, verified down to the line, and
left exactly as it is.

1. **The chain-support question went unanswered.** Whether the form should offer
   chains at all, and if so by an additive prop or by moving the legacy picker,
   was asked and not answered; the slice went with the proposed option (D3) and
   the decision is recorded here rather than buried. This is the one a reviewer
   should check first.

2. **The legacy shell's form now looks different.** The soul, the standing rules,
   the durable tasks and the task contract preview are drawn flat instead of
   behind four disclosures, and the two optional policy groups are Radix
   `Accordion` folds that unmount when closed (D4). An operator who never turns
   the V2 flag on sees this.

3. **The legacy `RosterModal` overlay is gone, and the legacy page gained what it
   never had**: a focus trap, Escape, a scroll lock, a focus restore and a portal.
   The `ds.v2` ledger is unchanged by that, because the overlay was never in it —
   it was a div with no `role="dialog"`, which is precisely why nothing held it.

4. **`components/ModelPicker.tsx` stays** (D9). Its `ds.v2` ledger entry is
   unchanged; four other surfaces still use it.

5. **Edit is offered on every row, guardians and graveyard included** (D8). The
   legacy page did the same, so this is behaviour preserved rather than a
   decision — but a V2 row that lets an operator edit a shipped guardian's soul is
   worth saying out loud.

6. **`rosterFormInput`'s return type is inferred on purpose** (D2). A declared
   type would have been a second contract the two ratchets are written to
   refuse; `profileFields(rosterFormInput(draft))` is the compile-time check
   instead, and the header of `rosterform.ts` says why.

7. **The draft reset is written twice and pinned once.** The caller renders the
   dialog keyed by the slug, and the dialog also carries an `[open, profile?.slug]`
   effect that rebuilds its draft in place. The two are redundant with each
   other, so the mutation table pins the outcome (036) and cannot pin either
   mechanism on its own — a change that deleted one of the two would not be caught
   by this table.

8. **The `ChoiceField` display defaults cannot be mutated into a payload change**
   (§5.1). They are presentation; the wire defaults live in `rosterFormInput`.
   The table says so rather than carrying mutations that could only ever escape.

9. **knip reported `AgentLifecycle` ownerless when `roster/form.tsx` was deleted,
   and that was not hidden.** The type is the daemon's own contract and was
   orphaned by the deletion; `rosterDraftLifecycle` now answers in it, which both
   uses it and names the contract.

## 7. What comes next

**`AgentDetail` is the last surface in the Fleet section.**

Two questions are still open and neither was answered by this slice:

1. **The IA question** — whether `agents` and `roster` stay two nav rows or
   become two tabs of one, and what the rail calls the section. This slice did
   not touch `nav.tsx`.
2. **The nine items in §6** — filed, not fixed.
