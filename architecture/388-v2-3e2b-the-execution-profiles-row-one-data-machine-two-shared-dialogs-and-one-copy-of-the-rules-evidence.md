# V2-3e-2b — Fleet, part three: the Execution Profiles row — one data machine, two shared dialogs, and one copy of the rules

> The **third slice of the Fleet section**, and the **second half of Capabilities**
> (O11). Capabilities was cut in two because `market` (896 nonblank lines) and
> `execution-profiles` (1,177) are each a reviewable PR and share no rule; this
> slice is `execution-profiles`.
>
> What it carries is the thing the whole section is built on: **the rules move up
> first**. The legacy page owned the census, every tone, the health partition, the
> isolation comparison, the policy form, the 37-field backend form, the payload
> builders, the pin logic, the read, the drafts, the poll and both saves — none of
> which the V2 layer could reach (`src/boundaries.test.ts`, R2). They are now in
> `src/lib/executionprofiles.ts` and `src/components/v2/fleet/use-execution-profile-config.ts`,
> and **the bundle proves there is one copy**: the legacy page's chunk and the V2
> row's chunk both import the same `use-execution-profile-config-*.js`.
>
> This slice **reverses a decision the previous slice made and named**. V2-3e-2a
> declined a shared hook and wrote that down so the next slice could decide
> deliberately. This slice takes the opposite decision, for a measured reason:
> the duplicated `reload()` carried the same defect **twice**.
>
> Evidence for [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md) §6 (the
> V2-3e row), §4.2 (R2) and O11. Predecessor:
> [387-v2-3e2a-…](387-v2-3e2a-the-marketplace-row-one-table-two-shared-dialogs-and-one-copy-of-the-rules-evidence.md).

---

## 1. What was there

| Piece | Nonblank lines (before) |
|---|---|
| `features/execution-profiles/components/page.tsx` | 1,177 |
| `features/execution-profiles/components/ExecutionProfiles.tsx` | 23 |
| `features/execution-profiles/components/ExecutionProfiles.test.tsx` | 273 |
| `features/execution-profiles/components/types.ts` | 118 |

The page owned **every rule it drew**:

| Piece | What it was |
|---|---|
| `executionProfileRollup` | the seven numbers the tiles show, with the row-counting fallback for a count that did not arrive |
| `profileStatusTone` / `checkStatusTone` | what a profile's status and a check's status are called, and in which tone |
| `checksByProfileID` / `executionProfileCheckSplit` | which checks belong to which profile, and which are problems |
| `executionProfileHost` / `executionProfileHealthBadge` / `executionProfileSelectableSentence` | the page's own description line, the health headline, and what a policy may name |
| `executionProfileIsolationChanged` | whether a profile's effective isolation differs from the one it asked for |
| `executionProfilePolicyFromConfigValues` / `…BackendFromConfigValues` | the two config readers, over 2 policy fields and 37 backend fields |
| `executionProfilePolicyLocked` / `…Writes` / `…BackendWrites` | which values the environment pinned, and which a Save would write |
| `executionProfileEmptyBackend` | the zero value of the backend model |
| the inline forms | 2 policy inputs and 37 backend controls, drawn in the page's own scroll |
| the read, the drafts, the poll, both saves | ~180 lines of orchestration, entirely inside the page |

**Three things were wrong.**

**The drafts never refreshed.** `reload()` wrote the new server values into the
refs **before** the state updaters ran, so the comparison every updater made read
the *new* values as the *previous* ones. Every draft therefore looked touched, and
none was ever replaced by a fresh read: the dialog kept the values it was first
opened with, and a backend fold whose enabled flag arrived after mount never
opened. The defect was in the page, and the V2 row would have inherited it by
copying the same `reload()` — which is exactly what the first draft of this slice
did, and why §2 C25 exists.

**A fold and the field inside it shared one accessible name.** The Radix
`Accordion` content carries `role="region"` with `aria-labelledby` pointing at its
trigger, so the Daytona fold was a labelled region named **"Daytona Sandbox"** and
the text field inside it was labelled **"Daytona Sandbox"** as well. One name
answered to two elements, and `getByLabelText` said so. The fold is now named
**"Daytona"**.

**A Save wrote back values the operator never touched.** The draft was stored as a
whole object, so once anything was dirty the Save wrote the entire model — and a
field the daemon had changed underneath the dialog was silently reverted by a
Save the operator made for one unrelated field. The merge is now **per field**
(§2 C26).

