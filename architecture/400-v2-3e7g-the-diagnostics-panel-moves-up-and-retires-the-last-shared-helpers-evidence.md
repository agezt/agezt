# V2-3e-7g — Fleet, part fifteen: the fifth of the six panels moves, and the last four shared helpers go with it

V2-3e-7b cut `AgentDetail` into a shell that owns the data and six panels that
arrive one per slice. **V2-3e-7c** moved the Model panel, **V2-3e-7d** the
Overview panel, **V2-3e-7e** the Mind panel and **V2-3e-7f** the Wiring panel.
This slice moves the **fifth**: the Diagnostics tab, the surface's single raw
escape hatch — the capability form, the calm health line, the repair command
centre, the posture tiles, the runtime-policy overlay, the last failed run, the
three evidence lists and the self-repair workbench stacked under them.

This one arrives as **four** legacy files: `agentdetail/DiagTab.tsx` (564
nonblank), `agentdetail/CapabilityPanel.tsx` (603), `agentdetail/capability.tsx`
(25) and `agentdetail/shared.tsx` (159). **All four are deleted.** The port is
`components/v2/fleet/agent-diag-panel.tsx` (637) +
`agent-diag-capability.tsx` (731).

## 1. What was there

The four files were a stack, not four surfaces. The strip has always drawn ONE
`Diagnostics` tab, and by 7a every rule it needed was already lifted into
`lib/agentdetailcapability.ts` and `lib/agentdetailshared.ts`: what was left in
the four files was the drawing, the forms and the writes.

| legacy file | nonblank | legacy primitives it borrowed | the writes it owned |
|---|---|---|---|
| `DiagTab.tsx` | 564 | `ui/button`, `ui/badge`, `ui/skeleton` (`SkeletonList`), `ui/disclosure` (`Disclosure`), `ui/feedback` (`useUI`), and `MiniPolicy`, `RepairCommandCell`, `Stat` from `agentdetail/shared.tsx` | `POST /api/agents/repair` |
| `CapabilityPanel.tsx` | 603 | `ui/button`, `ui/badge`, `ui/skeleton` (`SkeletonList`), `ui/feedback` (`useUI`), and `DetailOptionPicker` from `agentdetail/shared.tsx` | `POST /api/agents/capabilities` · `POST /api/configcenter/access` |
| `capability.tsx` | 25 | — (one card, `WorkflowToolAccessCard`) | — |
| `shared.tsx` | 159 | `ui/badge` | — |

Two facts decided the shape of this slice, and they are the same two 7f found:

1. **Every one of the four had one caller in the whole frontend.**
   `CapabilityPanel.tsx` was drawn only by the Diagnostics tab; `capability.tsx`
   was drawn only by `CapabilityPanel.tsx`; `shared.tsx`'s last four helpers
   (`DetailOptionPicker`, `MiniPolicy`, `RepairCommandCell`, `Stat`) were each
   used only by the Diagnostics tab through the capability panel. A file with
   one caller does not get a shared home; it follows its caller.
2. **All four were built from the legacy primitive layer**, which a
   `components/v2/**` surface may not import (`ds.v2.test.ts`'s allowance holds
   exactly one entry, `components/ui/feedback`). So none could have moved as it
   stood.

`components/AgentRepair.tsx` (446) is the exception in the other direction: the
adapter's `diag` case drew it stacked under `DiagTab`, but the **incident page
renders it too**, so it was never the tab's. It stays where it is.

## 2. The decisions this slice carried

### D1 — the tab moves as ONE slice, though it is four files

`CapabilityPanel.tsx` had one caller — the Diagnostics tab — so it rides along
as the panel's own file (`agent-diag-capability.tsx`), the same rule 7f used for
the two halves of Wiring. `capability.tsx` held nothing but `WorkflowToolAccessCard`;
it folds into that file as a private component. `shared.tsx` held four helpers
and this tab (through the capability panel) was the last importer of all four,
so the file is retired with the slice and the four helpers are re-drawn on the
V2 primitives in the files that use them. Splitting the slice would have left
`Diagnostics` half-ported and a legacy-primitive importer alive in the feature
for no gain.

