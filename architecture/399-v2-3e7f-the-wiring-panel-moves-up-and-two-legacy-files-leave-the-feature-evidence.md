# V2-3e-7f — Fleet, part fourteen: the fourth of the six panels moves, and the wiring tab takes two legacy files with it

V2-3e-7b cut `AgentDetail` into a shell that owns the data and six panels that
arrive one per slice. **V2-3e-7c** moved the Model panel, **V2-3e-7d** the
Overview panel and **V2-3e-7e** the Mind panel. This slice moves the **fourth**:
the Wiring tab, the one that answers *what starts this agent and what can reach
it* — the trigger band, the three mailbox wake subjects, the schedule bindings,
the standing orders that fire it, and the mailbox with its two composers, its
priority band, its reply/ack pair and the causality lineage behind each wake.

Unlike the three panels before it, this one arrives as **two** legacy files:
`agentdetail/TriggersTab.tsx` (461 nonblank) and `agentdetail/comms.tsx` (462
nonblank). **Both are deleted.** The port is
`components/v2/fleet/agent-wiring-panel.tsx` (415) +
`agent-wiring-comms.tsx` (540) + `agent-wiring-probes.tsx` (102).

## 1. What was there

The two files were separate because they **grew** separately, not because they
were separate surfaces. The strip has always drawn ONE `Wiring` tab for both —
the declutter law this surface was built on — and the tab's badge was already the
sum of three folds (`orders + schedules + comms`). Two facts follow, and they are
what decided the shape of this slice:

1. **Each file had exactly one caller in the whole frontend** — the adapter,
   `features/agents/components/AgentDetail.tsx`. A file with one caller does not
   get a shared home; it follows its caller.
2. **Both were built from the legacy primitive layer**, which a
   `components/v2/**` surface may not import (`ds.v2.test.ts`'s allowance holds
   exactly one entry, `components/ui/feedback`). So neither could have moved as
   it stood.

| legacy file | nonblank | legacy primitives it borrowed | the writes it owned |
|---|---|---|---|
| `TriggersTab.tsx` | 461 | `ui/button`, `ui/badge`, `ui/skeleton` (`SkeletonList`), `ui/empty` (`EmptyState`), `JsonView` (`ErrorText`) | `/api/schedule/run` · `/api/schedule/enable` · `/api/schedule/remove` · `/api/standing/fire` · `/api/standing/enable` · `/api/standing/remove` |
| `comms.tsx` | 462 | `ui/button`, `ui/badge`, `ui/skeleton`, `ui/empty`, and `Stat` from `agentdetail/shared.tsx` | `/api/board/send` (as the operator AND as the agent) · `/api/board/ack` · `/api/board/send` with `reply_to` |