**One thing was right and had to stay right:** the legacy page is a *two-column
wall of profile cards beside the health checks*. That is a layout, and this slice
does not take layouts away from the legacy shell — it takes **rules**.

## 2. The decisions this slice carried

### R2 — the rules move up, the row is built around them, and both surfaces read one copy

`components/` and `lib/` may not import a feature. A V2 Execution Profiles row
therefore could not have reused a single rule from `features/execution-profiles/`:
not the census, not a tone, not the health partition, not a payload. So
`src/lib/executionprofiles.ts` is written **first** — it also absorbs
`features/execution-profiles/components/types.ts`, whose `features/` home the V2
layer could not reach at all and which is **deleted** — and the V2 row is built on
it; the legacy page is then pointed at the same file and loses its copies.

The two `@pin` lines in `src/app/api/payloadtypes.ratchet.test.ts` that named the
old path move in **this** slice, and the two ratchet files' imports move with
them. A type that moved house and a pin that still named the old house would have
been a pin on nothing.

### C25 — one data machine, and the reversal of the previous slice's decision

`src/components/v2/fleet/use-execution-profile-config.ts` owns the read, the two
drafts, the poll, the reload and both saves, and **both shells read through it**.
The previous slice declined a shared hook and said so in its own evidence; this
slice takes the opposite decision, and the reason is measured rather than
aesthetic: the orchestration was written twice in the first draft of this slice,
and the draft-refresh defect of §1 was then present **twice** — the same broken
`reload()` in two files, each with its own test that passed while the rule was
unheld. One copy has one defect and one fix.

### C26 — a draft merges per FIELD, so a Save offers only what the operator changed

`executionProfilePolicyMerge` and `executionProfileBackendMerge` compare the
draft against the previous server values **field by field**: a field the operator
touched keeps the operator's value, a field they never touched follows the
daemon. "Dirty" is defined by the same comparison that builds the write list, so
the Save button's count and the payload can never disagree.

### C27 — one backend form, derived from one list

`EXECUTION_BACKEND_SECTIONS` is the single definition of the backend form: 7
sections, 37 fields. The parser, the payload builder, the zero value and the form
all derive from it. The lib test pins that the list covers the model exactly once
and carries 37 distinct env names, so a field added to the model and not to the
list is a failing test rather than a silently missing control.

### C28 — a labelled region and the control inside it may not share a name

The fold is named for the backend; the field is named for what it configures. The
lib test pins that every section name and every field label resolves to exactly
one thing.

### C29 — the native `<select>` ceiling tightens from 7 to 6

The V2 row uses the Radix `Select`; the 37 backend fields became Radix controls
inside a dialog. `src/ds.v2.test.ts` ratchets **down** (a ratchet only tightens).
The six that remain are all legacy: `features/admin/components/Backups.tsx` (1),
`features/agents/components/agentdetail/MindTab.tsx` (1),
`features/connections/components/page.tsx` (2),
`features/knowledge/components/Analyst.tsx` (1),
`features/market/components/page.tsx` (1).

## 3. What this slice built

### 3.1 The shared rules — `src/lib/executionprofiles.ts` (**810 nb**, new)

Seven types, the seven-section / 37-field backend model, and the rules of §1. The
module-private helpers are `configTruthy`, `backendConfigPayloads` and
`BACKEND_FIELDS`; everything the two shells need is exported and used by
production code, because `frontend/knip.json` lists only `entry` files and `lib/`
is not one.

### 3.2 The shared dialogs — `src/components/v2/fleet/execution-profile-dialogs.tsx` (**416 nb**, new)

