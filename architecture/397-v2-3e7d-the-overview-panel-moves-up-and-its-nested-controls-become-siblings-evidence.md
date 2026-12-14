# V2-3e-7d — Fleet, part twelve: the second of the six panels moves, and the nested control is paid

**Slice.** `arch/w2-dispatch` → `main`, one PR. Base `ab087f8d` (V2-3e-7c's head, which is
`main`'s tree after `fc691a1a`).

**What this slice is.** V2-3e-7b turned the six AgentDetail panels into `renderPanel`
slots; V2-3e-7c closed the first (`model`). This one closes the second (`overview`):
`features/agents/components/agentdetail/Overview.tsx` (348 nonblank) moves up to
`components/v2/fleet/agent-overview-panel.tsx` on the V2 primitives, and the debt 7a
FILED against that file — a `role="button"` span nested inside a `<button>`, twice — is
paid by rebuilding the two strips as containers with sibling controls.

## 1. What was there

At `ab087f8d` the Overview tab is one file, `Overview.tsx`, 359 lines / 348 nonblank, with
a single export (`Overview`). It is the tab the surface opens on, and it carries the
declutter law the whole Command Center was built on: the header already holds the glance
metrics, so this tab holds only what an operator would ACT on.

It reached into five feature modules for the pieces it drew:

| what | where it lived | what happened to it |
| --- | --- | --- |
| `TriggerChip` | `features/agents/components/Fleet.tsx` | **moved up** to `components/ui/v2/trigger-chip.tsx`, with `TRIGGER_ICON` |
| `taskGroupSummary`, `taskStatusTone` | `features/agents/components/agentdetail/tasks.tsx` (private) | **moved up** to `lib/agentdetailtasks.ts` |
| `BudgetBar` | `features/agents/components/agentdetail/shared.tsx` | **deleted** — the rule goes into the panel |
| `OperationalTaskList` | `features/agents/components/agentdetail/tasks.tsx` | **deleted** — the panel draws its own |
| `LifecycleInterventionPanel` | `features/agents/components/agentdetail/LifecyclePanel.tsx` | **not moved** — arrives as a slot |

`agentLifecycleSummary` / `agentHierarchySummary` needed no move at all: they already live
in `lib/rosterpassports.ts` since V2-3e-5's split, and `Roster.tsx` only re-exported them —
so the panel imports the rule, not the feature.

The debt, verbatim, from `Overview.tsx:190-212` and `:248-270`:

```tsx
<button onClick={() => onView("wiring")} className="…">
  …
  <span
    role="button"
    tabIndex={0}
    onClick={(e) => { e.stopPropagation(); openIncident(…) }}
    onKeyDown={(e) => { if (e.key !== "Enter" && e.key !== " ") return; … }}
  >
    latest for {escalation.latest.source_agent}
  </span>
</button>
```

Two controls, one inside the other. `ds.v2.test.ts` had no tooth for `role="button"` (its
interactive-role rule named `menu|listbox|switch|combobox`), so the debt was invisible to
every gate — which is why 7a could FILE it and no slice was forced to pay it.

## 2. The decisions this slice carried

### D1 — a moved panel may still BORROW one fold, and the slot says so in the type

The Overview panel's last section is `Advanced → LifecycleInterventionPanel`: 474 nonblank
of its own reads, its own `/api/agents/impact` refetch and its own destructive
confirmations. V2-3e-7b's rule is that a decision surface and a destructive surface do not
ride the same slice, so the form stays and the panel takes it as a `ReactNode`:

```ts
export type AgentDetailPanelSlots = {
  lifecycle?: ReactNode;
};
```

The shell builds it from the same `ctx` the panels are handed —
`const slots = { lifecycle: renderLifecycle?.(ctx) }` — so the caller's fold and the shell's
read are one answer rather than two. A thunk on the context was rejected: `ctx` would have
had to reference itself, and the shell would then be calling into the caller once per
render anyway. The slice that moves the form deletes the slot, and a slot nobody fills is a
compile error.

### D2 — the debt is paid by SIBLINGS, not by re-labelling the span

The obvious repair — `<span role="button" tabIndex={0} onKeyDown>` → a real `<button>` —
keeps the nesting: a `<button>` inside a `<button>` is invalid HTML, and jsdom will render
it while the browser reshapes the tree. So the strip is a container now, and the two
destinations are siblings:

```tsx
<div className={STRIP_FRAME[tone]}>            {/* inert */}
  <Icon aria-hidden />
  <div className="min-w-0 flex-1">
    <button type="button" onClick={onOpen}>    {/* title + detail */}
    {link && <button type="button" onClick={link.onOpen}>{link.label}</button>}
  </div>
  <div className="ml-auto …">{trailing}<ChevronRight aria-hidden /></div>
</div>
```

`AttentionStrip` (two destinations: escalation, repair) and `HeadlineStrip` (one: the last
failure, an unhealthy agent) are the two shapes, and both are ordinary buttons — so Space
and Enter are the browser's job instead of an `onKeyDown` re-implementation.

### D3 — a tone is a NAME, not a class string

`taskStatusTone` returned `bg-bad/10 text-bad` from inside the rule, which is exactly why
the rule could not move: it spoke the legacy colour vocabulary. It returns
`"neutral" | "accent" | "good" | "bad"` now. The V2 badge has a `tone` prop for it; the
legacy board keeps a four-entry map beside the markup that speaks that vocabulary
(`LEGACY_TASK_TONE` in `tasks.tsx`), and `agentdetailrules.test.ts` holds the rule to one
home.

### D4 — the one behaviour change, stated

The old pair disagreed about whitespace: `taskGroupSummary` used
`(status || "todo").trim().toLowerCase()`, `taskStatusTone` used `(status || "todo").toLowerCase()`.
A task stored as `" blocked "` was therefore **counted** as blocked and **painted** as a
plain todo. Both normalise through one private `taskStatusWord` now, so the summary's count
and the row's tone are the same answer. This is a fix, it is visible on two surfaces (the
V2 queue and the Mind board), and it is pinned by
`lib/agentdetailtasks.test.ts` → "tones a status the summary counts, whitespace and all".