### D2 — `AgentRepair` does not move

The incident page renders the same workbench, so it keeps its shared home in
`components/AgentRepair.tsx` and the V2 panel imports it from there. What the
adapter loses is its own import: the `diag` case drew `DiagTab` and `AgentRepair`
as two stacked children, and both names are now gone from the adapter. The
status is unchanged for the incident page.

### D3 — the slot closes, and the union is what proves it

The shell draws the panel from its own import and the adapter loses the case and
BOTH of its imports. `OpenPanelTab` narrows again:

```ts
export type OpenPanelTab = Exclude<DetailTab, "model" | "overview" | "mind" | "wiring" | "diag">;
```

**One slot is left — `activity`** — and it arrives in the last panel slice (7h).
The gate that holds this reads both files: the adapter must not contain
`agentdetail/DiagTab`, `<DiagTab` or `AgentRepair`, and the shell must contain
the union and `<AgentDiagPanel`.

### D4 — the three folds are real accordions now

The legacy `Disclosure` kept its children mounted while collapsed; the V2
`Accordion` does not mount a closed panel at all. That is the same rule the Mind
tab took in 7e ("an inactive facet is not in the DOM at all"), and it is why the
fold's controls are only in the accessibility tree once it is open. The adapter
tests open the fold first (`openDiagFold()`), and so do the panel's own tests.

### D5 — the form's controls are the V2 primitives, and the wire did not move

