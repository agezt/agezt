# V2-3e-7b — Fleet, part ten: the AgentDetail SHELL moves up into `components/v2/fleet/`

> Every number below was measured on the tree this slice commits, after the
> mutation runs, the residue scan, the rebuild and the measurement — and each
> one has a second, independent witness behind it.

## 1. What was there

V2-3e-7a moved the surface's **rules** up into `lib/` and changed no UI. What
was left in `features/agents/components/AgentDetail.tsx` (965 nonblank) was the
**shell**: the identity header and its action rail, the glance layer (five
legacy `MetricWidget`s), the model card, the Now panel, the six-tab strip, the
fifteen reads folded through one `Promise.allSettled`, and the eight writes.

Three things stop that shell from moving in one piece:

- **R2.** `src/boundaries.test.ts` forbids `components/` and `lib/` from
  importing a feature, so a shell that lived in `components/v2/fleet/` could
  not reach the six panels that still live in
  `features/agents/components/agentdetail/`.
- **Size.** The surface is 16 production files / 6,646 nonblank (7a §1). One
  reviewable PR cannot carry it, and the plan's own O9/O10 rule says so.
- **The strip's accessibility debt** (7a §6.3): a `role="tablist"` whose
  children were plain buttons carrying `aria-pressed` — no `role="tab"`, no
  `role="tabpanel"`, no arrow keys, no roving focus, and nothing pairing a
  trigger with the panel it opened.

## 2. The decisions this slice carried

### D1 — the slice is the SHELL; each of the six panels gets a slice of its own

The scope question was asked and **answered**: this slice moves the shell and
**nothing else**. The six panels stay where they are and move one per slice —
**V2-3e-7c … 7h**. A shell and six panels in one PR is the review nobody can
do; a shell alone is one reviewable change with one failure mode.

### D2 — the shell owns the data

`components/v2/fleet/use-agent-detail.ts` holds the fifteen reads, the live
subscription, every derivation the shell and the panels fold, and the nine
writes. The panels do not read their own feeds: the shell reads once and hands
the fold to whichever panel is open, which is what keeps a tab badge and the
list under it the same answer. A split where each panel read its own feed would
not be a shell and six panels — it would be six shells that disagree about the
counts.

### D3 — the panels are a SLOT, because R2 forbids the other direction

A V2 file may not import a feature, so the shell cannot import the six panels.
It takes a `renderPanel(tab, ctx)` prop instead, and
`features/agents/components/AgentDetail.tsx` — now an **adapter** — renders the
V2 shell and fills the six slots. Each panel slice closes one slot; when the
last one closes, the adapter goes with it (V2-4). The slot is also what makes
the shell testable on its own: `v2agentdetail.test.tsx` renders it with a stub
panel and asks what the shell promises without any panel in the tree.

### D4 — the address needed no change

`#agent/<slug>` already resolves to `AgentPage` in **both** consoles
(`App.tsx:787` renders it for either shell — there is no `v2` branch), so this
slice does not touch `App.tsx`. Because the adapter draws the V2 shell, the
legacy console and the V2 console see the same shell.

### D5 — the accessibility debt is paid here

The strip is a Radix `Tabs` root: six `role="tab"` triggers, a
`role="tabpanel"` per tab, `aria-controls`/`aria-labelledby` pairing, arrow
keys, Home/End and roving focus. A panel that is not open is not in the DOM at
all.

### D6 — the primitives were extended, not duplicated

Four additive changes, no second copy of anything:

- `TabItem.badge` — a count the tab carries;
- `ViewTabs` takes `children` (the panels) and still draws nothing for a
  single-view strip that has no panel to show;
- `ViewTabPanel` — the Radix `Tabs.Content` the 7a evidence said was missing;
- `StatTile` gains `sub`, `pulse` and `trend`, which is what the legacy
  `MetricWidget` carried: the line under the number, the live dot and the
  sparkline. `TrendSparkline` is painted in `currentColor` and takes its tone
  from the value's tone class.

### D7 — the model card is a deliberate UI change