`ExecutionPolicyDialog` and `ExecutionBackendDialog`, on the V2 Radix skin
(`Dialog` + `Accordion` + `Switch` + `Select`). A Radix `Select` does not accept
`value=""`, so the daemon's own default travels as the sentinel `BLANK =
"__default__"` and is **written back as the empty string** — the model has no
unset. A value the daemon holds that the list does not offer is still **offered**
as an option: a select that silently fell back to the default would hide what the
daemon holds.

### 3.3 The data machine — `src/components/v2/fleet/use-execution-profile-config.ts` (**155 nb**, new)

The read of the inventory, the health report and the config values; the two
drafts; the poll; the reload; and the two saves. Both shells call it and render
from its state.

### 3.4 The V2 row — `src/components/v2/fleet/execution-profiles.tsx` (**440 nb**, new)

Six census tiles (profiles · routed · selectable · supported · warnings ·
failures) above a table of the profiles (profile · status · isolation · routing ·
checks) whose row opens its own details and its own checks, and a health section
that leads with the problems and folds everything that passed behind one line.
Each tile is found by the hint that says what it counts, so an assertion cannot
accidentally read a row's number. No configuration form is drawn until a dialog is
opened.

### 3.5 The legacy page — 1,177 → **363 nonblank lines** (−814)

It keeps the two-column wall of cards, its own `ProfileRow` and `HealthCheckLine`
presentation, and the legacy primitives. It draws **no form at all** — the run
policy and the 37 backend fields are two buttons that open the shared dialogs —
and it reads every rule and the whole data machine from the shared files.

### 3.6 The routing

`App.tsx` gains a lazy chunk and a `v2 && active === "execution-profiles"` branch
(+12 nonblank lines). The legacy route is untouched; without the flag the console
serves the legacy page.

## 4. The gates

| Gate | What it holds |
|---|---|
| `src/lib/executionprofiles.test.ts` (34 tests) | every rule that moved up, the 37-field model, the per-field merge, the name law |
| `src/v2executionprofiles.test.tsx` (20 tests) | the V2 row's own behaviour — the census, the table, the expanding row, the health order, both saves, and the two defects of §1 |
| `src/features/execution-profiles/components/ExecutionProfiles.test.tsx` (5 tests) | the legacy page still opens the SAME dialogs and saves through the SAME machine |
| `src/ds.v2.test.ts` | no hand-rolled dialog, no legacy primitive, no native `<select>` above 6 |
| `src/boundaries.test.ts` | R2: `components/` and `lib/` import no feature |
| `src/tokens.v2.test.ts` | no raw colour literal outside the token file |
| `src/app/api/payloadtypes.ratchet.test.ts` | the two `@pin` lines now name `lib/executionprofiles.ts` |
| `src/app/api/viewtypes.ratchet.test.ts` | the view types come from the same file |

## 5. The proof

### 5.1 The mutation harness — 101 mutations, all caught, run three times

Every rule this slice added or moved gets a mutation that breaks it, and the gates
are asked to notice. The gate set is **the same six files for every mutation**;
narrowing it per mutation would let a mutation pass by being run against the wrong
tests. Outcomes are classified `CAUGHT` (a gate's assertion failed **and** the
failing test is the one that owns the rule — its name carries the expected text),
`ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND` and `UNKNOWN`; a crash is never
counted as a catch.

**Run 1 — 98 CAUGHT, 2 ESCAPED, 1 UNKNOWN** (475 s, 310 lines). All three
findings were real:

- **`#39` ESCAPED — "the deny side never follows."** The `policyMerge` fixture had
  `next.deny === prev.deny`, so a mutation that stopped the deny side from
  following the daemon was invisible: both sides answered the same value. The
  fixture now uses `next = { allow: "local,docker", deny: "ssh,modal" }`.
- **`#53` ESCAPED — "the failures tile counts zero."** The report fixture had
  `fail_count: 0`, so a tile that **counts** failures and a tile that **prints a
  zero** both answered `0`. The census test now renders a second time over a
  report that actually failed a check, and pins that the failures tile reads `1`
  while the warnings tile still reads `1`.
- **`#34` UNKNOWN — "a pinned deny side is written."** The fixture pinned only
  `allowPinned`, so the absence of the `denyPinned` guard could not be
  distinguished; the rule was in fact held by another test (both sides pinned).
  The `'never writes a policy side the environment pinned'` test now carries a
  second fixture with the sides swapped, so the guard is observable on its own.

**Run 2 — 101 / 101 CAUGHT** (475 s, 310 lines) and **run 3 — 101 / 101 CAUGHT**
(591 s, 310 lines). The two reports are **identical line for line**; the only
difference is the elapsed time. Per the standing rule, run 1's report is not used
for comparison — a first report is invalid until a second one confirms it.

```
[  1/101] CAUGHT       01 the rollup drops its fallback
            caught by: executionprofiles.test.ts :: …
…
[101/101] CAUGHT      101 a feature import in the legacy page
            caught by: boundaries.test.ts :: components and lib import no feature

CAUGHT      101

mutations: 101   elapsed: 475s
EVERY MUTATION WAS CAUGHT
```