### D5 — the chip moves WHOLE, with its icon map

`TriggerChip` alone would have been a move in name only: three surfaces draw the seven
modes, and the fleet card's drill-in (`Fleet.tsx:431`) switches on the same
`TRIGGER_ICON`. Both move to `components/ui/v2/trigger-chip.tsx`, and `ds.v2.test.ts` gains
the second instance of the "one implementation" pattern it already used for the approvals
bell: exactly one `trigger-chip.tsx`, and exactly three files import it (the panel, the
fleet card, the Wiring tab).

### D6 — two exports are DELETED rather than moved, and that is the point

`BudgetBar` and `OperationalTaskList` each had exactly one caller — this panel. A rule with
one caller follows the caller up (`D3`); a widget with one caller belongs to that caller.
So `BudgetBar` becomes a local `BudgetMeter` in the panel with the rule unchanged (a
ceiling of zero or none is "uncapped", the bar is clamped at 100%, over the ceiling the
fill and the number go red), and the compact queue becomes a local `TaskQueue`. The
`compact` prop of `TaskGroup` went with it, because its only `true` caller was
`OperationalTaskList`.

This also keeps `knip` honest: a moved export with no importer is dead code, and both of
these would have been.

### D7 — the ring closes in three places

`OpenPanelTab = Exclude<DetailTab, "model" | "overview">` (four tabs left), `MOVED_PANELS`
draws `overview` itself, and the adapter's switch loses its `overview` case while gaining
one `renderLifecycle` function. The adapter is now 118 → 120 nonblank: the panel moved out
(20 nonblank of props and a switch case) and the lifecycle fold moved in (13 nonblank).

### D8 — the gate grows a tooth it was missing

`ds.v2.test.ts`'s hand-rolled-interactive rule gains `button`, held over the migrated
surfaces. It could not have been added before this slice honestly (the debt existed), and
it can be added now because the only occurrence in the whole tree was the one this slice
deleted: `grep -r 'role="button"' src/components` returns nothing.

## 3. What this slice built

### 3.1 `components/v2/fleet/agent-overview-panel.tsx` (new)

