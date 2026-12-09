# V2-3e-4 — Fleet, part five: the Fleet rules move up, and three duplicated rules collapse to one copy

> Every number below was measured on the tree this slice commits, after the
> mutation runs, the residue scan, the rebuild and the measurement — and each
> one has a second, independent witness behind it.

## 1. What was there

The Fleet surface's rules were spread over three places, and none of them was
reachable by the V2 layer.

- **`features/agents/components/roster/`** held four pure modules — `filters.ts`,
  `guardians.ts`, `passports.ts`, `removal.ts` — beside the two impure ones
  (`form.tsx`, `cards.tsx`). They were pure in every sense the boundary cares
  about: type-only imports, no state, no fetch, no JSX.
- **`features/agents/lib/`** held two more pure modules, `agentlive.ts` and
  `agentactivity.ts`, each with its test beside it.
- **`lib/fleet.ts`** already carried its own copy of three of the rules the
  roster modules implement — the repair rule (B1), the hierarchy label (B2) and
  the task-contract label (B3/B12) — because the unified census needed them and
  the census may not import a feature (R2). The previous handoff called those
  "a third copy"; for the repair rule there were exactly **two** copies at
  `ff83fef7` (`roster/filters.ts:22-31` and `lib/fleet.ts:678-688`), and the
  roster one is what this slice deletes.

`src/boundaries.test.ts` holds R2: `components/` and `lib/` may not import a
feature, and the `ALLOWED` list is empty and must stay empty. A V2 Fleet surface
could not have reused a single one of those six modules where they lived, so —
as in every Fleet slice before this one — **the rules moved up first**.

The duplication was measured rather than remembered, and then measured **again**
from a second direction. The tree at `ff83fef7` holds **23 copy-pairs** and **71
physical copies**, and three rules have more than two copies: the "managed
sub-agent" rule (B6) has ten identical copies plus one that diverges, the
effective lifecycle mode (B12) has nine, and the durability label (B5) four. The
previous slice's handoff said "**sixteen** copy-pairs measured in the tree"; a
first pass over this tree said twenty-one and split them "13 feature↔lib / 8
feature↔feature". Neither number has a quoted line behind it, and the second
measurement — read from the git object, never from a working tree a harness was
rewriting — replaced both. §6 carries the pairs, and the difference each one
holds.

Two smaller facts shaped the work. `roster/` had **no test file of its own** —
`Roster.test.tsx` reaches those rules through the barrel, taking forty symbols
in one import — so a rule that moved up without a witness of its own would have
been a rule nothing holds. And `filters.ts` imports `guardians.ts`, which
imports `lib/fleet.ts`, so the four roster modules and the census could not be
moved one at a time without building an import cycle.

## 2. The decisions this slice carried

### R2 — the six modules move up, and the barrel keeps its shape

`roster/filters.ts`, `roster/guardians.ts`, `roster/passports.ts`,
`roster/removal.ts`, `features/agents/lib/agentlive.ts` and
`features/agents/lib/agentactivity.ts` become
`lib/rosterfilters.ts`, `lib/rosterguardians.ts`, `lib/rosterpassports.ts`,
`lib/rosterremoval.ts`, `lib/agentlive.ts` and `lib/agentactivity.ts`, named the
way `lib/` already names things: lowercase, no separator. Their two tests move
with them, so a module and its witness stay side by side.

`Roster.tsx` **keeps re-exporting everything it re-exported**. Sixteen files and
one dynamic import consume that barrel and eleven of them only want the
`AgentProfile` type, so a slice that reshaped the barrel would have been a slice
that touched sixteen files for no reason. Only the source paths behind the
re-exports changed.

### D1 — B1: the repair rule has ONE home, and it is `lib/fleet.ts`