Two reads lived inside `TriggersTab.tsx` and moved with it rather than staying
behind: `GET /api/standing/why` (an order's own firing log) and
`GET /api/schedule/test` (a dry run that forecasts the next fire times). Neither
is a feed — both are fired by a ROW, both are read-only, and both answer a
question about one binding.

The rules were NOT in these files: V2-3e-7a had already lifted the subjects
(`agentMailboxSubjects`), the two wake-arm refusals (`mailboxWakeArmIssue`), the
binding lookup (`mailboxSubjectBinding`), the board selectors (`messageAckedBy`,
`messageAckedByLabel`, `waitingForAgent`), the priority summary
(`agentInboxPrioritySummary`) and the causality lineage
(`escalationCausalityLineage`) into `lib/agentdetailcomms.ts` and
`lib/agentdetail.ts`. What was left in the two files was the drawing and the
writes.

## 2. The decisions this slice carried

### D1 — the tab moves as ONE slice, though it is two files

Splitting it would have left `Wiring` half-ported, with the strip drawing one tab
over two implementations, and would have kept a legacy-primitive importer alive
in the feature for no gain. The badge, the strip and the surface are one answer;
the files moved together and both were deleted.

### D2 — the two probes get a file of their own

`agent-wiring-probes.tsx` (102) exists because the rule has **two callers** — the
schedule rows ("when will this fire next") and the standing-order rows ("why did
this fire") — and because both are the same shape: row-triggered, read-only, with
the three states a detail must have (reading, failed, empty). That is the same
test the Mind slice applied to its `LoadMore` row: a shape with two callers gets a
home, a shape with one caller follows its caller.

The third state is not the same for the two, and the difference is deliberate: a
failed history read is an `ErrorState` (the operator asked a question and the
answer was lost), while a failed forecast is *not* an error — the row already
says the binding is armed, and a dry run that could not compute must not turn a
healthy binding into a red line. It says there is nothing to show. Two tests pin
the asymmetry.

### D3 — the slot closes, and the union is what proves it

The shell draws the panel from its own import and the adapter loses the case and
BOTH of its imports. `OpenPanelTab` narrows again:

```ts
export type OpenPanelTab = Exclude<DetailTab, "model" | "overview" | "mind" | "wiring">;
```

Two slots are left — `activity` and `diag` — and they arrive one per slice (7g,
7h). The gate that holds this reads both files: the adapter must not contain
`agentdetail/TriggersTab` or `CommsTab`, and the shell must contain the union and
`<AgentWiringPanel`.

### D4 — the panel reads nothing, and its two reads are probes

Nothing in the new panel reads a feed. The orders, the schedules, the triggers,
the wake access and the mailbox are folded by the shell (V2-3e-7b) and handed
down as `c.myOrders`, `c.mySchedules`, `c.triggers`, `c.wakeAccess` and
`c.myComms`, so the badge above a list and the list under it are one answer. The
panel's own two reads are the probes of D2, and each is fired by a row.

### D5 — the mailbox writes stay where the fact is

Every write is a `postJSON` the shell did not fold, because each carries a fact
only this panel knows — which message was replied to, which topic the operator
typed, who acknowledged. They report the daemon's own sentence through the toast
provider and then ask the shell to refresh (`onChanged`), so the row that changed
and the badge that counts it cannot disagree. The shell owns the READ and the
panel owns the WRITE: one feed, two writers.

### D6 — the payloads, labels and confirmation words are the legacy ones

`from`, `to`, `topic`, `text`, `reply_to`, `id`, `by`, `enabled` — and the two
confirmations' titles, messages and labels — were kept verbatim from the legacy
files. A rename would look identical in a screenshot and be wrong on the wire, so
the tests ask the DOM for the payload rather than for the pixels.

### D7 — `next_run_unix` is unix SECONDS, and the port says so out loud

The dry run answers in seconds (`f.unix`) and a schedule's own `next_run_unix` is
seconds too — the daemon sets it as `now.Unix()`, and `lib/fleet.ts` is what
multiplies by 1000 when a surface wants milliseconds. The panel prints both
through `fmtDateTime(u * 1000)`, and a test pins the conversion, because reading
either as milliseconds would print January 1970 and nothing else would notice.

### D8 — `Stat` stays in the feature, and that is why it is out of scope

`comms.tsx` borrowed `Stat` from `agentdetail/shared.tsx`, so its deletion could
have taken that export with it. It does not: `DiagTab.tsx` still draws with it,
and `DiagTab` is 7h's slice. `knip` is the check that says so, and `shared.tsx`
is untouched here.

### D9 — one run of this table was a discovery run, and its five non-catches are recorded

Run A (**69** rows, 1,161 s) came back **64 CAUGHT / 4 ESCAPED / 1 UNKNOWN**. All
five were faults in the table or in the tests it asked, not in the code:

- **m003** was UNKNOWN because its `own` named the wrong test: `triggers.length ===
  0` → `=== 1` makes the EMPTY-trigger test fail (the chips branch draws nothing)
  while the two-chip test still passes. The witness was corrected.
- **m029** (`{row.subject}` → `{row.label}`) was ESCAPED because that literal
  occurs three times — the React `key`, the visible subject and the arm button's
  tooltip — and `nth=1` hit the **key**, which no test can see. `nth=2` hits the
  visible text and is caught.
- **m035**, **m047**, **m048** were the tests' fault, and they were fixed in the
  tests rather than dropped from the table:
  - the four-counts fixture had exactly two messages of ours and two that were
    not, so a filter that inverted its test read the same **2**. A fifth message
    from a third agent makes the two answers differ.
  - the row-badge test asked the LIST whether the three words appear, so a rule
    that swapped `received` and `broadcast`, or that computed "outbound" from the
    wrong field, still showed all three words — on the wrong rows. The test now
    asks each ROW for its own badge.

**A table edit does not invalidate the tree, and both of these were table or gate
edits.** The gate-file fix does: `agent-wiring-comms.test.tsx` changed, so runs B
and C below are a fresh pair on the corrected tree, and the residue baseline was
captured after the correction.

## 3. What this slice built

### 3.1 `components/v2/fleet/agent-wiring-panel.tsx` (new, 415 nonblank)

The trigger band (the shared `TriggerChip`, or the sentence that says nothing
triggers it), `MailboxWakeSubjects` — the three subjects with their binding state
(`armed` · `idle`), the daemon's two refusals and the owner link — the schedule
bindings with run · pause · remove and the dry-run forecast, the standing orders
that fire the agent with fire · pause · remove, their own triggers and their
firing history, and three hand-offs: the Standing page, the Board and the Activity
tab. Every write is the shell's `onAction`, so a row and the toast that reports it
cannot disagree; the two confirmations are the legacy ones, word for word.

### 3.2 `components/v2/fleet/agent-wiring-comms.tsx` (new, 540 nonblank)

`WiringComms` and `CommsCausalityLineage`: the four counts, the operator composer,
the "send as this agent" composer, the inbox priority band, the 60-row window with
each row's direction badge, who saw it, `help`, `woke`, the lineage (the wake run
opens in Activity, root/parent/current incident opens on the Incident page), the
reply/ack pair and two Board hand-offs. The four writes carry what only this panel
knows and then ask the shell to refresh.

### 3.3 `components/v2/fleet/agent-wiring-probes.tsx` (new, 102 nonblank)

`WhyHistory` (`/api/standing/why`, the `standing.` prefix stripped, a failed read
as an `ErrorState`) and `ScheduleForecast` (`/api/schedule/test` as a dry run,
falling back to the schedule's own `next_run_unix`, a failed forecast as "no
upcoming runs"). Two callers, one shape.

### 3.4 The shell, the adapter, the deletions

- `components/v2/fleet/agent-detail.tsx` — 651 → 674 (+23): the import, the
  `wiring` entry in `MOVED_PANELS` (twelve folds, three hand-offs), and
  `OpenPanelTab` narrowed to two slots.
- `features/agents/components/AgentDetail.tsx` — 194 → 163 (−31): the `wiring`
  case and both of its imports are gone.
- Deleted: `agentdetail/TriggersTab.tsx` (461) and `agentdetail/comms.tsx` (462).

### 3.5 The tests

- `components/v2/fleet/agent-wiring-panel.test.tsx` (new, 274): 22 tests — the
  two trigger states, the three subjects and both refusals, the schedule rows and
  their confirmation, the standing orders and their history, the two probes' three
  states EACH (reading, failed, empty, plus the seconds conversion and the
  fallback), the Standing hand-off and the busy lock.
- `components/v2/fleet/agent-wiring-comms.test.tsx` (new, 276): 17 tests — both
  mailbox states, the four counts, both composers and their refusals, the three
  writes with their payloads, each row's own direction badge, the window, the
  lineage's three hand-offs, the priority band and the Board hand-off.
- `src/v2agentdetail.test.tsx` — 841 → 868 (+27): the hand-off test now proves
  itself on Diagnostics (the last borrowed slot), a new test proves the shell
  draws the Wiring panel itself, and the source-reading test covers the two file
  names that must not come back.
- `src/ds.v2.test.ts` — 415 → 415: the `TriggerChip` importer list swaps
  `TriggersTab.tsx` for `agent-wiring-panel.tsx`, and the message says "the card,
  the Wiring panel and the Overview panel".

## 4. The gates

| gate | result |
|---|---|
| `tsc --noEmit` | exit 0 |
| `knip --reporter json` | `{"issues":[]}` |
| the whole vitest suite | **218 files / 2,509 tests passed** |
| the 15-file gate set (the one every mutation was asked of) | green |
| the 14 Go gates (`v2_3e7b_go_gates.ps1`) | 0 findings on every one: gofmt · vet · build · test openapi · staticcheck · structure-md · archcheck · bodydoor · deadcodecheck · depscheck · sdkgen · changelog-lint · docclaimscheck · docsindex |
| `go test -count=1 ./...` | exit 0 |
| gitleaks, frontend (`--no-git`) | `no leaks found` (7.48 MB), exit 0 |
| gitleaks, repo with baseline | `no leaks found` (477.68 MB / 3,079 commits), exit 0 |
| `npm run build` + a second build | 156 files, **0 byte-differing, 0 disappeared** |
| `webui-e2e.ps1` | `1 skipped` / `133 passed`, `WEBUI-E2E PASS`, exit 0 |

The 15 gates are
`agent-wiring-panel.test.tsx` · `agent-wiring-comms.test.tsx` ·
`v2agentdetail.test.tsx` · `AgentDetail.test.tsx` · `AgentPage.test.tsx` ·
`Roster.test.tsx` · `agent-overview-panel.test.tsx` · `agentdetailrules.test.ts` ·
`agentdetailcomms.test.ts` · `agentdetailshared.test.ts` · `boundaries.test.ts` ·
`ds.v2.test.ts` · `tokens.v2.test.ts` · `viewrows.ratchet.test.ts` ·
`payloadtypes.ratchet.test.ts`.

**The local set is not a subset of what CI runs.** CI runs the whole suite, the
Go gates and the bundle check on Linux; the local set here is a superset of the
files this slice touches, and the whole suite ran too.

## 5. The proof

### 5.1 The mutation table

**69 mutations over 4 files**, asked of the **same 15 gates for every mutation** —
narrowing the set per mutation would let a mutation "pass" by being run against
the wrong tests. Classes are separated because a harness that cannot tell its own
failure from a catch reports a green run over a red tree: `CAUGHT` (an assertion
failed **and** the failing test is the one whose name carries this rule),
`ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND`, `UNKNOWN`. A crash is never a
catch.

| range | file | what it breaks |
|---|---|---|
| m001–m031 | `agent-wiring-panel.tsx` | the trigger band's label and the sentence an untriggered agent gets, the chip it draws instead, the `armed`/`paused` word for both lists, the subject row's badge and its binding lookup, the arm button's `aria-label`, whether it is locked, what it creates, and the owner the refusal names, the schedule block's guard and all three of its writes (path, `enabled` direction, success word, confirmation message, `danger`, and who is locked), the standing-orders empty state, fire · enable · remove, the trigger chip's `event`/`schedule` face, the history toggle's word, its open/close and which order it reads, the Standing hand-off, and both list headers |
| m032–m058 | `agent-wiring-comms.tsx` | the 60-row window, the default topic, the reading state, all four counts, both composers' `from` and topic fallback, both disabled rules, the ack path and its `by`, the reply's `reply_to`, the reply input's label, each row's direction badge and what "outbound" means, `seen by`, `help`, `woke`, the lineage's run and incident hand-offs, the priority summary's subject, the Board hand-off, the waiting filter, the reply toggle and the refresh a write asks for |
| m059–m068 | `agent-wiring-probes.tsx` | the reading word, the empty history sentence, the `standing.` prefix strip, the history's path and its parameter, the dry run's count, the seconds conversion, the fallback expression, the failed-forecast state and the failed-history title |
| m069 | `agent-detail.tsx` | the union that says the `wiring` slot is gone |

Five rows carry a count beside them, and the report says so: four of them are
`occ` > 1 because the literal is drawn twice (`danger: true` in both
confirmations, `disabled={busy}` six times over two lists, `onChanged();` four
times, `{row.subject}` three times), and one is `occ=2` because the same word is
printed in two places. **64 rows are `occ=1`; five carry `2/1`, `3/2`, `4/3`,
`6/1` and `6/6`.** The chosen index travels with the row, because mutating the
wrong occurrence would report a catch for a surface no test looks at.

### 5.2 Runs B and C

**69 mutations, all caught with the expected assertion, run twice, and the two
reports are byte-identical** — SHA-256
`F1A6F887FD845D07CDBF6FEF720420F0AC2288184F0839538D37957372048880`, **19,146
bytes each, 0 lines differing of 69**. Both reports carry `CAUGHT=69` and no other
class, and all 69 ids appear exactly once. The reports carry no timing, so the
only thing that may differ between two identical runs is nothing at all.

The pair is the second of this series to survive on the first attempt after a
correction, and it is the first where the correction touched a **gate file**:
§2's D9 records the five non-catches of run A, which of them were table edits and
which were test fixes. Because one was a test fix, the tree moved, the baseline
was re-captured, and B and C are a fresh pair rather than the original one.

**The failure mode 7b found is absent here, and it was looked for.** In 7b a gate
was RED for the whole run, so its failure appeared in the `Hits` column of **every**
row. Here the `Hits` column was read across all 69 rows: **96 hit entries, 47
distinct failing tests, the most frequent appearing in 7 rows, none in all 69**,
and **no row with an empty `Hits` column**. A green verdict over a set that
contains a permanently red gate would have shown up as one test in every row.

### 5.3 The residue scans

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence, so the **tree** is asked: the four mutated files compared
**byte for byte** against a baseline captured **before** the pair, the file set
under `frontend` compared against the set captured at the same moment, the 15
gates, and the whole frontend typecheck.

Two scans ran on the reported tree — **after run B** and **after run C** — and
both printed `compared 4 file(s) against the baseline`, `frontend file set: 11
line(s) before, 11 now`, `NO RESIDUE — the tree is the tree the gates were asked
about`, and exited 0. A third ran by hand on the finished tree, after the
documentation edits and before the commit, with the same output.

The eleven files in the file set are exactly this slice's, so no file appeared or
vanished under the runs.

### 5.4 The bundle

`kernel/webui/dist` is committed and CI rebuilds it on Linux and requires the tree
to be unchanged, so the bundle is measured on the tree this slice commits.

**156 → 156 files, 2,947,644 → 2,949,821 bytes (+2,177).** No file appeared and
none vanished. Chunks are paired by **prefix**, because Vite renames a chunk whose
content changed: **153 prefixes, 151 identical in size, 2 changed, 81 paths
hash-renamed.**

| prefix | before | after | delta |
|---|---|---|---|
| `assets/AgentDetail.js` | 140,758 | 142,682 | **+1,924** |
| `assets/index.css` | 139,341 | 139,594 | **+253** |

Three prefixes carry more than one chunk and all three are unchanged in total
(`assets/oversight.js` 16,502, `assets/sandbox.js` 13,049, `assets/skills.js`
23,589 — two files each before and after).

The panel's own words resolve in one file and no second one, which is the
measurement that says the growth is this panel: `how this agent is triggered`,
`mailbox wake subjects`, `Send as agent` and `no upcoming runs` each appear in
**exactly one** file under `dist/assets`, `AgentDetail-jDgcYbCU.js`.

**The rebuild reproduces the bundle byte for byte**: a second `npm run build`
produced **156 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of the
git object at `d3eb4c18` and never from a remembered number — a file that does not
exist there counts 0 (which is how the three new files report honestly) and a file
that does not exist now counts 0 (which is how the two deleted files report). Two
independent implementations — PowerShell with .NET file IO, and Node with
`git show` + `fs` — agree on **every row, all three subtotals and the total**
(22 lines each, normalized: 0 differing).

**Group 1, the 11 files this slice touched: 1,768 → 1,894 production (+126) and
1,256 → 1,833 tests (+577). Group 2, the eleven files it did not: 3,760 → 3,760
(0).**

| file | before | after | delta |
|---|---|---|---|
| `components/v2/fleet/agent-wiring-panel.tsx` *(new)* | 0 | 415 | +415 |
| `components/v2/fleet/agent-wiring-comms.tsx` *(new)* | 0 | 540 | +540 |
| `components/v2/fleet/agent-wiring-probes.tsx` *(new)* | 0 | 102 | +102 |
| `features/…/agentdetail/TriggersTab.tsx` *(deleted)* | 461 | 0 | **−461** |
| `features/…/agentdetail/comms.tsx` *(deleted)* | 462 | 0 | **−462** |
| `components/v2/fleet/agent-detail.tsx` | 651 | 674 | +23 |
| `features/…/AgentDetail.tsx` | 194 | 163 | **−31** |
| `components/v2/fleet/agent-wiring-panel.test.tsx` *(new)* | 0 | 274 | +274 |
| `components/v2/fleet/agent-wiring-comms.test.tsx` *(new)* | 0 | 276 | +276 |
| `src/v2agentdetail.test.tsx` | 841 | 868 | +27 |
| `src/ds.v2.test.ts` | 415 | 415 | 0 |
| **group 1, production (7 files)** | **1,768** | **1,894** | **+126** |
| **group 1, tests (4 files)** | **1,256** | **1,833** | **+577** |
| the five mind-panel files, the model panel, the overview panel, `use-agent-detail.ts`, `trigger-chip.tsx`, `DiagTab.tsx` and `CapabilityPanel.tsx` (11 files) | 3,760 | 3,760 | **0** |
| **TOTAL over the 22 measured files** | **6,784** | **7,487** | **+703** |

**Split by what it is: production +126, tests +577.** Production is three new
files (415 + 540 + 102) against two deleted ones (−461 − 462), plus the shell's
+23 and the adapter's −31: 1,057 − 923 + 23 − 31 = 126. Tests are the two new
files (274 + 276) and the one that grew (+27); `ds.v2.test.ts` is a swap of one
path for another and keeps its size.

**The 22-file window is this slice's own, so its TOTAL is not a trend line against
7e's 11,455** — the two windows do not contain the same files.

**The eleven untouched files are a measured zero**, which is what "the three
panels that already moved and the one that has not did not move in this slice"
means as a number rather than as a promise.

### 5.6 The e2e gate

`scripts/webui-e2e.ps1` boots the real daemon with the `go:embed`-ded SPA and
drives it in headless Chromium — 24 specs, 134 `test()` calls. **One local run of
the artifact this slice commits: `1 skipped`, `133 passed`, `WEBUI-E2E PASS`,
exit 0.**

The one skip is not a failure and it is not this test: the trust-level dialog
spec skips at **runtime** when the demo daemon governs no capability ("there is no
level to change"), so a run may print `1 skipped` and run 133 tests, or print
nothing and run 134. The set is the same either way, and 7e reported the same
skip.

The local number is reported as it is; **CI, on Linux with its own retries, is the
authority for this gate**, and it is the one gate of the set whose local result is
not repeatable by design.

## 6. What did not change

- **The daemon.** No Go file, no route, no schema, no payload: this is a frontend
  move plus the panel it moved to.
- **The shell's read set.** `use-agent-detail.ts` and the fold are untouched. The
  panel consumes `myOrders`, `mySchedules`, `triggers`, `wakeAccess`, `myComms`
  and `escalations` exactly as the legacy tab did.
- **`lib/agentdetailcomms.ts` and `lib/agentdetail.ts`.** The rules 7a lifted are
  called, not edited; their own tests are in the gate set and pass unmodified.
- **The two R2 gates.** `boundaries.test.ts`'s `ALLOWED` is still empty, and
  `ds.v2.test.ts`'s allowance is still the single `components/ui/feedback` entry.
- **`agentdetail/shared.tsx`.** Untouched: `Stat` keeps a caller (`DiagTab.tsx`),
  and `knip` is what says so.
- **No CHANGELOG entry** — V2 slices have none in the current practice.

### Documentation rows corrected here, and why they are in this slice

Nine edits in `architecture/11-frontend-console.md`, each asserted to match
exactly once (a script that silently matches nothing reports a documentation
update that did not happen). Two rows described files this slice **deletes**, one
row adds the three files that replace them, one described a rule file as living
half in the feature, and the rest are the paragraphs that count what is left:

| row | was | now |
|---|---|---|
| `agentdetail/TriggersTab.tsx` | "Schedules/standing orders bound to the agent with forecast …" | kept, marked **DELETED in V2-3e-7f**, with the panel named and the two reads' new home |
| `agentdetail/comms.tsx` | "`CommsTab` — the mailbox tab …" | kept, marked **DELETED in V2-3e-7f**, and it names `CommsCausalityLineage`'s new home |
| `v2/fleet/agent-wiring-panel.tsx` | — (the file did not exist) | **added**: the trigger band, the subjects and both refusals, the two binding lists and their writes, and why its text and payloads are the legacy ones |
| `v2/fleet/agent-wiring-comms.tsx` | — | **added**: the four counts, both composers, the band, the window, the lineage, and the four writes that carry what only it knows |
| `v2/fleet/agent-wiring-probes.tsx` | — | **added**: both probes, the seconds, and why a failed forecast is not an error |
| `agentdetailcomms.ts` | "`CommsTab` and `CommsCausalityLineage` stay in the feature — a tab is presentation." | **V2-3e-7f**: nothing of that tab stays in the feature |
| the adapter paragraph | "… through `AgentDetailPanelSlots.lifecycle`." | the fourth slot closed — **two tabs left** |
| the surface map row | "… the native-select debt is 5, not 6." | **V2-3e-7f** closed the fourth, and the two legacy files are DELETED |

**No code changed for any of this.** A documentation table that lists two deleted
files as live, and attributes a moved panel to the files it left, is a second and
wrong map of the tree. `docs/CONSOLE-V2-PLAN.md` and `architecture/NEXT.md` are
updated in the same commit, §5's numbers and no others.

## 7. What comes next

Two panels are left, and both are named here so the next slice does not have to
re-derive them:

- **7g — `activity`**: the tab that folds runs, the mailbox wake runs and the
  agent's own timeline. It shares the `Roster` surface's live feed, which is why it
  was not taken with this slice: it READS, so its slice must decide whether the
  feed moves or is borrowed. `AgentActivity.tsx` is 602 nonblank today.
- **7h — `diag`**: `DiagTab.tsx` (564) plus `CapabilityPanel.tsx` (603) and the
  `AgentRepair` panel already in `components/`, and the last `Stat` caller — so
  that slice can retire `agentdetail/shared.tsx` entirely.

After 7h the feature's `agentdetail/` directory has no tab left, and the adapter
is a mount point rather than a surface. The open IA question in `nav.tsx` is still
open and is not a panel's.