The panel, on the V2 tokens: the graveyard band, the failure/unhealthy headline, the
trigger band, the two budget meters, the two attention strips, the operational queue, the
identity card (`DetailRow`), the borrowed lifecycle fold and the roster hand-off. Its props
are NARROWER than the legacy panel's: `memory`, `skills`, `schedules`, `mailboxMessages`,
`busy` and `onLifecycleChanged` are gone, because only the lifecycle form ever read them
and the caller now builds that form itself. Six fewer props on a panel is the shape of the
move: the panel draws its tab, and the caller draws what it has not given up yet.

### 3.2 `components/ui/v2/trigger-chip.tsx` (new)

`TRIGGER_ICON` (seven modes) and `TriggerChip`, on `bg-surface-sunken` / `text-ink-secondary`,
with the icon `aria-hidden` because the `mode · label` pair is already the title.

### 3.3 `lib/agentdetailtasks.ts` (new)

`taskGroupSummary` and `taskStatusTone` (plus the private `taskStatusWord`), one home for
the two layers that print them.

### 3.4 The shell, the adapter and the deletions

| file | change |
| --- | --- |
| `components/v2/fleet/agent-detail.tsx` | `AgentDetailPanelSlots`, the `overview` case of `MOVED_PANELS`, the `renderLifecycle` prop, `OpenPanelTab` narrowed |
| `features/agents/components/AgentDetail.tsx` | the `overview` case deleted, `renderLifecycle` added |
| `features/agents/components/agentdetail/Overview.tsx` | **deleted** |
| `features/agents/components/agentdetail/shared.tsx` | `BudgetBar` deleted |
| `features/agents/components/agentdetail/tasks.tsx` | `OperationalTaskList` deleted, `compact` deleted, the tone read from `lib/` |
| `features/agents/components/Fleet.tsx` | the chip and the icon map imported instead of defined |
| `features/agents/components/agentdetail/TriggersTab.tsx` | the chip imported from the primitive |

### 3.5 The tests

| file | what it holds |
| --- | --- |
| `components/v2/fleet/agent-overview-panel.test.tsx` (new, 30 tests) | the panel's words and destinations, the two strips' sibling shape, the budget rule, the queue's tones, the identity rows, the borrowed fold, R2 |
| `components/ui/v2/trigger-chip.test.tsx` (new, 4 tests) | an icon for all seven modes, the `mode · label` title, `aria-hidden` |
| `lib/agentdetailtasks.test.ts` (new, 9 tests) | the summary's order and counts, the tone names, the whitespace fix |
| `src/v2agentdetail.test.tsx` (49 → 51) | the shell draws `overview` itself, hands it the fold, and passes the lifecycle slot through |
| `features/agents/components/AgentDetail.test.tsx` (72) | unchanged in count; the mind board now also asserts the shared tone |

The shell's test helper grew one line of policy: `shell()` steps onto a caller-owned tab
whenever the test supplied its own `renderPanel`, because the tab the shell opens first is
no longer a slot. The alternative — 13 edits, one per test — would have put the same
sentence in 13 places.

## 4. The gates

Same set of 14 for every mutation, the same set the residue scan re-runs:

```
src/components/v2/fleet/agent-overview-panel.test.tsx
src/components/ui/v2/trigger-chip.test.tsx
src/lib/agentdetailtasks.test.ts
src/v2agentdetail.test.tsx
src/components/v2/fleet/agent-model-panel.test.tsx
src/features/agents/components/AgentDetail.test.tsx
src/features/agents/components/AgentPage.test.tsx
src/features/agents/components/Roster.test.tsx
src/agentdetailrules.test.ts
src/boundaries.test.ts
src/ds.v2.test.ts
src/tokens.v2.test.ts
src/components/ui/v2/rows.test.tsx
src/app/api/viewrows.ratchet.test.ts
```

Every CI gate the frontend runs is in here; the local set is not a subset of CI's.

## 5. The proof

### 5.1 The mutation table

**56 mutations** over **6 files**, asked of the **same 14 gates for every mutation** —
narrowing the set per mutation would let a mutation "pass" by being run against the
wrong tests. Classes are separated because a harness that cannot tell its own failure
from a catch reports a green run over a red tree: `CAUGHT` (an assertion failed **and**
the failing test is the one whose name carries this rule), `ESCAPED`, `BUILDERR`,
`NO-TESTS`, `BAD-COMMAND`, `UNKNOWN`. A crash is never a catch.