`agentNeedsRepair` existed in `lib/fleet.ts` (for the census) and in the roster
filter (for the "needs repair" bucket), and the two were the same rule. The
naive fix — have `lib/fleet.ts` import the roster filter — builds the cycle
`fleet → rosterfilters → rosterguardians → fleet`. So the canonical home is
**`lib/fleet.ts`**: it already owns `fleetEntityNeedsRepair`, which now reads
`agentNeedsRepair({ status: (e.raw as ApiProfile).status })`, and
`lib/rosterfilters.ts` imports the one rule from there. No roster module is
imported by `fleet.ts`, so no cycle exists.

### D2 — A2: the removal plan is written once, and the lifecycle panel reads it through an adapter

`agentRemovalPlan` (in the roster module) and `agentRemovalImpactPlan` (in
`agentdetail/lifecycle.tsx`) computed the same plan from the same inputs, but
named its fields differently — `cleanupPlan` / `keepPlan` against `clean` /
`keep`. The second copy — **64 nonblank lines**, `lifecycle.tsx:252-315` at
`ff83fef7`, counted twice by independent means — is **deleted**, and the file
ends 40 nonblank lines shorter. What stays in `lifecycle.tsx`
is a field-name adapter, `agentRemovalPlanFromImpact(impact, cascade)`, which
maps the daemon's snake_case impact row onto `AgentRemovalPlan` and repeats no
rule. `agentRemovalRiskLabel`, `agentLifecycleInterventionSummary` and
`agentLifecycleDecisionLedger` read the one plan type.

### D3 — A5: one reading of a comma list

`splitCsv` lived in `agentdetail/capability.tsx` and `csvList` in
`roster/form.tsx` — the same reader written twice. It is now `splitCsv` in
`lib/agentshared.ts`, and both call sites import it. `csvList` is deleted.

### D4 — the one-copy gate is two-toothed

`src/rosterrules.test.ts` (new) holds the three homes: `agentNeedsRepair` must
be defined exactly once, in `lib/fleet.ts`; `agentRemovalPlan` exactly once, in
`lib/rosterremoval.ts`; `splitCsv` exactly once, in `lib/agentshared.ts`. It
also asserts that `agentRemovalImpactPlan` and `csvList` are **not defined
anywhere**. Both halves matter: the first goes red if a second copy arrives, the
second goes red if a rule changes its home.

### D5 — what this slice refused to do

The pairs that carry a **behaviour difference** between their copies were left
exactly as they were, and are listed in §6. Collapsing them is not a refactor —
it is a decision about which copy is right, and that decision is not this
slice's. `form.tsx` (728 nonblank lines) and `cards.tsx` (109) were **not
split**: a line that is not pure cannot move, and the pure block inside
`form.tsx` would have needed its own slice.

## 3. What this slice built

### 3.1 The six modules that moved

Six `git mv`s, eight files counting the two tests. `features/agents/lib/` is
now empty and gone; `roster/` keeps only `form.tsx` and `cards.tsx`, which are
out of scope.

### 3.2 B1 — one repair rule

`lib/fleet.ts` owns `agentNeedsRepair`; `fleetEntityNeedsRepair` calls it;
`lib/rosterfilters.ts` imports it. `lib/fleet.test.ts` gained a
`describe("agentNeedsRepair")` with two tests: every repair and health state it
must hold, the case-insensitive comparison of both state fields, and the fact
that it reads a **roster entity's own status row and only a roster entity's**.

### 3.3 A2 — one removal plan

`lib/rosterremoval.ts` gained the named `AgentRemovalPlan`
(`cleanupPlan` / `keepPlan` / `blockedBySubagents`), and `agentRemovalPlan`,
`agentRemovalImpactSummary` and `agentRemovalDecisionSummary` all return it.
`lifecycle.tsx` lost `agentRemovalImpactPlan` and `AgentRemovalImpactPlan` and
gained the adapter. `LifecyclePanel.tsx` and `AgentDetail.test.tsx` read the
one field names.

### 3.4 A5 — one comma reader

`splitCsv` in `lib/agentshared.ts`, with a new `lib/agentshared.test.ts` that
pins the split on commas **and** newlines, the trim, the dropping of empties,
the case-insensitive dedupe that keeps the first spelling, and the order.
`capability.tsx` and `CapabilityPanel.tsx` import it; `form.tsx` calls it at
five places where `csvList` used to be.