### 5.2 The residue scan — byte-exact, and shown to bite

The harness restores the tree from an in-memory backup in `finally`. That is the
harness's own word about itself, so it is not evidence. The scan asks the **tree**:
it takes a byte-exact baseline of the five mutated files **before** the run
(`-Capture`) and compares bytes afterwards — a design that removes the previous
slice's "that mutation's text also exists legitimately in this file" trap at its
root. It also checks that no file under `frontend` appeared or vanished, that the
six gates are green again, and that the whole frontend typechecks.

```
compared 5 file(s) against the baseline

NO RESIDUE — the tree is the tree the gates were asked about
```

Clean after run 2 and clean after run 3 (exit 0 both times).

**A scan that has never rejected anything proves nothing**, so the probe builds a
scratch tree holding one deliberately mutated file and points the same comparison
at it:

```
A (pristine) exit=0
B (mutation 30 left behind) exit=1
  caught on src/lib/executionprofiles.ts, as it should be

THE SCAN BITES: a pristine tree passes, a one-line leftover is rejected on the right file
```

### 5.3 The bundle — and a second witness for the restore

`kernel/webui/dist` is committed and CI rebuilds it on Linux and diffs it, so the
bundle is measured, not assumed:

| | base `5ffedd9f` | this slice | delta |
|---|---|---|---|
| files | 147 | 149 | +2 |
| total bytes | 2,872,489 | 2,878,607 | +6,118 |
| `index-*.js` raw / gzip | 217,678 / 67,927 | 217,989 / 68,010 | +311 / +83 |
| `index-*.css` raw / gzip | 138,569 / 20,970 | 138,457 / 20,974 | −112 / +4 |
| legacy `ExecutionProfiles-*.js` | 29,168 (gzip 7,241) | 9,388 (gzip 2,935) | −19,780 (−4,306) |
| new `execution-profiles-BGJ-OW9x.js` (the V2 row) | — | 9,102 (gzip 2,863) | new |
| new `use-execution-profile-config-DQ5r8uve.js` (the data machine + both dialogs) | — | 16,597 (gzip 5,056) | new |

The legacy page's chunk loses **19,780 B raw / 4,306 B gzip** because it no longer
carries the rules, the forms or the orchestration; the two new chunks cost
25,699 B raw / 7,919 B gzip together. Raw bytes are not the argument here — one
copy of the rules in a chunk both surfaces load is.

**One copy, proven in the bundle.** `ExecutionProfiles-e3jELwOH.js` (the legacy
page) and `execution-profiles-BGJ-OW9x.js` (the V2 row) **both** import
`use-execution-profile-config-DQ5r8uve.js`. The claim is checked the other way
round too: the strings `Save run policy`, `Save backend config`, `Nothing to
save.`, `Both sides are pinned by the environment.`, `Selectable now:`,
`Backend configuration`, `configuration values — saved ones apply on the next
run.` and `AGEZT_EXEC_SSH_TARGET` each appear in **exactly one** chunk — the
shared one. (`Run policy` appears in three, and should: it is each surface's own
trigger button, not a rule.)

The entry chunk does **not** load the shared chunk on first paint: its only
reference is inside the lazy-preload manifest, so the first paint pays +311 B raw
/ +83 B gzip for the new lazy registration and nothing else.

**The restore is confirmed by the bundle too.** The dist was rebuilt after the
mutation runs and its SHA-256 manifest compared with the build that was in the
tree before them: **149 files, byte-identical**. A restore that had silently lost
a line would have moved the bundle.

### 5.4 The lines (nonblank, both sides measured the same way)