| range | file | what it breaks |
|---|---|---|
| m001–m037 | `agent-overview-panel.tsx` | the failure headline's title and its two destinations (the run's row on Activity, the tab), the run name, its clip and the `—` an unnamed failure gets, the unhealthy branch and the state it must not speak for, the trigger band and the "manual / delegated only" sentence it prints when nothing triggers, the budget meter (the cap, the clamp, the red, the `uncapped` label), the escalation strip (its count, its plural, and the incident ROOT it opens), the repair strip (the `failed | queued | inflight` rule and the sentence that explains it), the queue (the summary, its empty case, the toned rows), the fallbacks band, the trust ceiling and its `(routing default)`, the memory scope, the graveyard band (its date and its reason), the identity rows (task type, workdir) and the roster hand-off |
| m038–m042 | `ui/v2/trigger-chip.tsx` | two arms of the seven-mode icon map, the `mode · label` title, the label's span, and the lookup itself |
| m043–m049 | `lib/agentdetailtasks.ts` | `COUNTED`'s four statuses, the trim that makes `" blocked "` one word, three `case` arms and the `default`, the empty summary, and the join |
| m050–m052 | `agent-detail.tsx` | the `slots` object the shell builds from `ctx`, the `lifecycle` hand-off to the panel, and the `triggers` it is handed |
| m053 | `AgentDetail.tsx` | the `Advanced` label the caller wraps its own lifecycle form in |
| m054–m056 | `agentdetail/tasks.tsx` | `LEGACY_TASK_TONE`, the board's read of it, and the summary the board's header prints |

`m008` carries `nth=1` of `occ=2`: `onView("diag")` is drawn by both attention strips,
and mutating the wrong one would report a catch for a surface the test does not look
at. The report carries the occurrence count (`occ=2`) and the chosen index beside every
row — 55 rows are `occ=1`, one is `occ=2`.

**Run A is a discovery run and is not the measurement.** This slice's first full run
(**57** mutations, 815 s) came back **55 CAUGHT / 1 ESCAPED / 1 UNKNOWN**, and both
non-catches were the table's fault rather than the code's:

- `m028` (`agentScope(slug, profile.memory_scope)` → `slug`) was UNKNOWN because its
  `own` named the wrong test. The report showed it dropping **two** tests, and the
  witness is the panel's own "prints every stored fact exactly once".