### 3.5 The ratchets that moved with them

`payloadtypes.ratchet.test.ts` pins and owns now name the new paths
(`lib/agentlive.ts:AgentLivePatch`, `lib/agentlive.ts:AgentLiveTarget`,
`lib/rosterremoval.ts:AgentRemovalPlanInput`,
`lib/rosterremoval.ts:AgentRemovalDecisionSummary`), and
`viewrows.ratchet.test.ts`'s LEDGER key is `lib/rosterremoval.ts`.

### 3.6 The barrel's stale comments

`Roster.tsx` carried two comments that had been wrong for a while: one named
`@/features/agents/lib/agent` as the source of `agentHue` / `initials` (they
come from `@/lib/agent`), and one said the implementation "now lives in
`src/views/roster/*`". Both are corrected to say what is true.

## 4. The gates

| Gate | What it holds |
|---|---|
| `src/rosterrules.test.ts` (new, 3 tests) | the three collapsed rules have exactly one home each, and the two deleted copies are defined nowhere |
| `src/lib/fleet.test.ts` | the census rules, plus the repair rule's every state and its roster-entity-only reading |
| `src/lib/agentshared.test.ts` (new) | the one comma reader |
| `src/lib/agentlive.test.ts`, `src/lib/agentactivity.test.ts` | the two modules that moved with their tests |
| `src/features/agents/components/Roster.test.tsx` | the roster surface still reads the same rules through the barrel |
| `src/features/agents/components/AgentDetail.test.tsx` | the lifecycle panel reads the one plan type |
| `src/boundaries.test.ts` | R2: `components/` and `lib/` import no feature |
| `src/app/api/payloadtypes.ratchet.test.ts`, `src/app/api/viewrows.ratchet.test.ts` | the path-keyed pins follow the modules |
| `src/ds.v2.test.ts` | no hand-rolled dialog, no legacy primitive, no native `<select>` above 6 |

**What the one-copy gate does and does not see.** `rosterrules.test.ts` walks
every `.ts`/`.tsx` under `src/` — tests included, because the module graph is
the graph — and counts declarations matching `function NAME(`. A second copy
written as an **arrow function** (`const agentNeedsRepair = (…) => …`) would not
be seen by it. Every rule in this family is written as an `export function`, and
a future second copy is overwhelmingly likely to be written the same way, but
the limit is named here rather than left implicit: the gate holds the shape the
codebase actually uses, not every shape a copy could take.

## 5. The proof

### 5.1 The mutation table

**226 mutations** over **11 files**, asked of **8 gates** — and the gate set is
the same array for every mutation, because narrowing it per mutation would let a
mutation "pass" by being run against the wrong tests. A harness that cannot
tell its own failure from a catch reports a green run over a red tree, so the
outcomes are separated: `CAUGHT` (a gate's assertion failed **and** the failing
test is the one that owns this rule — its name carries the expected text),
`ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND` and `UNKNOWN`. A crash is
never a catch.

| range | what it breaks |
|---|---|
| 01–13 | B1 — the repair rule's every state, its case-insensitive comparison, and its roster-entity-only reading |
| 14–19 | the one-copy gate (both teeth) and R2 |
| 20–24 | A5 — the comma reader |
| 25–35 | `rosterfilters` — the sort and the five filter buckets |
| 36–86 | `rosterguardians` — the noise summary, the safety issues, the risk summary, the passports, the quiet payload |
| 87–129 | `rosterpassports` — lifecycle, graveyard, task progress, task contract, hierarchy, wake and repair issues, health, mailbox |
| 130–160 | A2 — the removal plan, its presets and its two summaries |
| 161–187 | `agentlive` |
| 188–212 | `agentactivity` |
| 213–226 | the lifecycle adapter |

**The first run of this table earned its findings.** It came back **220 CAUGHT,
6 ESCAPED**, and the six were not the same kind of thing.