The option grid is the Radix `ToggleGroup` (`DiagChoice` — a radiogroup of
radios, the shape the Mind tab's pickers took in 7e), the two noise toggles are
the Radix `Switch`, the fields are `Field`, the two tables are the shared
`Table`, every `SkeletonList` became `LoadingState`, and `Stat` became the shared
`StatTile`. `MiniPolicy` and `RepairCommandCell` are private in the panel now.
What did NOT change is the wire: `/api/agents/repair`, `/api/agents/capabilities`,
`/api/configcenter/access`, the four presets, every payload, every label and
every toast are the legacy strings verbatim, and the tests assert the payload
rather than the pixels.

### D6 — one discovery run, and it was clean

Run A (**116** rows, 1,328 s) came back **116 CAUGHT / 0 ESCAPED / 0 UNKNOWN**,
and every row carried a non-empty `Hits` column. No table edit and no test fix
was needed, so the tree did not move: the residue baseline was captured after
run A and runs B and C are a fresh pair on the same tree.

## 3. What this slice built

### 3.1 `components/v2/fleet/agent-diag-capability.tsx` (new, 731 nonblank)

`DiagCapabilityPanel`: the policy form (trust ceiling, allow/deny lists, config
overrides, memory scope, workdir, the two budgets, the two noise switches), the
four presets (quiet system · restricted worker · high-impact lockdown · open lab),
the effective tool-access table with its row actions and the config-center access
table (`/api/agents/capabilities`, `/api/configcenter/access`), plus the private
`DiagChoice` picker and `WorkflowToolAccessCard` card. Every refusal
(overlap · invalid override · malformed budget line) is reported before the
daemon sees it, the daemon's own refusal is reported and the form stays usable,
and `disabled={busy || saving}` locks the Save button while the shell is busy.

### 3.2 `components/v2/fleet/agent-diag-panel.tsx` (new, 637 nonblank)

`AgentDiagPanel`: the calm health line before any fold opens, the three folds
(wake policy · health · repair) as ONE Radix `Accordion`, the repair command
centre with its four cells (`next action` · `contract` · `latest` · `cooldown`)
and the governed `POST /api/agents/repair` (managed sub-agents and retired agents
are refused, naming the owner path), the posture tiles, the runtime-policy
overlay, the last failed run, the three evidence lists (denials · approvals · tool
errors, forty rows each, with singular/plural counts and a closed fold that is not
mounted), and the self-repair workbench (`AgentRepair`) stacked under them. It
reads nothing of its own: every fold arrives from the shell (7b).

### 3.3 The shell, the adapter, the deletions

- `components/v2/fleet/agent-detail.tsx` — 674 → 699 (+25): the import, the
  `diag` entry in `MOVED_PANELS`, and `OpenPanelTab` narrowed to one slot.
- `features/agents/components/AgentDetail.tsx` — 163 → 126 (−37): the `diag`
  case, the `DiagTab` import and the `AgentRepair` import are gone.
- Deleted: `agentdetail/DiagTab.tsx` (564), `agentdetail/CapabilityPanel.tsx`
  (603), `agentdetail/capability.tsx` (25), `agentdetail/shared.tsx` (159). The
  only file left under `agentdetail/` is `LifecyclePanel.tsx`, the lifecycle slot
  the shell still borrows.

### 3.4 The tests

- `components/v2/fleet/agent-diag-capability.test.tsx` (new, 695): **27 tests** —
  the form's defaults and their reload on a new profile, the whole payload
  (trimmed, converted, normalized), the memory-write normalisation, the overlap /
  invalid-override / malformed-budget / negative-budget refusals, the daemon's
  refusal, the busy lock, the noise-switch pair, the four presets (including the
  stricter-ceiling guard), the effective tool-access table (sorting, labels,
  counts, row actions, snapshot fallback, reading/empty states), and the config
  centre table (sorting, labels, visible count, allow/exclude/clear payloads,
  refusal, in-flight lock, empty state).
- `components/v2/fleet/agent-diag-panel.test.tsx` (new, 719): **36 tests** — the
  calm lead and the fold, the wake card's four gates, the health card (doctor /
  self-repair / escalate / last failure / last active / four config issues), the
  repair command centre (cells, status words, the repair request and its toasts,
  both refusals, the busy lock), the repair history (fields, incident hand-off,
  five-row window), the posture tiles (percentages, fallback, empty), the
  runtime-policy overlay (valid/invalid, generic-only, absent), the last failed
  run, the three evidence lists (reading, empty, fold, singular/plural, approval
  statuses, tool-error clip, forty-row slice), and the `AgentRepair` workbench
  (position before/after the fold, the same evidence, the task model chain, the
  single column).
- `src/v2agentdetail.test.tsx` — 868 → 914 (+46): the hand-off test now proves
  itself on Activity (the last borrowed slot), a new test proves the shell draws
  the Diagnostics panel itself, and the source-reading test covers the shell
  union, the adapter's lost names, the two new files' token discipline and the
  retired `agentdetail/` directory.
- `features/agents/components/AgentDetail.test.tsx` — 2,399 → 2,414 (+15): the
  four Diagnostics integration tests open the fold before asserting its rows
  (`openDiagFold()`), and the repair-button test now pins that BOTH "Repair now"
  buttons are locked for a managed sub-agent.

## 4. The gates

| gate | result |
|---|---|
| `tsc --noEmit` | exit 0 |
| `knip --reporter json` | `{"issues":[]}` |
| the whole vitest suite | **220 files / 2,572 tests passed** |
| the 7-file gate set (the one every mutation was asked of) | green |
| the 14 Go gates (`v2_3e7b_go_gates.ps1`) | 0 findings on every one: gofmt · vet · build · test openapi · staticcheck · structure-md · archcheck · bodydoor · deadcodecheck · depscheck · sdkgen · changelog-lint · docclaimscheck · docsindex |
| `go test -count=1 ./...` | exit 0 |
| gitleaks, frontend (`--no-git`) | `no leaks found` (7.57 MB), exit 0 |
| gitleaks, repo with baseline | `no leaks found` (479.19 MB / 3,081 commits), exit 0 |
| `npm run build` + a second build | 156 files, **0 byte-differing, 0 disappeared** |
| `webui-e2e.ps1` | **134 passed**, `WEBUI-E2E PASS`, exit 0 (§5.6 records the three local runs before it) |