- `m041` (the chip's `aria-hidden`) ESCAPED, and it is **EQUIVALENT**: `lucide-react`
  renders `aria-hidden="true"` on every icon itself, so removing the attribute from our
  markup changes nothing a browser sees. It is recorded here and dropped from the
  table, not counted as a gap — and the attribute stays in the source, because an
  accessibility guarantee is not delegated to a library default. The ids after it were
  renumbered, so the table has no hole.

### 5.2 Runs B and C

Run B (**715 s**) and run C (**690 s**): **56 mutations, all caught with the expected
assertion, run twice, and the two reports are byte-identical** — SHA-256
`EA2EFA5A2687ABC125C0D560761795610D855961DAE494246E779CD45011B6C2`, **20,202 bytes each,
0 lines differing of 56**. Both reports carry `CAUGHT=56` and no other class, and all 56
ids in the table appear exactly once. The reports carry no timing, so the only thing that
may differ between two identical runs is nothing at all.

**This is the THIRD pair, and the two that were discarded are recorded.** All three pairs
came out byte-identical — each correction touched something no gate names, so the reports
never wavered. What changed every time was the **tree the pair described**:

1. **Pair 1** (B 725 s / C 702 s) — the residue scan then rejected the tree: `tsc --noEmit`
   reported `TS2741` twice at `agent-overview-panel.test.tsx:149-150`, the trigger-band
   fixture omitting `needs`, which `FleetTrigger` requires. Vitest never sees it (it does
   not typecheck), the six mutated files compared byte-for-byte clean and the file set
   matched, so nothing about the *runs* pointed at it — the **scan** did, which is the
   reason the scan runs a typecheck and not only a file comparison. The fixture got its two
   `needs` strings; because that file is one of the fourteen gates, the pair was repeated.
2. **Pair 2** (B 778 s / C 737 s) — `knip` then rejected the tree: `AgentDetailPanelSlots`
   was exported and imported nowhere. Dropping the `export` changed a **mutated** file
   (three mutations target it), so this pair was repeated too.
3. **Pair 3** — the numbers above, on the frozen tree, with the residue baseline
   re-captured first.

**The failure mode 7b found is absent here, and it was looked for.** In 7b a gate was RED
for the whole run, so its failure appeared in the `Hits` column of **every** row. Here the
`Hits` column was read across all 56 rows: **49 distinct failing tests, the most frequent
appearing in 6 rows, none in all 56**, and no row with an empty `Hits` column. A green
verdict over a set that contains a permanently red gate would have shown up as one test in
every row.

### 5.3 The residue scans

The harness restores the tree in `finally`, which is the harness's word about itself and
not evidence, so the **tree** is asked: the six mutated files compared **byte for byte**
against a baseline captured **before** the runs, the file set under `frontend` compared
against the set captured at the same moment, the 14 gates, and the whole frontend
typecheck.

Three scans ran on the reported tree — **after run B**, **after run C**, and **once more by
hand on the finished tree**. All three printed `compared 6 file(s) against the baseline`,
`frontend file set: 17 line(s) before, 17 now`, `NO RESIDUE — the tree is the tree the
gates were asked about`, and exited 0. The hand run takes **15.0 s**, so the gap between
one run's report and the next run's first mutation is long enough to hold a scan that also
runs the typecheck.

**The baseline was re-captured before this pair, and that is why the scan can be
believed.** Both corrections landed after pair 2, so a baseline from before them would have
reported them as residue — correctly. The fix is to capture the tree the runs **start
from**, not to widen the comparison until it stops complaining.

The seventeen files in the file set are exactly this slice's, so no file appeared or
vanished under the runs.


### 5.4 The bundle

`kernel/webui/dist` is committed and CI rebuilds it on Linux and requires the tree to be
unchanged, so the bundle is measured on the tree this slice commits.

**155 → 155 files, 2,944,049 → 2,944,378 bytes (+329).** No file appeared or vanished.
Chunks are paired by **prefix**, because Vite renames a chunk whose content changed:
**153 prefixes, 150 identical in size, 3 changed, 81 paths hash-renamed.**

| prefix | before | after | delta |
|---|---|---|---|
| `assets/Agents.js` | 17,996 | 31,819 | **+13,823** |
| `assets/AgentDetail.js` | 151,282 | 138,053 | **−13,229** |
| `assets/index.css` | 139,345 | 139,080 | **−265** |

The two prefixes that carry more than one chunk are unchanged in total
(`assets/oversight.js` 16,502 and `assets/sandbox.js` 13,049).

The two JavaScript rows are a **trade between chunks**, not 13 KB of new code, and the
measurement says so twice:

- The panel's own sentence — `manual / delegated only`, printed only when nothing triggers
  — resolves in **exactly one** file under `dist/assets`, `AgentDetail-*.js`. A copy in
  `Agents.js`, the chunk that grew, would have been a second hit.
- The fleet chunk's own **string table** gained exactly what a code split adds: two
  dynamic-import edges (`./feedback-…js`, `./agentdetail-…js` — the second is a chunk that
  did not exist before) and the literal `aria-hidden`. Vite moved a group of modules into
  the new `agentdetail` chunk, and the two sizes are that redistribution. The total is
  **+329 bytes**.

**The rebuild reproduces the bundle byte for byte**: a second `npm run build` produced
**155 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of the git
object at `ab087f8d` and never from a remembered number — a file that does not exist there
counts 0 (which is how a new file reports honestly) and a file that does not exist now
counts 0 (which is how the deleted `Overview.tsx` reports). Two independent
implementations — PowerShell with .NET file IO, and Node with `git show` + `fs` — agree on
**every row, both subtotals and the total**.

**Group 1, the files this slice touched: 6,450 → 7,319 (+869). Group 2, the seventeen
files it did not: 4,808 → 4,808 (0).**

| file | before | after | delta |
|---|---|---|---|
| `components/v2/fleet/agent-overview-panel.tsx` *(new)* | 0 | 497 | +497 |
| `components/ui/v2/trigger-chip.tsx` *(new)* | 0 | 64 | +64 |
| `lib/agentdetailtasks.ts` *(new)* | 0 | 72 | +72 |
| `components/v2/fleet/agent-detail.tsx` | 586 | 633 | +47 |
| `features/…/AgentDetail.tsx` | 210 | 213 | +3 |
| `features/…/agentdetail/Overview.tsx` *(deleted)* | 348 | 0 | **−348** |
| `features/…/agentdetail/shared.tsx` | 368 | 332 | **−36** |
| `features/…/agentdetail/tasks.tsx` | 277 | 260 | **−17** |
| `features/…/agentdetail/TriggersTab.tsx` | 461 | 461 | 0 |
| `features/…/Fleet.tsx` | 589 | 573 | **−16** |
| `src/v2agentdetail.test.tsx` | 733 | 792 | +59 |
| `features/…/AgentDetail.test.tsx` | 2,382 | 2,388 | +6 |
| `components/v2/fleet/agent-overview-panel.test.tsx` *(new)* | 0 | 378 | +378 |
| `components/ui/v2/trigger-chip.test.tsx` *(new)* | 0 | 46 | +46 |
| `lib/agentdetailtasks.test.ts` *(new)* | 0 | 76 | +76 |
| `src/agentdetailrules.test.ts` | 117 | 124 | +7 |
| `src/ds.v2.test.ts` | 379 | 410 | +31 |
| **group 1** | **6,450** | **7,319** | **+869** |
| the four panels that did not move, `AgentPage.tsx`, the model panel, `use-agent-detail.ts`, five V2 primitives and three untouched gates (17 files) | 4,808 | 4,808 | **0** |
| **TOTAL over the 34 measured files** | **11,258** | **12,127** | **+869** |

**Split by what it is: production code +266, tests +603.**

Production is the three new files (497 + 64 + 72), two files that grew (47 + 3) and the
four that shrank — the deleted panel (−348) and three that lost exactly what moved out
(−36, −17, −16). Tests are the seven that grew: the panel's own 378, the primitive's 46,
the rule's 76, the shell's 59, the surface's 6, the ledger's 7 and `ds.v2`'s 31.

**The 34-file window is this slice's own, so its TOTAL is not a trend line against 7c's
10,594 → 11,078** — the two windows do not contain the same files. What is comparable
between the two slices is the base side: both read the same git object, and 7c's *after*
is this slice's *before* for the files they share.

**The seventeen untouched files are a measured zero**, which is what "the other four
panels did not move in this slice" means as a number rather than as a promise.

### 5.6 The e2e gate

`scripts/webui-e2e.ps1` boots the real daemon with the `go:embed`-ded SPA and drives it in
headless Chromium — 24 specs, 134 `test()` calls. **Four local runs of the same artifact**,
with no rebuild between them:

| run | printed | verdict |
|---|---|---|
| 1 | `1 failed`, `133 passed` | failed at `v2-council.spec.ts:231` |
| 2 | `1 skipped`, `133 passed` | **`WEBUI-E2E PASS`** |
| 3 | `1 failed`, `133 passed` | failed at `v2-council.spec.ts:231` |
| 4 | `1 failed`, `133 passed` | failed at `v2-council.spec.ts:231` |

The one skip is not a mystery and it is not this test: `v2-policy.spec.ts:127-129` skips at
**runtime** when the demo daemon governs no capability ("there is no level to change"), so a
run may print `1 skipped` and run 133 tests, or print nothing and run 134. Run 2 printed the
skip, which means its 133 passing tests **include** the council test.

The failure is `v2-council.spec.ts:229-231` — press `Escape`, then
`await expect(picker).toHaveCount(0)`; the seat editor's nested model picker stays open. It
is the failure **V2-3e-7b filed and did not fix**, and V2-3e-7c chased it to a **flake**
(two Radix layer stacks plus cmdk's own key handling): there, a rebuild with every source
change reverted produced a `dist` byte-identical to the committed one and *still* failed,
and later runs of the same binary passed.

This slice confirms that from the other side and adds its own argument: the **same artifact**
produced both answers here too — 3 red, 1 green — and the surface it fails in is one this
slice did not touch. The seventeen files this slice changes (`git status -uall -- frontend`)
contain no council surface and **not** `components/v2/model-picker.tsx`, the shared picker the
seat editor opens, so a regression there would have to be a regression in a file this slice
never edited.

The local number is reported as it is rather than rounded up: **CI, on Linux with its own
retries, is the authority for this gate.**