**`#22` was the table's own error, not a gap in the tests.** Its rule text
`.filter(Boolean))` matched the *first* occurrence in `agentshared.ts` — which
is `agentRemoveToast`, not `splitCsv` — so the mutation removed a line from the
wrong function. It is now a `REPLACE` on `splitCsv`'s own
`.map((x) => x.trim())).filter(Boolean))`. The first version of that
replacement came back **`BUILDERR`**: the regex swallowed both closing
parentheses and left `for (` open. A harness that counted `BUILDERR` as a catch
would have reported a red build as a green mutation.

**`#32`, `#55`, `#73`, `#77` and `#196` were real witness gaps.** The repair
filter kept a retired agent; `systemGuardianSafetyIssues` reviewed a profile
that was not a system guardian; the quiet payload preserved an existing
`system/…` memory scope and a `warning` severity; the activity collector missed
the `acked_by` branch. Each is a rule that was written down and **not held**.
Five witnesses were added — four in `Roster.test.tsx`, one in
`agentactivity.test.ts` — and each of the five is caught now.

The table changed and the witnesses were added, so **run A is not comparable to
what follows**. It is reported here as the run that found the gaps, not as a
measurement. The comparable pair is **B and C**, and they confirm each other
without anyone reading them: **226 mutations, all caught with the expected
assertion, run twice, and the two reports are byte-identical** — SHA-256
`C612C0DFF241ADFC6D3F83154C864251EA241A6EE1058102C870B3F183C1CCD8`, 226 lines
each, not one line differing, compared case-sensitively. Run B took 2,174 s and
run C 1,704 s; the reports carry no timing, so the only thing that may differ
between two identical runs is nothing at all, and nothing did.

### 5.2 The residue scan

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence. `.temp_files/v2_3e4_residue_scan.ps1` asks the **tree**:
eleven mutated files compared **byte for byte** against a baseline captured
**before** run B — a lost line, a leftover replacement and a mangled line
ending all fail it — plus the file set under `frontend` against the exact set
this slice owns, the gate set, and the whole frontend typecheck.

**A probe shows it bites.** A pristine tree passes; a one-line leftover is
rejected **on the right file**. The two leftovers it was shown are mutation 20
in `agentshared.ts` (`.split(/[,\r\n]+/)` → `.split(/[,]+/)`) and mutation 153
in `rosterremoval.ts` (the sub-agent block turned into `blockedBySubagents:
false,`) — both lines that parse and read as intentional, which is exactly what
a marker scan would miss.

**And the scan earned a finding of its own.** After run B it reported a
residue: *a file appeared under frontend that this slice does not own:
`Roster.test.tsx`*. The file set it compared against had been written before
this slice added five witnesses to that file. The eleven-file byte comparison
was clean, the gates were green and the typecheck was clean — the scan had
caught **its own stale expectation**. The list was corrected, the scan re-run
clean, and the probe re-run to show the corrected scan still bites. The same
corrected scan is clean again after run C.

A killed run is the case the scan exists for: `finally` does not run when the
process is killed, and V2-3e-3 learned that a cancelled run leaves a line that
reads as plausible code behind. `.temp_files/v2_3e4_restore.ps1` restores the
eleven files from the baseline and then asks the scan, rather than taking its
own word for it. It was not needed: both runs finished inside their limit.

### 5.3 The bundle

`kernel/webui/dist` is committed, and CI rebuilds it on Linux and requires
`git diff --exit-code` to be empty. **2,896,410 B → 2,894,087 B (−2,323 B,
−0.080 %)**, 151 files → 151 files.

**Exactly two chunks changed size**, and they are the two that carried the
deleted copies:

| chunk | before | after | delta |
|---|---|---|---|
| `AgentDetail` | 155,296 B | 153,229 B | **−2,067 B** |
| `Roster` | 103,148 B | 102,892 B | **−256 B** |