The legacy `components/ModelPicker` modal is replaced by the shared V2
`ModelPicker` with `allowChains`, so the named fallback chains survive. This is
the one place the slice changes what the operator sees rather than where the
code lives, and it is recorded here rather than hidden.

### D8 — `StatTile`'s DOM depth is preserved

The first version wrapped the label in a new element and broke
`v2observe.test.tsx` ("answers the four questions the cockpit asks", which walks
`parentElement.parentElement`). The label's depth is unchanged; the sparkline is
pushed right with `ml-auto` instead.

### D9 — two source lines outside the move

1. The dead `AgentWakeResult` type in `lib/agentdetailshared.ts` is deleted
   (its only "use" was an unused import in the shell this slice replaced; knip
   reported it as the slice's single dead-code finding).
2. The `components/ui/v2/tabs.tsx:TabItem` entry in the
   `viewrows.ratchet.test.ts` ledger **drops**: `TabItem` now has four members,
   so it is no longer a copy of the daemon row the ledger pinned. A ledger that
   kept the entry would be a ledger with a stale tooth.

### D10 — the shell's own event type is the app's, not a copy

The shell subscribes to the live journal through `useEvents`, whose event is
`AgentEvent` (`app/events/events.tsx`) — the browser's view of the daemon's
`JournalGrepResponseEventsItem`, with every member taken from that row. The
shell's own test first declared a hand-written `LiveEvent` for its mock, which
`app/api/viewrows.ratchet.test.ts` correctly refused: a test's mock is still a
second contract, and a mock that promises a shape the provider never delivers
lets the shell be written against the wrong one. The mock now delivers
`AgentEvent`. See §5.1.

## 3. What this slice built

### 3.1 `components/v2/fleet/use-agent-detail.ts` (new, 606 nonblank)

The data machine: the fifteen reads through one `Promise.allSettled` (one
failing endpoint still never blanks the rest), the live nudge (a `doctor.*`
event for this agent re-reads), every derivation the glance layer, the badges
and the panels fold from, and the nine writes — each of which bumps the reads
and tells the caller. It imports no feature: the toasts, the guardian payload
and the capability rules come from `lib/agentshared.ts`,
`lib/rosterguardians.ts`, `lib/agentdetailcapability.ts` and
`lib/agentdetailcomms.ts`.

### 3.2 `components/v2/fleet/agent-detail.tsx` (new, 557 nonblank)

`AgentDetailShellV2` plus the `AgentDetailPanelContext` type it hands the slot.
It draws the identity header and its action rail, the glance layer (five V2
`StatTile`s), the model card, the Now panel, the six-tab strip and the panel
slot. Three pieces came up with it from `agentdetail/shared.tsx` and are private
to the shell now: `TABS`, `StatePill` and `AgentNowPanel` (and
`AgentDetailTabButton`, which the strip's Radix trigger replaced).

### 3.3 The adapter

`features/agents/components/AgentDetail.tsx` went **965 → 217** nonblank. It
renders the V2 shell and fills the six `renderPanel` slots with the panels that
still live under `agentdetail/`. It no longer owns the reads, the strip or the
header.

### 3.4 The tests

**42 tests in `src/v2agentdetail.test.tsx`** (new), **5 in
`components/ui/v2/tabs.test.tsx`** (new) and **4 in
`components/ui/v2/tiles.test.tsx`** (new). `AgentDetail.test.tsx` stays at
**52** and `AgentPage.test.tsx` at **2** — the surface's own tests still render
the real surface through the adapter, so they cover the shell and the panels
together.

The shell's file asks what the shell promises **on its own**: that the strip is
six real tabs and the open panel is announced as one, that a badge is the fold
and not a decoration, that the panels are a SLOT, that a failed read is an empty
list and not a read that never answered, that a refused confirmation writes
nothing — and, as two tests of the file's own shape, that neither V2 file
imports `@/features/` and that `shared.tsx` was left with no second copy of the
strip's pieces.

## 4. The gates

| Gate | What it holds |
|---|---|
| `src/v2agentdetail.test.tsx` (42) | the shell on its own: the strip, the badges, the slot, the folds, the writes, the live nudge, R2 and the no-second-copy rule |
| `src/components/ui/v2/tabs.test.tsx` (5) | the single-view guard, the count inside the trigger, the open-panel-only DOM and the trigger↔panel pairing |
| `src/components/ui/v2/tiles.test.tsx` (4) | the line under the number, the live dot, the sparkline's guard and its tooltip |
| `src/features/agents/components/AgentDetail.test.tsx` (52) | the real surface through the adapter still answers everything it answered |
| `src/features/agents/components/AgentPage.test.tsx` (2) | `#agent/<slug>` still renders the command center |
| `src/agentdetailrules.test.ts` (3) | the 44-rule one-home ledger 7a wrote is untouched |
| `src/boundaries.test.ts` (2) | R2: `components/` and `lib/` import no feature, and the `ALLOWED` list is empty |
| `src/ds.v2.test.ts` (9) | no legacy primitive in the V2 layer, no hand-rolled dialog, no native `<select>` above 6, no `role="menu\|listbox\|switch\|combobox"` |
| `src/tokens.v2.test.ts` (11) | no legacy flat colour name and no raw colour literal in a V2 file |
| `src/app/api/viewrows.ratchet.test.ts` (2) | no hand-written copy of a daemon row, and no stale ledger entry |

## 5. The proof

### 5.1 The mutation table

**76 mutations** over **4 files**, asked of **10 gates** — and the gate set is
the same array for every mutation, because narrowing it per mutation would let
a mutation "pass" by being run against the wrong tests. A harness that cannot
tell its own failure from a catch reports a green run over a red tree, so the
outcomes are separated: `CAUGHT` (a gate's assertion failed **and** the failing
test is the one that owns this rule — its name carries the expected text),
`ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND` and `UNKNOWN`. A crash is
never a catch.

| range | what it breaks |
|---|---|
| 001–040 | `use-agent-detail.ts` — the fifteen reads' folds and their fallbacks, the live nudge, the derivations, the task writes, the generic action, the mailbox wake, the wake, the model save, the isolation save, the schedule pause, the quiet guardian and the enable/retire writes |
| 041–063, 075 | `agent-detail.tsx` — the running test, the state pill, the operational text on three surfaces, the badge fold, the action rail's guards, the glance layer's five tiles and their lines, the model card, the strip |
| 064–068 | `ui/v2/tabs.tsx` — the single-view guard, the badge, the panels, the panel pairing and the strip's accessible name |
| 069–074 | `ui/v2/tiles.tsx` — the line under the number, the live dot, the sparkline's guard, its paint, its tone and the tooltip |
| 076 | `use-agent-detail.ts` — the confirmation's **refusal** arm |

Four mutations carry an `nth`, because the literal they break is drawn twice:
`m042` and `m075` are the two sites of the operational text (the pill, and the
Now panel), and `m066` / `m067` are the two sites of the panel wiring in
`tabs.tsx`. Mutating the wrong one would report a catch for a surface no test
looks at, so the report carries both the occurrence count and the chosen index.

**Run A is a discovery run and is not the measurement.** It came back
**44 CAUGHT, 6 UNKNOWN and 25 ESCAPED** over 75 mutations, and both of the last
two numbers are findings rather than noise:

- The **6 UNKNOWN** are a **harness-table defect**, not a tree defect: the rule
  was held, but not by the test the table named. The report carries every
  failing test, so each `own` was corrected from evidence rather than from a
  second guess.
- The **25 ESCAPED** split in two. **One (m034) turned out to be an EQUIVALENT
  mutation** — `guardianQuietPolicyPayload` never reads `profile.system`, so
  `{ ...profile, system: true }` and `profile` build the same payload and the
  mutation could only ever escape. Its escape says nothing about whether a
  witness existed, so the table now breaks what the call actually does (the
  payload) instead. The other **24 are rules that were written down and nothing
  held them.**

**Twenty-five witnesses were written because of that, and the evidence says so
rather than implying the rules were held all along** — 24 for the escaped rules
and one for the confirmation's refusal arm, which no mutation in the original
table asked about at all. Each is named after the rule it holds, so the harness
can tell a catch from a crash.

**One more mutation (m076) was added for the same reason**: the table broke
"a confirmed action asks first" but never broke "a refused confirmation writes
nothing", so that arm had no witness and no mutation.

**The 32 mutations whose table row or `own` changed were re-run on their own
before the full runs**: 32 of 32 caught, so a corrected table was not carried
into a 76-mutation run untested.

### 5.2 The first comparable pair was WRONG, and the reason is recorded

The first B/C pair reported **76/76 CAUGHT** twice — and the two reports were
**not** the same bytes. Two separate defects sat underneath that, and neither
was visible in the verdict column:

1. **The report was not deterministic.** The `Hits` column lists every failing
   test in the order vitest reported them, which is worker-completion order and
   not stable between two runs of the same tree. `m067` and `m068` differed
   between the two runs in the ORDER of their hits, with the same set, the same
   `Class`, `Occ`, `Which` and `By`. A pair that disagrees cannot confirm each
   other, and "the two runs agree" was a claim about vitest's scheduling rather
   than about the code.

2. **One of the ten gates was RED during both runs.** `v2agentdetail.test.tsx`
   declared a hand-written `LiveEvent` that copies the daemon's
   `JournalGrepResponseEventsItem` by hand, so
   `app/api/viewrows.ratchet.test.ts` failed — and because that file is one of
   the ten gates, **its failure appeared in the `Hits` column of all 76 rows of
   both reports** (verified: 76 of 76 rows in the pre-fix reports carry it).
   The verdicts were still right — an unrelated hit does not disturb an `own`
   match — but the pair had been measured on a tree whose gate set was not
   green, which is exactly the thing the residue scan exists to refuse.

Both were fixed and the pair was re-run from scratch. **The harness now sorts
the hit list ORDINALLY by file, then by test name**, before anything is read
out of it, so `By`, `Detail` and `Hits` all come from the same deterministic
sequence. The comparison is ordinal on purpose: PowerShell's default string
comparison is culture-aware and case-**in**sensitive, so a sort built on it
would call two different test names equal and leave their relative order to
chance.

**The fix was probed, not assumed.** `.temp_files/v2_3e7b_sort_probe.ps1` lifts
`Sort-Ordinal` and `Sort-Hits` out of the harness's own AST — the real
functions, not a retyped copy — and asks seven things: that the edited harness
still parses, that both helpers are present, that a shuffled list comes out
ordered, that the order is ordinal (`Zeta` before `alpha`, which a
culture-aware comparison reverses), that the two orders really do disagree,
that hits sort by file then name, and **that the unsorted input was not already
in order** — without that last check the probe would be reading a list that was
sorted to begin with and would prove nothing. **The probe's first run failed,
and for a real reason**: `ArrayList.Sort` takes an `IComparer` and not a
`Comparison` delegate, so the harness would have crashed on the first mutation
of the next run. That is what a probe is for.

**Runs B and C are the comparable pair, and they confirm each other without
anyone reading them.** Run B (745 s) and run C (710 s): **76 mutations, all
caught with the expected assertion, run twice, and the two reports are
byte-identical** — SHA-256
`9F392E358463997FCB6052934E47B9BC9A84C931F1C53D6F317DE3449A59E7B7`, 48,496
bytes each, **0 lines differing of 76** under an ordinal comparison. The
reports carry no timing, so the only thing that may differ between two
identical runs is nothing at all. Both reports carry `CAUGHT=76` and no other
class.

### 5.3 The residue scan

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence. `.temp_files/v2_3e7b_residue_scan.ps1` asks the
**tree**: the four mutated files compared **byte for byte** against a baseline
captured **before** the runs, plus the file set under `frontend` against the
exact set captured at the same moment, the ten gates, and the whole frontend
typecheck.

**A probe shows it bites.** A pristine scratch tree passes (exit 0); a one-line
leftover is rejected **on the right file** — `m060` in
`src/components/v2/fleet/agent-detail.tsx`, `m064` in
`src/components/ui/v2/tabs.tsx`, `m035` in
`src/components/v2/fleet/use-agent-detail.ts` (a **same-length** replacement,
which is why the comparison is byte-level and not a size check) and `m072` in
`src/components/ui/v2/tiles.tsx`.

**The scan was run after runs B and C**: 4 files compared, 13 frontend file-set
lines before and 13 now, the gate set green, the typecheck clean — **NO
RESIDUE**, twice.

### 5.4 The bundle

`kernel/webui/dist` is committed, and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

**155 → 155 files, 2,941,224 → 2,944,366 bytes (+3,142).** No file appeared or
vanished. Chunks are paired by **prefix**, because Vite renames a chunk whose
content changed and a path comparison would report a cascade and say nothing
about size: **153 prefixes, 137 identical in size, 16 changed.**

| prefix | before | after | delta |
|---|---|---|---|
| `assets/AgentDetail.js` | 149,915 | 151,712 | **+1,797** |
| `assets/tiles.js` | 1,748 | 2,593 | **+845** |
| `assets/index.css` | 139,111 | 139,345 | **+234** |
| `assets/index.js` | 219,117 | 219,330 | **+213** |
| 12 further prefixes | — | — | +1 … +10 each |

The two prefixes that carry more than one chunk are unchanged in total
(`assets/oversight.js` 16,502 → 16,502 and `assets/sandbox.js` 13,049 →
13,049).

**The rebuild reproduces the bundle byte for byte**: a second `npm run build` on
the tree produced **155 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of the
git object at `2f0d6904` and never from a remembered number. Two independent
implementations — PowerShell with .NET file IO, and Node with `git show` + `fs` —
agree on every row and on the total.

**8,297 → 9,498 nonblank (+1,201).** Split by what it is:

- **production code: +389**
- **tests: +812**

| file | before | after | delta |
|---|---|---|---|
| `components/v2/fleet/agent-detail.tsx` *(new)* | 0 | 557 | +557 |
| `components/v2/fleet/use-agent-detail.ts` *(new)* | 0 | 606 | +606 |
| `components/ui/v2/tabs.tsx` | 80 | 129 | +49 |
| `components/ui/v2/tiles.tsx` | 144 | 220 | +76 |
| `features/…/AgentDetail.tsx` | 965 | 217 | **−748** |
| `features/…/agentdetail/shared.tsx` | 514 | 368 | **−146** |
| `lib/agentdetailshared.ts` | 255 | 250 | −5 |
| `src/v2agentdetail.test.tsx` *(new)* | 0 | 615 | +615 |
| `components/ui/v2/tabs.test.tsx` *(new)* | 0 | 96 | +96 |
| `components/ui/v2/tiles.test.tsx` *(new)* | 0 | 56 | +56 |
| `features/…/AgentDetail.test.tsx` | 2,313 | 2,354 | +41 |
| `features/…/AgentPage.test.tsx` | 131 | 134 | +3 |
| `app/api/viewrows.ratchet.test.ts` | 259 | 260 | +1 |
| the six panel files, `AgentPage.tsx`, `capability.tsx`, `comms.tsx` | 3,636 | 3,636 | **0** |
| **TOTAL** | **8,297** | **9,498** | **+1,201** |

**This slice adds lines, and the evidence says so rather than hiding it behind
the move.** 1,163 nonblank lines arrived in `components/v2/fleet/` and 894 left
`features/`, so production code is **+389**; the other **+812** is test code
that did not exist before — 615 lines of the shell's own file, 96 and 56 for
the two primitives, and 45 across the three existing test files.

**The panels are a measured zero, not a promise.** All six panel files,
`AgentPage.tsx`, `capability.tsx` and `comms.tsx` are byte-for-byte the same
line count as at the base, which is what "the panels did not move in this
slice" means when it is checked instead of asserted.

### 5.6 The tree

**The frontend gates.**

| gate | result |
|---|---|
| `npm run typecheck` | clean |
| `npm run deadcode` (knip) | `{"issues":[]}` |
| the 10 gate files, targeted | **10 files / 132 tests**, all passing |
| full vitest (`vitest run --maxWorkers=2`) | **207 files / 2,310 tests**, all passing |
| `webui-e2e` (real daemon, committed bundle, headless chromium) | **133 of 134 passing**; the one failure is pre-existing on the base tree — §5.7 |
| dist rebuild | all **155** files reproduced byte for byte |

The full-suite count was **measured twice by two different readings of one
report**, not derived: the JSON reporter's `numTotalTests` says 2,310 and the
assertion arrays summed by hand say 2,310. The file count is
`testResults.Count` — **207** — and **not** the reporter's
`numTotalTestSuites`, which says 808 and counts something else; reading the
wrong field would have put a number four times too large into this document.

**Where the tests came from is measured too.** The three new files carry
**42 + 5 + 4 = 51** tests, and the base tree's full suite was 2,259 — which is
2,310 to the test. `AgentDetail.test.tsx` is still 52 and `AgentPage.test.tsx`
still 2, so **no existing test file gained or lost a test in this slice.**

**The Go-side gates**, all green: `gofmt -l cmd internal kernel plugins sdk
tools`, `go vet ./...`, `go build ./...`, `go test ./tools/openapi/`,
`staticcheck ./...` (on the pinned `go1.27.1`, which is the only toolchain the
pinned staticcheck can read), `structure-md -check -out
.project/STRUCTURE.generated`, `archcheck`, `bodydoor`, `deadcodecheck`,
`depscheck`, `sdkgen -check`, `changelog-lint`, `docclaimscheck -base
origin/main` and `docsindex`.

**gitleaks** was asked two different questions, and the two are kept apart.
Over the three trees this slice touches, as a **filesystem** scan
(`detect --no-banner --redact --no-git -s <tree>`, which is the only form that
sees the new uncommitted files): `frontend/` 5.91 MB, `architecture/` 7.43 MB,
`docs/` 1.69 MB — **no leaks found** in any of them. Over the whole history with
CI's own command (`detect --no-banner --redact -s . -b .gitleaks-baseline`):
**3,069 commits, 471.60 MB, no leaks found**.

**The first attempt at the per-tree scans was wrong, and the way it was wrong is
recorded.** Passing `-s <tree>` *without* `--no-git` does not restrict a history
scan: all three runs reported the same 3,069 commits and the same 471.60 MB,
which is the whole repository printed three times. A scan that answers three
different questions with one number has not asked three questions. Without the
baseline the whole-history scan reports the **23** findings the baseline already
carries; with CI's command it reports none.

### 5.7 The gate this slice MISSED, and the two failures it exposed

**The first CI run of this slice was RED, and two separate mistakes let it get
that far.** Both are recorded here rather than quietly repaired, because the
second one is the kind that reports success.

**1. `webui-e2e` was not in the local gate list.** Every other gate CI runs was
asked locally before the push — the ten mutation gates, the full vitest suite,
knip, typecheck, the dist rebuild, the fourteen Go-side gates and gitleaks — but
not the Playwright suite that drives the committed `go:embed` bundle in a
headless browser against a real daemon. A local gate list may not be a subset of
the gates CI runs, and this one was.

**2. The script that waited for CI reported a false GREEN.** It read
`gh api … --paginate` straight into `$runs` without `ConvertFrom-Json`. `gh`
writes JSON *text*, so `$page.check_runs` was `$null` and `$runs` became a
one-element array holding `$null` — which the script printed as `total = 1` with
an empty name and then concluded `ALL 1 CHECK RUNS ARE GREEN`, over a tree whose
`webui-e2e` was **failing**. The independent check (the `check-runs` API plus the
workflow-run list) showed the truth: **24 check runs, 23 green, 1 red**. The
replacement refuses to conclude anything when the parse yields no check runs,
cross-checks the count against the API's own `total_count`, and requires the
workflow runs themselves to be completed.

**The real failure was this slice's own, and it is fixed.** `webui.spec.ts`
asked for `getByRole("button", { name: /Wiring/ })` — the role the legacy strip
carried. V2-3e-7b made the strip a Radix `Tabs` root (D5), so its triggers carry
`role="tab"`, and the locator timed out on all three retries. The assertion is
**corrected, not weakened**: `role="tab"` is the role the facet strips in the
same spec already assert, and asking for it claims the accessibility contract
instead of merely claiming something clickable. `webui.spec.ts` passes on this
slice's tree (6.3 s).

**The second failure is NOT this slice's, and that is proven rather than
assumed.** `v2-council.spec.ts:199` fails because the shared model picker dialog
does not close on `Escape`. The same spec was run against **the base tree's own
SPA** — binaries built from `e10609b0`, which embed the base
`kernel/webui/dist` — and it fails **identically there**:

| test | this slice's SPA | the base tree's SPA (`e10609b0`) |
|---|---|---|
| `webui.spec.ts:38` | **passes** | fails — the base strip has no `role="tab"` |
| `v2-council.spec.ts:199` | fails | **fails, the same way** |

The first row proves the fix belongs to this slice: the assertion this slice
added cannot be satisfied by the base SPA. The second row proves the council
failure does not belong to it: it is the same failure with or without this
slice. CI reports that test as **flaky** — it passes on retry — which is why
`webui-e2e` has been green on `main` while the test fails on a single attempt.

**It is filed, not fixed.** The council seat editor's model picker is not part of
this slice, and a slice whose promise is "the shell moved" does not repair an
unrelated dialog's `Escape` handling on the way past.

## 6. What did not change

- **The six panels did not move.** They are the next six slices (7c … 7h), and
  §5.5 measures that they are the same size they were.
- **The council seat editor's model picker does not close on `Escape`**
  (§5.7). Proven pre-existing — it fails identically against the base tree's
  own SPA — and masked in CI by the retry that makes it read as flaky. It
  belongs to the Council surface, not to this slice.
- **`nav.tsx` is untouched** — the IA question from V2-3e-4 is still open.
- **No CHANGELOG entry** — V2 slices have none in the current practice.
- **No legacy primitive is imported by the V2 layer**, and
  `components/ui/feedback` remains the single exception the strangler allows.

### Documentation rows corrected here, and why they are in this slice

Four rows of the `features/agents/components/agentdetail/` table in
`architecture/11-frontend-console.md` described code that had not been there
since **V2-3e-7a**. One of them named a **file that no longer exists**
(`agentdetail/lifecycle.tsx`, deleted whole by 7a), two described rules that 7a
moved up to `lib/`, and the fourth — `shared.tsx` — is a file **this slice
changed**, so its row was going to be rewritten anyway. All four are corrected
here, in the same slice, and this is recorded rather than slipped in:

| row | was | now |
|---|---|---|
| `agentdetail/lifecycle.tsx` | "Pure lifecycle/removal/repair summary helpers." | **removed** — 7a deleted the file |
| `agentdetail/capability.tsx` | "Pure capability/permission helpers (…) " | `WorkflowToolAccessCard` only; the helpers are in `lib/agentdetailcapability.ts` |
| `agentdetail/comms.tsx` | "`CommsTab` (…) + mailbox wake/priority helpers." | `CommsTab` and its lineage; the helpers are in `lib/agentdetailcomms.ts` |
| `agentdetail/shared.tsx` | row types, `DetailTab`/`PRIMARY_TABS`, `StatePill`, `AgentNowPanel`, `editableAgentProfile` | the eight widgets the panels still share; the vocabulary is in `lib/agentdetailshared.ts` and the strip's pieces are private to the V2 shell |

**No code changed for any of this.** A documentation table that lists a deleted
file and attributes moved rules to the file they left is a second, wrong map of
the tree, and leaving it because "the slice that broke it already merged" is
how a map stops being worth reading.

## 7. What comes next

**V2-3e-7c … 7h — the six panels, one per slice.** Each closes one `renderPanel`
slot in the adapter; when the last one closes, `features/agents/components/AgentDetail.tsx`
goes with it and the surface is V2 end to end. The shell already hands every
panel its data through `AgentDetailPanelContext`, so a panel slice is a
presentation change and not a data change.

The accessibility debt 7a filed is paid for the strip. What is still filed from
that list: **nested interactive controls in `Overview.tsx`** and **a native
`<select>` in `MindTab.tsx`** — both belong to the panel that carries them, and
both move with their panel.