The 7 gates are
`agent-diag-capability.test.tsx` · `agent-diag-panel.test.tsx` ·
`v2agentdetail.test.tsx` · `AgentDetail.test.tsx` · `boundaries.test.ts` ·
`ds.v2.test.ts` · `tokens.v2.test.ts`.

**The local set is not a subset of what CI runs.** CI runs the whole suite, the
Go gates and the bundle check on Linux; the local set here is a superset of the
files this slice touches, and the whole suite ran too.

## 5. The proof

### 5.1 The mutation table

**116 mutations over 3 files**, asked of the **same 7 gates for every mutation** —
narrowing the set per mutation would let a mutation "pass" by being run against
the wrong tests. Classes are separated because a harness that cannot tell its own
failure from a catch reports a green run over a red tree: `CAUGHT` (an assertion
failed **and** the failing test is the one whose name carries this rule),
`ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND`, `UNKNOWN`. A crash is never a
catch.

| range | file | what it breaks |
|---|---|---|
| m001–m052 | `agent-diag-capability.tsx` | the form's defaults (trust level label, `L4` fallback, allow list, noise flag, profile reload), the save payload (`/api/agents/capabilities`, trust ceiling, allow/deny draft, untrimmed scope, cooldown clamp, overrides, success toast, refresh, overlap toast, override toast, budget toast, failure toast), the busy lock, the three row actions and the clear action, the quiet preset's stricter-ceiling guard, the restricted worker's allow list and workdir fallback, the lockdown's allow/deny moves and unlock rule, the open-lab reset's ceiling, the config-access endpoint and the allow/exclude/clear moves, the in-flight lock, the visible/total counters, the config-centre sort, labels, reading label and empty sentence, the effective table's caption, counter, reading gate, row actions, labels and empty sentence, the workflow card's summary, the three `onValueChange`/`onCheckedChange` handlers, and the high-impact tool count |
| m053–m115 | `agent-diag-panel.tsx` | the fold's title, the health line's tone and detail title, doctor/escalation swap, last-active condition, config-issue slice, the repair badge, both refusal sentences, the repair button's two disabled rules, `/api/agents/repair`, the reason sentence, both accepted toasts and the failure toast, the refresh, the cooldown/inflight/next-eligible strings, the decision and command cells (operations detail, decision label, contract/latest swap, cooldown/latest swap), the five-row history window, mode label, correlation clip, root/own incident, lineage label, error/reason swap, applied separator, ask-policy dash, allow/denial rates' scale, hard-denied fallback, the "default to allow" sentence, the overlay's `&&`/`||` and its two sentences, the valid/invalid label and effect/issue swap, the generic count, the failed-run correlation and time, the three reading labels, the singular/plural counts, the denial capability/tool/reason fallbacks and hard-denied class, the three 40-row slices, the approval status and capability/tool order, the tool-error clip, the tool fallback, and the three workbench props |
| m116 | `agent-detail.tsx` | the union that says the `diag` slot is gone |

Six rows carry a count beside them, and the report says so: **110 rows are
`occ=1`; four carry `2/1`, one carries `2/2` and one carries `3/1`** — m014,
m018, m023 and m114 are `onChanged();`, the save catch toast, the quiet preset's
trust guard and the repair tone (all `2/1`), m034 is `disabled={saving}` (`3/1`),
and m007 is `trust_ceiling: trust,` (`2/2`). The chosen index travels with the
row, because mutating the wrong occurrence would report a catch for a surface no
test looks at.

### 5.2 Runs B and C