145 of the 147 chunk prefixes are byte-identical in size. A rebuild of this tree
reproduces all 151 files **byte for byte** — the dist on disk is the build of
this tree, which is the question CI asks the other way round.

**The deleted copies are gone from the bundle, and that is measured, not
assumed.** Both sides are counted the same way — occurrences of a literal in the
built `.js`, never matching *lines*, because a minified chunk is one line and a
line count would report a chunk that carries a literal twice as carrying it
once. The first attempt at this measurement compared line counts on one side
with occurrence counts on the other and therefore proved nothing.

- **A2** — `sub-agent authored shared memory` (the removal plan's own wording):
  **4 occurrences in 2 chunks** (2× `AgentDetail`, 2× `Roster`) → **2
  occurrences in 1 chunk** (2× `Roster`). The two that remain are the plan's
  clean entry and its keep entry, in the one copy.
- **B1** — `attempts_exhausted` in the `Roster` chunk: **2 → 1**, and the one
  that remains is `agentNeedsRepair` in `lib/fleet.ts`. The built chunk shows it
  plainly: `function _t(e){…r===\`attempts_exhausted\`…}` followed immediately by
  `function vt(e){…_t({status:…})}` — the rule, and its only caller. The other
  chunks that name this state (`agentdetail`, `AgentDetail`, `index`) are not
  copies of the rule; they are `lib/agentdetail.ts`, `lib/activity.ts` and
  `components/FleetNowBar.tsx` naming a daemon state, and this slice does not
  touch them.

**A note on the 77 renamed files.** Vite names a chunk `<prefix>-<content
hash>.js`, so a chunk whose content changed is a *different path* on each side,
and 77 of the 151 files carry a new hash. Comparing paths would report "77 files
changed" and say nothing about size; the table above pairs the two sides by
**prefix**. Most of those 77 are a cascade — a chunk that imports a renamed
chunk has a changed import specifier, and Vite's hash is fixed-length, so the
content changes and the size does not move. That is also why 145 prefixes are
identical in size while 77 paths are not.

### 5.4 The lines

Nonblank lines, counted the same way on both sides, the base side read out of
the git object at `ff83fef7` and never from a remembered number. Two independent
implementations — PowerShell with .NET file IO, and Node with `git show` +
`fs` — agree on every row and on the total.

**12,835 → 12,942 nonblank (+107).** Split by what it is:

- **production code: −51**
- **tests: +158**

| file | before | after | delta |
|---|---|---|---|
| `lib/rosterfilters.ts` *(moved)* | 70 | 54 | **−16** |
| `lib/rosterguardians.ts` *(moved)* | 269 | 269 | 0 |
| `lib/rosterpassports.ts` *(moved)* | 178 | 178 | 0 |
| `lib/rosterremoval.ts` *(moved)* | 127 | 132 | +5 |
| `lib/agentlive.ts` *(moved)* | 216 | 216 | 0 |
| `lib/agentactivity.ts` *(moved)* | 140 | 140 | 0 |
| `lib/fleet.ts` | 658 | 665 | +7 |
| `lib/agentshared.ts` | 161 | 178 | +17 |
| `agentdetail/lifecycle.tsx` | 479 | 439 | **−40** |
| `agentdetail/capability.tsx` | 315 | 302 | **−13** |
| `roster/form.tsx` | 728 | 714 | **−14** |
| `Roster.tsx` | 1,430 | 1,432 | +2 |
| `Agents.tsx` | 799 | 799 | 0 |
| `AgentActivity.tsx` | 282 | 282 | 0 |
| `agentdetail/LifecyclePanel.tsx` | 474 | 474 | 0 |
| `agentdetail/CapabilityPanel.tsx` | 600 | 601 | +1 |
| `lib/agentlive.test.ts` *(moved)* | 144 | 144 | 0 |
| `lib/agentactivity.test.ts` *(moved)* | 94 | 99 | +5 |
| `lib/fleet.test.ts` | 313 | 347 | +34 |
| `lib/agentshared.test.ts` *(new)* | 0 | 18 | +18 |
| `src/rosterrules.test.ts` *(new)* | 0 | 77 | +77 |
| `Roster.test.tsx` | 1,726 | 1,750 | +24 |
| `AgentDetail.test.tsx` | 2,576 | 2,576 | 0 |
| `payloadtypes.ratchet.test.ts` | 797 | 797 | 0 |
| `viewrows.ratchet.test.ts` | 259 | 259 | 0 |
| **TOTAL** | **12,835** | **12,942** | **+107** |

The six modules that moved were **1,000 nonblank lines** at the base and are
**989** now (−11): `rosterfilters` lost the repair rule it no longer owns,
`rosterremoval` gained the named `AgentRemovalPlan` the whole family returns.
The rest of the −51 is the deleted second copy of the removal plan (−40) and the
two deleted copies of the comma reader (−13, −14), against the +24 the two
canonical homes and the adapter cost.

`form.tsx` (728 → 714) and `cards.tsx` (109, untouched) were **not split**; a
line that is not pure cannot move.

### 5.5 The tree

**The frontend gates.**

| gate | result |
|---|---|
| `npm run typecheck` | clean |
| `npm run deadcode` (knip) | `{"issues":[]}` |
| `npm test` — full vitest | **197 files / 2,143 tests**, all passing |
| `npm run test:coverage:voice` | 7 files / 77 tests, **100 %** statements, branches, functions and lines |
| full Playwright, real daemon, embedded SPA | **113 passed, 1 skipped, 0 failed** |
| dist rebuild | all **151** files reproduced byte for byte |

**The Go-side gates**, all green: repository hygiene (no tracked ignored file),
`gofmt -l cmd internal kernel plugins sdk tools`, `go vet ./...`, `go build
./...`, `go test ./tools/openapi/`, `staticcheck ./...` (on the pinned
`go1.27.1`, which is the only toolchain the pinned staticcheck can read),
`structure-md -check -out .project/STRUCTURE.generated`, `archcheck` (**348
packages placed; 0 allowlisted import violations and 0 allowlisted call sites
remain**), `bodydoor`, `deadcodecheck`, `depscheck`, `sdkgen -check`,
`changelog-lint`, `docclaimscheck -base origin/main`, `docsindex`, and gitleaks
over the whole history (**3,059 commits, 463.99 MB, no leaks found**), over
`frontend/`, and over `architecture/` + `docs/`.

`go vet` and `go build` were run on the **local** toolchain, not the pinned one:
the pin exists because staticcheck 2026.2.1 cannot read Go 1.27.3's export data,
and pinning every step would have made the compiler gates run on a different
toolchain than CI uses for them.

**One run was red, and it is reported here rather than quietly replaced.** The
first full vitest run of this tree came back **21 files / 31 tests red**, and 30
of the 31 were `Test timed out in 5000ms`; the 31st was a `findByText` that
never saw its element inside `findBy`'s 1000 ms default. The machine was
carrying another project's Playwright servers at the time (65 % load). The
**same command on the same tree**, re-run a few minutes later, was green with
the same totals — 197 files / 2,143 tests — and so was `vitest run
--maxWorkers=2`, which is the point of running it twice: fewer workers means
each one gets a core, so a timeout that was only about CPU disappears, and an
**assertion** failure does not. 18 of the 21 failing files are files this slice
never touched; the three that are in its file set ran as gates 452 times across
runs B and C, where every failure was the assertion the mutation was written to
break, and were green on the unmutated tree in both residue scans.

## 6. What did not change

- **The pairs that carry a behaviour difference are untouched.** Collapsing them
  is a decision about which copy is right, not a move. They are listed below
  with the difference each one carries.
- **`form.tsx` and `cards.tsx` are not split.** A line that is not pure cannot
  move; `form.tsx` holds roughly 180 nonblank lines of pure helpers that would
  need a slice of their own.
- **The extra copies outside the roster** are untouched:
  `lib/standing.ts:164` and `lib/schedules.ts:578` (two more copies of the B6
  rule), and `components/FleetNowBar.tsx:86 isRealAgent` against
  `lib/agentlive.ts`'s `realAgentSlug`.
- **No CHANGELOG entry** — V2 slices have none in the current practice.
- **The IA question is still open**: whether `agents` and `roster` stay two nav
  rows or become two tabs of one, and what the rail calls the section. This slice
  does not touch `nav.tsx`.

### Flagged, out of scope, not changed

The three pairs this slice collapsed were verified independently, from the tree at
`ff83fef7` and not from this slice's own working tree, to be **behaviourally
identical**:

- the removal plan (`roster/removal.ts:46-85` against `agentdetail/lifecycle.tsx:274-313`)
  — all sixteen clean entries, all nineteen keep entries and the
  `blockedBySubagents` flag compared line by line, identical output for the same
  cascade;
- the repair rule (`roster/filters.ts:21-31` against `lib/fleet.ts:678-688`) — the
  same ten conditions. The two **entry points** still differ, and the difference
  is kept: `fleetEntityNeedsRepair` requires `e.kind === "roster"` and a readable
  `e.raw`, and the roster filter adds `!p.retired` at its call site. Collapsing
  the rule did not collapse the guards;
- the comma reader (`agentdetail/capability.tsx` `splitCsv` against
  `roster/form.tsx` `csvList`) — the same split on `/[,\r\n]+/`, the same trim,
  the same dropping of empties, the same lowercase-keyed dedupe that keeps the
  first spelling, the same order.

Everything below was **left exactly as it was**, because collapsing it is not a
move — it is a decision about which copy is right.

**The pairs that carry a behaviour difference.** Verified with line-level
evidence at `ff83fef7`:

| id | rule | the difference |
|---|---|---|
| B2 | agent hierarchy label | a shipped guardian reads "system guardian" on the Fleet card but "direct" / "managed by X" on the Roster card — the Roster copy has no system branch at all |
| B3 | task status counts | `agentTaskContractSummary` never reports in-flight `doing` tasks; the progress summary and the Fleet label both do |
| B4 | joining the task counts | `1 cycle / 2 total / 1 doing` on Roster, `1 cycle/2 total · 1 doing` on Fleet |
| B5 | durability label (4 copies) | copy 4 promises retirement "after the next **successful** completion", copy 3 promises "retires on completion", copies 1–2 say nothing about success |
| B6 | "is this a managed sub-agent?" (10 identical copies + 1 divergent) | `lib/incidents.ts:394` omits the `kind === "subagent"` and `managed` tests, so an agent that is a managed sub-agent everywhere else is still offered as a valid delegate target there |
| B7 | is this schedule enabled? | a row whose `enabled` key is **absent** is paused in `standingCounts`, enabled in `scheduleCounts`, and skipped as a wake source in `fleet.ts:251` |
| B8 | schedule job title | the Fleet card prints the raw daemon key, the Schedules table prints the catalogue label |
| B9 | which agents are system | `kind:"system"` with `system` unset is "system" on the Roster and excluded from the Fleet guardians filter |
| B10 | high-impact tools | the Fleet regex matches sixteen substrings, the lockdown list names ten exact tools |
| B11 | dollars → microcents | `usdToMc("0.5x")` is `null`, `usdToMcInput("0.5x")` is `500000000` — the same typo rejected on one surface and silently accepted on the other |
| B12 | effective lifecycle mode (9 copies) | the same profile is "persistent" to `agentLifecycleSummary` and "cycle agent" to `agentTaskContractSummary`, and the Edit form **shows** Persistent while **submitting** `mode:"cycle"` |
| B13 | order of retired agents | oldest-first in `agentGraveyardStats`, newest-first in the Roster graveyard panel |
| A1 | removal cascade preset | see below — the two are currently identical and the difference is **dead code** |
| A3 | identity-only removal sentence | one word ("profile") differs between two panels of the same page |
| A4 | retire sentence | one panel promises it "pauses its direct standing/schedule wakes", the other only that it "stops wake routes" |
| A6 | parsing a config-override line | the detail panel rejects a line with no `=`, the roster form accepts it as a key with an empty value |
| A7 | the 19 removal-impact buckets (4 lists) | the detail copy renames them onto a different wire vocabulary, so a bucket added to one list is silently dropped in the other three |
| A8 | broadcast mailbox counting | one broadcast increments every roster agent's waiting count in the roll-up and counts as one message in the agent's own inbox |
| A9 | which board messages belong to this agent | the Comms trail shows the agent's own broadcasts, the Activity filter drops them |

**Two further pairs the earlier exploration had not named** are also untouched:

- the "is this agent directly callable?" rule — `components/AgentPicker.tsx:104`
  has no system-guardian branch, so a shipped guardian is offered as a delegate
  target there while every other copy classifies it as a system guardian;
- the repair-blocked reason (4 copies in 3 different texts) — only the Roster
  copy names the owner agent, which is the actionable form.

**A1 is not what it was reported to be.** `agentDetailRemovalCascadePreset`
returns `{ workspace: false, ...agentRemovalCascadePreset(mode) }`. The spread
comes **last**, so the `workspace:false` literal is overwritten and the two
presets are byte-identical today. The intent — "the detail view never cleans the
workspace" — is **not in effect**. Deleting the dead literal is behaviour-neutral;
moving it after the spread would change behaviour, so it stays.

**Three real defects were found and are filed here, not fixed here.**

1. **A1's dead `workspace:false`** (above).
2. **B12's form mismatch** — `roster/form.tsx:131` and `:323` compute
   `effectiveLifecycleMode`, turning a selected `persistent` into `cycle` the
   moment `max_cycles > 0`. The coercion is deliberate and named; what is
   missing is that the form never says so — the picker still shows
   **Persistent** (`:376`) and "Max cycles" still reads "0 = unlimited"
   (`:381`), so a user who sets a cycle limit with Persistent selected submits
   `mode:"cycle"` while the UI says otherwise. `form.tsx` is in this slice's
   file set (A5 touched it), so this is named explicitly: the slice changed
   five call sites from `csvList` to `splitCsv` and nothing else in that file.
3. **`agentlive.ts:42` bypasses its own guard** — the `doctor.auto_repair` branch
   reads the agent slug with the raw `stringField` instead of `realAgentSlug`,
   while `:97` and `:205` apply it, so a doctor event whose payload agent is
   `"agent-run-…"` creates a patch entry for a non-agent. `agentlive.ts` **moved**
   in this slice; the asymmetry moved with it unchanged.

**The counts in the previous handoff do not reproduce.** The handoff said
sixteen copy-pairs, "measured in the tree"; a first pass over this tree said
twenty-one; this verification, reading the git object line by line, finds **23
pairs and 71 physical copies** — B6 has ten identical copies plus one divergent
one, B12 has nine, and A7's bucket list is written four times. The "13
feature↔lib / 8 feature↔feature" split does not reproduce either. The numbers
here are the ones with a quoted line behind them.

**One pair is free.** `components/FleetNowBar.tsx:86 isRealAgent` and
`lib/agentlive.ts:199 realAgentSlug` are the same rule and, to the letter,
behaviourally identical — both reject `""`, `agent-run-*` and `run-*`; they
differ only in signature (a type guard against an `""` sentinel). It was left
alone because this slice's scope was the three pairs, and a fourth collapse
would have widened the diff without a reason.

**A note on method.** The verification read **only** the git object at
`ff83fef7`, never the working tree, because a mutation harness was rewriting
eleven files under `frontend/src` while it ran. A working-tree read would have
been able to quote a deliberately corrupted line as evidence.

## 7. What comes next

The Fleet section continues by surface:

1. **V2-3e-5 Agents (Directory) + `Fleet.tsx`**
2. **V2-3e-6 Roster** — the two ledger dialogs close
3. **V2-3e-7 AgentDetail / AgentPage**

The open IA question must be answered before V2-3e-5 touches `nav.tsx`.