| File | Before | After | Delta |
|---|---|---|---|
| legacy page | 1,177 | 363 | −814 |
| legacy shim | 23 | 25 | +2 |
| legacy test | 273 | 292 | +19 |
| `types.ts` → `lib/executionprofiles.ts` (the rules, moved) | 118 | 810 | +692 |
| `lib/executionprofiles.test.ts` (the rules' test, new) | 0 | 443 | +443 |
| the V2 row (new) | 0 | 440 | +440 |
| the shared dialogs (new) | 0 | 416 | +416 |
| the data machine (new) | 0 | 155 | +155 |
| `v2executionprofiles.test.tsx` (new) | 0 | 543 | +543 |
| `e2e/v2-execution-profiles.spec.ts` (new) | 0 | 407 | +407 |
| `App.tsx` | 929 | 941 | +12 |
| the `ds.v2` ledger | 367 | 370 | +3 |
| the payload ratchet | 796 | 796 | 0 |
| the view ratchet | 184 | 184 | 0 |
| **total** | **3,867** | **6,185** | **+2,318** |

Both sides were produced by the same script and then re-measured by a second,
independent one (a Node implementation that reads the base out of `git show` and
does its own arithmetic); the two agree exactly. The base column is the committed
tree at `5ffedd9f`, not a recollection.

The number is not small, and it should not be read as a regression: the slice
adds a second surface **and** 1,393 nonblank lines of new tests for it (443 + 543
+ 407), while the legacy page loses 814. The rules themselves grew from 118 to
810 lines because the old `types.ts` held only the shapes — every tone, threshold
and sentence was inline in the page.

### 5.5 The tree

| Gate | Result |
|---|---|
| `npm run typecheck` (src + e2e) | clean |
| the six gate files | **6 files / 81 tests passed** |
| full vitest (from `frontend/`) | **192 files / 2,073 tests passed** |
| `npm run deadcode` (knip) | `{"issues":[]}`, exit 0 |
| `npm run test:coverage:voice` | 7 files / 77 tests, 100% statements (553/553) · branches (434/434) · functions (154/154) · lines (470/470) |
| `e2e/v2-execution-profiles.spec.ts` | 7 / 7 (inside the full run) |
| full Playwright suite | **102 passed, 0 failed**, exit 0 |
| `go test ./tools/openapi/` | ok |
| `staticcheck ./...` | clean (with `GOTOOLCHAIN=go1.27.1`) |
| `go run ./tools/docsindex` | OK |
| `go run ./tools/structure-md -check` | clean |
| `gitleaks` — whole history | no leaks |
| `gitleaks` — working tree `frontend/`, `architecture/`, `docs/` | no leaks |

## 6. What did not change

- **The legacy Execution Profiles page is not deleted.** It keeps its two-column
  wall, its own `ProfileRow` / `HealthCheckLine` presentation and its legacy
  primitives, and it reads the rules, the dialogs and the data machine. It goes in
  V2-4 with the rest of the legacy shell.
- **The health-check row is drawn twice** — `CheckLine` in the V2 row,
  `HealthCheckLine` in the legacy page. That is a **presentation** copy on purpose:
  the two shells use different primitives, and the rules (`checkStatusTone`, the
  split, the badge) are shared. It is named here so the next slice can decide
  deliberately rather than discover it.
- **No CHANGELOG entry** — V2 slices have none in the current practice.
- **The IA question is still open**: whether `agents` and `roster` stay two nav
  rows or become two tabs of one, and what the rail calls the section. This slice
  does not touch `nav.tsx`.

### Flagged, out of scope, not changed

- **`architecture/11-frontend-console.md` carried two stale lines about Market**,
  naming a `features/market/lib/market.ts` that V2-3e-2a deleted. They were
  corrected while this slice's own entry was added to the same table. This is not
  this slice's subject; it is flagged rather than buried.
- **`frontend/e2e/v2-council.spec.ts`** — the stacked-dialog Escape race noted in
  the two previous slices' evidence is still **unmeasured**; the full run in §5.5
  passed, which is one observation, not a measurement.
- **`architecture/11-frontend-console.md` §6.4** — the `src/lib/` table still
  misses `approvals.ts`, `policy.ts`, `schedules.ts` and `standing.ts`. This slice
  added only its own entry (`executionprofiles.ts`).
- **A backend field the daemon holds that this console does not offer a control
  for** is still written back untouched on Save, because the merge is per field
  and the field is never in the draft. That is the intended behaviour, and it is
  named here because it is a property of the model rather than an oversight.

## 7. What comes next

The Fleet section continues by surface:

1. **V2-3e-3 Skills** (992)
2. **V2-3e-4 the Fleet rules move up** — `roster/*`, `agentlive`, `agentactivity`
   into `lib/` (ten copy-pairs)
3. **V2-3e-5 Agents (Directory) + `Fleet.tsx`**
4. **V2-3e-6 Roster** — the two ledger dialogs close
5. **V2-3e-7 AgentDetail / AgentPage**