**116 mutations, all caught with the expected assertion, run twice, and the two
reports are byte-identical** — SHA-256
`C89072FC7F0291D3597A16C482E568CC9D6BA2B72E542757DA244D70E4BBF265`, **45,362
bytes each, 0 lines differing of 116**. Both reports carry `CAUGHT=116` and no
other class, and all 116 ids appear exactly once. The reports carry no timing, so
the only thing that may differ between two identical runs is nothing at all.

Run A — the discovery run — is byte-identical to the pair as well
(`C89072FC…F265`): all 116 rows were caught on the first attempt, no table edit
and no test fix was needed, and the tree did not move between A, B and C.

**The failure mode 7b found is absent here, and it was looked for.** In 7b a gate
was RED for the whole run, so its failure appeared in the `Hits` column of
**every** row. Here the `Hits` column was read across all 116 rows: **228 hit
entries, 72 distinct failing tests, the most frequent appearing in 11 rows, none
in all 116**, and **no row with an empty `Hits` column**. A green verdict over a
set that contains a permanently red gate would have shown up as one test in every
row.

### 5.3 The residue scans

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence, so the **tree** is asked: the three mutated files
compared **byte for byte** against a baseline captured **before** the pair, the
file set under `frontend` compared against the set captured at the same moment,
the 7 gates, and the whole frontend typecheck.

Two scans ran on the reported tree — **after run B** and **after run C** — and
both printed `compared 3 file(s) against the baseline`, `frontend file set: 12
line(s) before, 12 now`, `NO RESIDUE — the tree is the tree the gates were asked
about`, and exited 0. A third ran by hand on the finished tree, after the
documentation edits and before the commit, with the same output.

The twelve lines in the file set (four modified, four deleted, four untracked)
are exactly this slice's, so no file appeared or vanished under the runs.

### 5.4 The bundle

`kernel/webui/dist` is committed and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

**156 → 156 files, 2,949,821 → 2,947,098 bytes (−2,723).** No file appeared and
none vanished. Chunks are paired by **prefix**, because Vite renames a chunk
whose content changed: **153 prefixes, 150 identical in size, 3 changed, 81
paths hash-renamed.**

| prefix | before | after | delta |
|---|---|---|---|
| `assets/AgentDetail.js` | 142,682 | 141,218 | **−1,464** |
| `assets/index.css` | 139,594 | 138,342 | **−1,252** |
| `assets/index.js` | 219,368 | 219,361 | **−7** |

Three prefixes carry more than one chunk and all three are unchanged in total
(`assets/oversight.js` 16,502, `assets/sandbox.js` 13,049, `assets/skills.js`
23,589 — two files each before and after).

The slice's own words resolve in one file and no second one, which is the
measurement that says this bundle is this panel: `Health, policy & repair
detail`, `no registered tools are visible to this daemon` and `Capabilities
default to` each appear in **exactly one** file under `dist/assets`,
`AgentDetail-DzcVF3iH.js`.

**The rebuild reproduces the bundle byte for byte**: a second `npm run build`
produced **156 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of the
git object at `HEAD` (`570a3506`) and never from a remembered number — a file
that does not exist there counts 0 (which is how the four deleted files report)
and a file that does not exist now counts 0 (which is how the two new files
report). Two independent implementations — PowerShell with .NET file IO, and
Node with `git show` + `fs` — agree on **every row, all three subtotals and the
total** (23 lines each, normalized: 0 differing).

**Group 1, the 12 files this slice touched: 2,188 → 2,193 production (+5) and
3,267 → 4,742 tests (+1,475). Group 2, the eleven files it did not: 3,482 →
3,482 (0).**

| file | before | after | delta |
|---|---|---|---|
| `components/v2/fleet/agent-diag-capability.tsx` *(new)* | 0 | 731 | +731 |
| `components/v2/fleet/agent-diag-panel.tsx` *(new)* | 0 | 637 | +637 |
| `features/…/agentdetail/DiagTab.tsx` *(deleted)* | 564 | 0 | **−564** |
| `features/…/agentdetail/CapabilityPanel.tsx` *(deleted)* | 603 | 0 | **−603** |
| `features/…/agentdetail/capability.tsx` *(deleted)* | 25 | 0 | **−25** |
| `features/…/agentdetail/shared.tsx` *(deleted)* | 159 | 0 | **−159** |
| `components/v2/fleet/agent-detail.tsx` | 674 | 699 | +25 |
| `features/…/AgentDetail.tsx` | 163 | 126 | **−37** |
| `components/v2/fleet/agent-diag-capability.test.tsx` *(new)* | 0 | 695 | +695 |
| `components/v2/fleet/agent-diag-panel.test.tsx` *(new)* | 0 | 719 | +719 |
| `src/v2agentdetail.test.tsx` | 868 | 914 | +46 |
| `features/…/AgentDetail.test.tsx` | 2,399 | 2,414 | +15 |
| **group 1, production (8 files)** | **2,188** | **2,193** | **+5** |
| **group 1, tests (4 files)** | **3,267** | **4,742** | **+1,475** |
| the five mind-panel files, the model, overview and wiring panels, `use-agent-detail.ts`, `trigger-chip.tsx` and `LifecyclePanel.tsx` (11 files) | 3,482 | 3,482 | **0** |
| **TOTAL over the 23 measured files** | **8,937** | **10,417** | **+1,480** |

**Split by what it is: production +5, tests +1,475.** Production is two new files
(731 + 637) against four deleted ones (−564 − 603 − 25 − 159), plus the shell's
+25 and the adapter's −37: 1,368 − 1,351 + 25 − 37 = 5. Tests are the two new
files (695 + 719) and the two that grew (+46 + 15).

**The 23-file window is this slice's own, so its TOTAL is not a trend line
against 7f's 7,487** — the two windows do not contain the same files.

**The eleven untouched files are a measured zero**, which is what "the four
panels that already moved and the one that has not did not move in this slice"
means as a number rather than as a promise.

### 5.6 The e2e gate

`scripts/webui-e2e.ps1` boots the real daemon with the `go:embed`-ded SPA and
drives it in headless Chromium — 24 specs, 134 `test()` calls. **A local run of
the artifact this slice commits: `134 passed`, `WEBUI-E2E PASS`, exit 0.**

The reported number is the fourth run, because the three before it are part of
the record. The machine this slice ran on carried the operator's own ~50
background node processes from other projects, and the suite has two
load-sensitive tests that are older than this slice:

- `v2-council.spec.ts:199` — *the shared seat editor round-trips a membership* —
  fails at `await expect(picker).toHaveCount(0)` after `Escape`: the editor's
  nested model picker stays open. V2-3e-7b proved it pre-existing by building
  binaries from the base tree whose `dist` was the base `dist` and watching it
  fail there identically; V2-3e-7c watched the **same** artifact pass on one run
  and fail on the next. It failed in runs 1 and 3 here.
- `v2-talk.spec.ts:63` — *switches the mode through the address* — timed out in
  `openV2`'s 20 s wait for `[data-view-root]` in run 2 (132 other tests passed
  in the same run against the same daemon).

So the four local runs read: run 1 — `1 failed / 1 skipped / 132 passed`
(council); run 2 — `1 failed / 1 skipped / 132 passed` (talk `openV2`); run 3 —
`1 failed / 133 passed` (council); run 4 — `134 passed`, `WEBUI-E2E PASS`. Neither
failing test is this slice's surface, the run that finished clean ran every test
in the suite, and **CI, on Linux with its own retries (`retries: 2` in
`playwright.config.ts`), is the authority for this gate**.

## 6. What did not change

- **The daemon.** No Go file, no route, no schema, no payload: this is a frontend
  move plus the panels it moved to.
- **The shell's read set.** `use-agent-detail.ts` and the fold are untouched.
- **`lib/agentdetailcapability.ts`, `lib/agentdetailcomms.ts`,
  `lib/agentdetailshared.ts` and `lib/agentdetail.ts`.** The rules 7a lifted are
  called, not edited; their own tests are untouched.
- **The two R2 gates.** `boundaries.test.ts`'s `ALLOWED` is still empty, and
  `ds.v2.test.ts`'s allowance is still the single `components/ui/feedback` entry.
- **`components/AgentRepair.tsx`.** Untouched: the incident page renders it too,
  and `knip` proves it still has a caller.
- **`agentdetail/LifecyclePanel.tsx`.** Untouched: the shell's lifecycle slot
  still borrows it.
- **No CHANGELOG entry** — V2 slices have none in the current practice.

### Documentation rows corrected here, and why they are in this slice

Eight edits in `architecture/11-frontend-console.md`, each asserted to match
exactly once (a script that silently matches nothing reports a documentation
update that did not happen). Four rows described files this slice **deletes**,
two rows add the files that replace them, one row described a rule file as living
half in the feature, and the rest are the paragraphs that count what is left:

| row | was | now |
|---|---|---|
| `agentdetail/DiagTab.tsx` | "Diagnostics escape hatch: … (`/api/agents/repair`)." | kept, marked **DELETED in V2-3e-7g**, with the panel named and `AgentRepair`'s shared home |
| `agentdetail/CapabilityPanel.tsx` | "`CapabilityControlPanel`: per-agent tool allow/deny, high-impact lockdown, config access …" | kept, marked **DELETED in V2-3e-7g**, naming `agent-diag-capability.tsx` |
| `agentdetail/capability.tsx` | "`WorkflowToolAccessCard` only — a card is presentation. …" | kept, marked **DELETED in V2-3e-7g**, the card now private in `agent-diag-capability.tsx` |
| `agentdetail/shared.tsx` | "The small widgets the panels still share: `DetailOptionPicker`, `MiniPolicy`, `RepairCommandCell`, `Stat`. …" | kept, marked **DELETED in V2-3e-7g**, and it names what each of the four became |
| `v2/fleet/agent-diag-panel.tsx` | — (the file did not exist) | **added**: the calm lead, the three folds as one accordion, the command centre and its write, the posture, overlay, failed run, evidence lists and the workbench |
| `v2/fleet/agent-diag-capability.tsx` | — | **added**: the policy form, the four presets, the two tables, the private card and the verbatim wire |
| `agentdetailcapability.ts` | "`WorkflowToolAccessCard` stays in the feature — a card is presentation." | **V2-3e-7g**: the card moved up with its only caller |
| the adapter paragraph | "… (`agentdetail/TriggersTab` and `agentdetail/comms`)." | the fifth slot closed — **one tab left**, and both of the `diag` case's imports went |
| the surface map row | "… `OpenPanelTab` is down to two (`activity · diag`)." | **V2-3e-7g** closed the fifth, and the four legacy files are DELETED |

**No code changed for any of this.** A documentation table that lists four
deleted files as live, and attributes a moved panel to the files it left, is a
second and wrong map of the tree. `docs/CONSOLE-V2-PLAN.md` and
`architecture/NEXT.md` are updated in the same commit, §5's numbers and no
others.

## 7. What comes next

One panel is left, and it is named here so the next slice does not have to
re-derive it:

- **7h — `activity`**: the tab that folds runs, the mailbox wake runs and the
  agent's own timeline. `AgentActivity.tsx` is 602 nonblank today, and it shares
  the `Roster` surface's live feed, so its slice must decide whether the feed
  moves or is borrowed.

After 7h `OpenPanelTab` has no member, `renderPanel` has nothing left to fill,
and the adapter is a mount point — its own `renderLifecycle` slot (the
`LifecyclePanel.tsx` file the Diagnostics slice left alone) is all that remains
of the feature's panel pieces. The open IA question in `nav.tsx` is still open
and is not a panel's.
