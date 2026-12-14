# V2-3e-7e — Fleet, part thirteen: the third of the six panels moves, and the tab's native select becomes a listbox

V2-3e-7b cut `AgentDetail` into a shell that owns the data and six panels that
arrive one per slice. **V2-3e-7c** moved the Model panel and **V2-3e-7d** the
Overview panel. This slice moves the **third**: the Mind tab, the one that
answers *who is this agent and what does it carry* — soul, standing
instructions, the durable tasklist, and the memory, skills and files it owns —
together with the three lists that tab is made of, the four widgets whose only
caller it was, and the second of the two debts V2-3e-7a filed against this
surface.

The tab is `components/v2/fleet/agent-mind-panel.tsx` (new, 719 nonblank) plus
three list files (`agent-mind-memory.tsx` · 132, `agent-mind-skills.tsx` · 138,
`agent-mind-files.tsx` · 116) and one shared row (`agent-mind-loadmore.tsx` ·
54). Five legacy files are **deleted**, not moved: `agentdetail/MindTab.tsx`,
`MemoryTab.tsx`, `SkillsTab.tsx`, `FilesTab.tsx` and `tasks.tsx`.

## 1. What was there

`MindTab.tsx` was 234 nonblank and drew four facets under one inner strip. It
was built from the **legacy primitive layer** — `TabNav`, `Disclosure`,
`KeyValue`, `Button` — which a `components/v2/**` surface may not import
(`ds.v2.test.ts`'s allowance holds exactly one entry, `components/ui/feedback`,
the toast/confirm provider). So the tab could not have moved as it stood: the
strip, the disclosures and the fact rows had to be re-drawn on the V2
primitives, which is the same wall every panel slice has hit.

The three lists were files of their own, each with the same shape:

| file | nonblank | the write it owned | primitives it borrowed |
|---|---|---|---|
| `MemoryTab.tsx` | 112 | `/api/memory/promote` | `SkeletonList`, `EmptyState`, `LoadMoreFooter`, `Button` |
| `SkillsTab.tsx` | 101 | `/api/skill/share` | the same four, plus `Badge` and `statusVariant` |
| `FilesTab.tsx` | 103 | — (one read: `/api/skill/files`) | `SkeletonList`, `ErrorText`, and `Row` from `shared.tsx` |
| `tasks.tsx` | 260 | — (its callers wrote) | `Button`, `DetailOptionPicker` |

`tasks.tsx` held `AgentTaskList` and `ToolPolicyBox`; `shared.tsx` held
`LifecycleConfigEditor`, `ConfigOverrideBox` and `Row`. **Each of those five
widgets had exactly one caller in the whole frontend — this tab** — which is what
decides their fate here: a widget whose only caller moves follows its caller up
rather than moving to a shared home, and a file with nothing else in it is
deleted.

Two defects lived in that arrangement and are named rather than fixed by
accident:

1. **`SkillsTab` coloured a skill's status with the RUN-status rule.** It
   imported `statusVariant` from `components/ui/badge`, which knows `running`,
   `failed`, `paused` and so on — nothing about skills — so `quarantined` and
   `active` rendered as the same grey word. The port reads the console's own
   skill rule (`skillStatusTone` in `lib/skills.ts`, the rule the Skills page
   already counts its rows with) and maps its name to the V2 badge tone, so the
   two surfaces cannot disagree about what `quarantined` means. A test pins the
   four words apart.
2. **The execution-isolation control was a native `<select>`**
   (`MindTab.tsx:120`), one of the six that `ds.v2.test.ts` counted for the app
   layer. A native select cannot show a validation message beside the field it
   belongs to, which is the reason that gate exists.

## 2. The decisions this slice carried

### D1 — the four facets are one Radix root, and a closed facet is not in the DOM

The inner strip is a `ViewTabs`/`ViewTabPanel` pair: the trigger and the panel
are wired to each other by the primitive (`aria-controls`/`aria-labelledby`,
arrow keys, roving focus), and a facet that is not open is not rendered at all.
The strip that was there was `TabNav`, a legacy primitive the V2 layer may not
import, so this is not a preference — it is the only shape available.

### D2 — the panel draws its own tab, and the union says the slot is gone

`OpenPanelTab` is now `Exclude<DetailTab, "model" | "overview" | "mind">`, and the
shell's `MOVED_PANELS` carries a `mind` entry. The adapter's `mind` case is
deleted with the panel it drew, so a mind panel cannot be drawn twice and a tab
the shell owns cannot be handed to `renderPanel`: the closure is the compiler's,
not a comment's. `v2agentdetail.test.tsx` pins both halves — the union's text and
the absence of the adapter's case — and adds a DOM test that the Mind tab renders
the panel's own four-facet strip and **not** the caller's stub.

### D3 — the native select becomes the shared Radix `Select`, with a sentinel for "default"

The daemon stores "tool defaults" as the empty string, and Radix `Select` cannot
carry `""` as a value. So the panel travels under a sentinel (`__tool-defaults`)
and maps it back on the way out — the profile keeps the empty value it always
had, and the write payload is the one the daemon read before. The `aria-label`
("Execution isolation profile") and the four option words are unchanged, which is
why the legacy tests that query this control still find it.

`ds.v2.test.ts` counts **5** native selects now, not 6, and the number in the
assertion was lowered in this slice. The count is measured with `codeOnly`, so
the sentences in the gate and in the panel that *name* the element they removed
do not count themselves — measured 5 in code, and the panel's own comment is not
in it.

### D4 — four widgets move up as the panel's own, and `Row` is deleted rather than moved

`MindTaskList` (from `AgentTaskList`), `MindPolicy` (from `ToolPolicyBox`),
`LifecycleContract` (from `LifecycleConfigEditor`) and `MindOverrides` (from
`ConfigOverrideBox`) are **private components of the panel**. They are not
exported and they are not named after the legacy widgets, because a second name
for the same widget is what makes a third one. A test reads the panel's source and
asserts the legacy names do not appear in it at all, so the move cannot quietly
become a copy.

`Row` went the other way: it was `shared.tsx`'s row primitive, its last caller was
`FilesTab`, and after the move **nothing** called it. It is deleted, and `knip` is
what found it. `shared.tsx` now holds only what `DiagTab`, `CapabilityPanel` and
`comms.tsx` still import: `DetailOptionPicker`, `MiniPolicy`, `RepairCommandCell`
and `Stat`. `components/ui/v2/rows.tsx` records the deletion in its header,
because its own reason for existing names the file that no longer has it.

### D5 — the lifecycle contract is a profile EDIT, so it rides this slice

V2-3e-7b's rule is that a decision surface and a destructive surface do not ride
the same slice. The Overview panel's lifecycle *intervention* (474 nonblank, its
own `/api/agents/impact` refetch, its own confirmations) therefore stayed behind
as a borrowed slot. This one is not that: `LifecycleContract` writes the lifecycle
fields through the same `/api/agents/edit` the header card writes the model
through, with no confirmation and no impact refetch. It moves.

One rule inside it is worth stating because it is a rule and not an accident: a
persistent mode **with** a cycle budget is sent as `cycle`. The daemon has no
"persistent up to N cycles", and a form that sent the contradiction would be
sending a mode the operator did not choose. A test pins it.

### D6 — the windows, the clips and the payloads are the same three numbers

`MEMORY_ROW_WINDOW = 60`, `SKILL_ROW_WINDOW = 60`, the record body clipped at 280
and the skill description at 200. The load-more row is the one place the legacy
`LoadMoreFooter` could not come along: the V2 layer may not import it, and it
printed "Load 60 more" under a list of 60 rows with nothing to say how much list
was left. `MindLoadMore` keeps the legacy arithmetic (`min(page, max(1, total -
shown))`, the same end marker) and adds the sentence beside it — and it is one
file because both lists end the same way, which is the opposite of the widgets
above: a rule with two callers gets a home.

### D7 — two shapes answer to one gesture, and the helper says so

The legacy `DetailOptionPicker` is a `role="group"` of `aria-pressed` buttons; the
Radix `ToggleGroup` is a `radiogroup` of radios. The two pickers in this panel
(lifecycle mode, a new task's scope) are the second shape, so the legacy test
helper that clicked a pressed button now reads which shape it was handed. That is
not a test loosened to fit: it is a picker that finally says "one of these" in the
accessibility tree instead of leaving the choice to a colour.

### D8 — one row of the mutation table was EQUIVALENT and is recorded, not counted

`max_cycles: effectiveMode === "retire_on_complete" ? 0 : max` escaped, and the
escape is the code's shape and not a missing witness: choosing One-shot clears
the budget field and disables it, so `max` is `0` in that branch whatever the
ternary says, and no test can tell the mutant from the original. The row leaves
the table (with the ids renumbered, so the table has no hole) and the guard stays
in the source, because a form is not the only way a profile can arrive. This is
the handling 7d gave its `aria-hidden` row.

## 3. What this slice built

### 3.1 `components/v2/fleet/agent-mind-panel.tsx` (new, 719 nonblank)

The four facets, the strip, the task board, the composer, the lifecycle contract,
the isolation picker, the two policy lists, the override block, the fact rows and
the five hand-offs. A task's tone is the shared NAME from
`lib/agentdetailtasks.ts` (V2-3e-7d made it a name precisely so two layers could
draw it), mapped through `TASK_BADGE_TONE` to the V2 badge vocabulary.

### 3.2 The three lists (new: 132 + 138 + 116 nonblank)

`MindMemory`, `MindSkills` and `MindFiles`, each with the words, payloads, windows
and clips the legacy file had, on the V2 primitives. Each one draws, calls back,
and reads nothing — except `MindFiles`, which keeps the read the tab made itself:
`/api/skill/files`, per bundle, on expand. It is not a shell feed and folding it
in would mean reading every bundle's files for every agent.

### 3.3 `components/v2/fleet/agent-mind-loadmore.tsx` (new, 54 nonblank)

The arithmetic the legacy footer carried, once, with the sentence that says how
much list is left and the end marker a drained window prints.

### 3.4 The shell, the adapter, the deletions

`agent-detail.tsx` (633 → 651): `OpenPanelTab` narrowed, `AgentMindPanel`
imported, the `mind` entry added to `MOVED_PANELS`.
`features/agents/components/AgentDetail.tsx` (213 → 194): the `MindTab` import and
the `mind` case go, so the adapter is three tabs and one borrowed slot. Deleted:
`agentdetail/MindTab.tsx` (234), `MemoryTab.tsx` (112), `SkillsTab.tsx` (101),
`FilesTab.tsx` (103), `tasks.tsx` (260). `shared.tsx` (332 → 159) keeps the four
widgets named in D4.

The net effect on production code is **+178 nonblank** despite five files being
deleted: the tab was three files with their own primitives and their own
vocabulary, and it is one panel and three lists on the shared ones.

### 3.5 The tests

- `agent-mind-panel.test.tsx` (new, 529 nonblank, **45 tests**): the strip, the
  soul facet (the twelve-line boundary and both sides of it), the board (the two
  scopes, the retired row that is not drawn, the summary, the tone, five
  transitions, the composer), the lifecycle contract (payload, the
  persistent-plus-budget rule, the one-shot, the invalid budget, the dirty gate,
  the refusal), the isolation picker (the sentinel both ways, the option list, the
  busy lock), the two policy lists, the override block, the fact rows, the five
  hand-offs, and two source-text rules (the legacy widget names are gone; no
  native select).
- `agent-mind-memory.test.tsx` (13), `agent-mind-skills.test.tsx` (13),
  `agent-mind-files.test.tsx` (8): one file per list, each pinning the words, the
  payload, the window and the three states.
- `v2agentdetail.test.tsx` (792 → 841, 51 → 52 tests): the shell draws the Mind
  panel itself and never asks the caller for that slot; the union's text is
  pinned; the five new files are added to the "imports no feature" list; and the
  "left no second copy behind" rule gains the two widgets and the five deleted
  files.
- `AgentDetail.test.tsx` (2,388 → 2,399, test count unchanged): the mind-surface
  tests still pass through the adapter. Two changed for a real reason — the tone
  word is now the V2 token (`text-status-bad`, not `text-bad`) and the picker
  helper reads a `radiogroup` as well as a `group`.
- `ds.v2.test.ts` (410 → 415): the native-select total, 6 → **5**.

Whole suite: **216 files / 2,469 tests**, green (was 212 / 2,389 — four new test
files and 79 new tests in them, plus the shell's own).

## 4. The gates

Every gate was run on the tree this slice commits, in this order.

| gate | how | result |
|---|---|---|
| typecheck | `tsc --noEmit` (frontend) | **clean**, exit 0 |
| unused exports | `knip --reporter json` | **`{"issues":[]}`** — and it is what found the orphaned `Row` |
| unit/component | `vitest run --maxWorkers=2` | **216 files / 2,469 tests passed** |
| primitive discipline | `ds.v2.test.ts` | native selects **5** in code, assertion lowered from 6 |
| layer boundaries | `boundaries.test.ts`, `tokens.v2.test.ts` | green (in the suite above) |
| one-home ledger | `agentdetailrules.test.ts` | green, unchanged — this slice moved no rule into `lib/` |
| formatting | `gofmt -l cmd internal kernel plugins sdk tools` | **empty** |
| repo hygiene | `git ls-files -ci --exclude-standard` | **empty** |
| bundle | `npm run build` + `git ls-tree` diff | 155 → 156 files, +3,266 bytes, and a second build reproduces all 156 byte for byte (§5.4) |
| Go gates | `v2_3e7b_go_gates.ps1` — gofmt, `go vet`, `go build`, `go test` openapi, staticcheck, structure-md, archcheck, bodydoor, deadcodecheck, depscheck, `sdkgen -check`, changelog-lint, docclaimscheck, docsindex | **14/14, exit 0** |
| Go tests | `go test ./...` | **331 packages ok, 0 failures**, run twice (§4 note) |
| secrets | `gitleaks detect`, twice: `--no-git` over `frontend`, and the whole tree against the baseline | **no leaks found**; the second scan read **3,077 commits / 476.13 MB** |
| docs gates | docclaimscheck + docsindex, re-run **after** the documentation edits | green again — a doc edit that outran a gate would have been invisible |

Every **test**-side gate in that table is also one the harness asked 60 times (§5.1), so
"the gates are green" and "the gates that caught the mutants are green" are the same
sentence here — the harness runs no gate this table does not list, and this table lists two
(`tsc` and `knip`) the harness cannot run.

**One `go test ./...` run was red, and it is recorded rather than smoothed over.** The
first run of the series exited 1 after the tail of its output (the last 60 lines) showed
every package under `plugins/` and `tools/` passing — the failing package's line was
cut off by that tail, so it is **unattributed**. The next two runs on the same tree — the
second `-count=1`, so nothing came out of the build cache — came back **331 ok, 0
failures, exit 0** apiece. Nothing in this slice touches Go code: it changes no file
outside `frontend/` and `kernel/webui/dist/`, so a Go failure here would have to be a
flake in a package this slice never edited, and CI on Linux is the authority for that
gate.

## 5. The proof

### 5.1 The mutation table

**60 mutations** over **6 files**, asked of the **same 14 gates for every mutation** —
narrowing the set per mutation would let a mutation "pass" by being run against the
wrong tests. Classes are separated because a harness that cannot tell its own failure
from a catch reports a green run over a red tree: `CAUGHT` (an assertion failed **and**
the failing test is the one whose name carries this rule), `ESCAPED`, `BUILDERR`,
`NO-TESTS`, `BAD-COMMAND`, `UNKNOWN`. A crash is never a catch.

| range | file | what it breaks |
|---|---|---|
| m001–m039 | `agent-mind-panel.tsx` | the strip's four facet labels and the order it holds them in, the list-size badge and the zero it must not print before its read has answered, the soul's twelve-line boundary, the sentence an agent with no soul inherits, the standing-instructions block and both of its halves (present, absent), the board's scope split and the retired row it must leave off, the empty-group sentence, the blocked tone, five task transitions (`doing`, `done`, `blocked`, `retired`, `remove`) and which of them spins, the composer (the picked scope, the title's trim, the empty-title refusal, its busy flag), the lifecycle contract (the persistent-plus-budget rule, the one-shot's closed field, the negative-budget refusal, both halves of the dirty gate, the daemon's refusal reported as a refusal), the isolation picker (the sentinel in both directions, the `warden` option, the lock while writing), the two policy lists (the block, and its two "none" sentences), the override block (the invalid verdict and the issue beside it), the identity rows (the scope, the workdir's dash, the self-repair state) and the roster hand-off |
| m101–m106 | `agent-mind-memory.tsx` | the 60-row window, the "how much list is left" sentence, the promote payload and the record it names, the 280-character clip, the Memory-page hand-off, the labelled loading state, and the refusal while a write is in flight |
| m201–m206 | `agent-mind-skills.tsx` | the same window again, the share payload and the skill it names, the 200-character clip, the status tone the run vocabulary cannot answer, the Skills-page hand-off, and the button whose word stays while it is busy |
| m301–m305 | `agent-mind-files.tsx` | the read that fires on expand and only then, the sentence a bundle with no files gets, the error text that replaces an empty list, the workspace-root label, and the second press that closes the row again |
| m401–m403 | `agent-mind-loadmore.tsx` | the added window (a full page, never the whole remainder), the drain and the end marker it prints, and the count beside the button |
| m501 | `agent-detail.tsx` | the lifecycle write the shell hands the panel keeps the agent's other fields |

The shell's single row keeps a five-hundred id because it was written after the five
blocks above, and the ids are blocks rather than a sequence — the table has no hole and
each id appears exactly once.

Two rows carry `nth=2` of `occ=2`, and the report says so beside them: `m006` mutates
the words "standing instructions", which the panel prints in two places, and `m302`
mutates the sentence a bundle with no files gets, which both the panel's own file facet
and the list file carry. Mutating the wrong occurrence would report a catch for a surface
the test does not look at, so the chosen index travels with the row. **58 rows are
`occ=1`, two are `occ=2 nth=2`.**

**Run A is a discovery run and is not the measurement.** This slice's first full run
(**61** mutations, 923 s) came back **58 CAUGHT / 1 ESCAPED / 2 UNKNOWN**, and all three
non-catches were the table's fault rather than the code's:

- `m021` — `max_cycles: effectiveMode === "retire_on_complete" ? 0 : max` replaced by
  `max` — ESCAPED, and it is **EQUIVALENT**: choosing One-shot clears the budget field
  and disables it, so `max` is `0` in that branch whatever the ternary says, and no test
  can tell the mutant from the original. The row leaves the table (with the ids
  renumbered, so the table has no hole) and the guard stays in the source, because a
  form is not the only way a profile can arrive. This is the handling 7d gave its
  `aria-hidden` row.
- `m030` and `m031` were UNKNOWN because their `own` named the wrong test. The report
  showed each dropping one test and naming it — "saves the picked isolation profile" and
  "locks the picker while the panel is writing" — so the `own` string was the fault, not
  the catch. Both are CAUGHT in the pair below with the corrected witness.

### 5.2 Runs B and C

Run B and run C: **60 mutations, all caught with the expected assertion, run twice, and
the two reports are byte-identical** — SHA-256
`E3411FAD5D170931DFBFB244DA2F44431A196737052C13A7012E732A2757CF14`, **17,552 bytes each,
0 lines differing of 60**. Both reports carry `CAUGHT=60` and no other class, and all 60
ids in the table appear exactly once. The reports carry no timing, so the only thing that
may differ between two identical runs is nothing at all.

**This is the FIRST pair, and it survived on the first attempt.** 7d needed three,
because each correction after the run pair touched a gate file or a mutated file; here
the two corrections (`m021` dropped, `m030`/`m031`'s witnesses) landed in the **table**
only — `.temp_files`, which no gate reads — so the tree the pair describes never moved
and there was nothing to repeat. The residue baseline was captured at the start of this
pair, on the corrected table, and §5.3 says it still describes the tree at the end.

**The failure mode 7b found is absent here, and it was looked for.** In 7b a gate was RED
for the whole run, so its failure appeared in the `Hits` column of **every** row. Here the
`Hits` column was read across all 60 rows: **62 distinct failing tests, the most frequent
appearing in 4 rows, none in all 60**, and no row with an empty `Hits` column. A green
verdict over a set that contains a permanently red gate would have shown up as one test
in every row.

### 5.3 The residue scans

The harness restores the tree in `finally`, which is the harness's word about itself and
not evidence, so the **tree** is asked: the six mutated files compared **byte for byte**
against a baseline captured **before** the runs, the file set under `frontend` compared
against the set captured at the same moment, the 14 gates, and the whole frontend
typecheck.

Three scans ran on the reported tree — **after run B**, **after run C**, and **once more by
hand on the finished tree**, after the documentation edits and before the commit. All three
printed `compared 6 file(s) against the baseline`, `frontend file set: 21 line(s) before,
21 now`, `NO RESIDUE — the tree is the tree the gates were asked about`, and exited 0.
The hand run took **20.2 s**, so the gap between one run's report and the next run's first
mutation is long enough to hold a scan that also runs the typecheck.

The twenty-one files in the file set are exactly this slice's, so no file appeared or
vanished under the runs.

**The baseline was captured before this pair and never re-taken, and that is the point.**
The pair's two corrections (the dropped row and the two witnesses) landed in the mutation
**table**, which no gate reads — so the tree the runs started from was already the finished
one, and a baseline re-captured mid-run would have been the thing that made the scans
unbelievable rather than more careful. The scan is asked the only question a table edit
cannot change: is the file, right now, the file it was?

### 5.4 The bundle

`kernel/webui/dist` is committed and CI rebuilds it on Linux and requires the tree to be
unchanged, so the bundle is measured on the tree this slice commits.

**155 → 156 files, 2,944,378 → 2,947,644 bytes (+3,266).** One file appeared (a second
`skills` chunk) and none vanished. Chunks are paired by **prefix**, because Vite renames
a chunk whose content changed: **153 prefixes, 147 identical in size, 6 changed, 82 paths
hash-renamed.**

| prefix | before | after | delta |
|---|---|---|---|
| `assets/skills.js` | 16,108 | 23,589 | **+7,481** |
| `assets/AgentDetail.js` | 138,053 | 140,758 | **+2,705** |
| `assets/index.css` | 139,080 | 139,341 | **+261** |
| `assets/index.js` | 219,324 | 219,368 | **+44** |
| `assets/Skills.js` | 13,366 | 13,405 | **+39** |
| `assets/use-skills.js` | 13,026 | 5,762 | **−7,264** |

Three prefixes carry more than one chunk. Two of them are unchanged in total
(`assets/oversight.js` 16,502 and `assets/sandbox.js` 13,049, both 2 files before and
after); `assets/skills.js` is the one that changed shape, **1 file before and 2 after**,
and its `+7,481` is a redistribution rather than new code: the module group moved out of
`assets/use-skills.js`, which fell from 13,026 to 5,762, exactly the 7,264 the split
freed. The two rows are one move.

The panel's own words resolve in one file and no second one, which is the measurement
that says the growth is this panel: `Mind facets`, `skill bundle files`, `add durable
task` and `__tool-defaults` each appear in **exactly one** file under `dist/assets`,
`AgentDetail-LmTYolo8.js`. A copy in `skills.js`, the split chunk, would have been a
second hit.

**The rebuild reproduces the bundle byte for byte**: a second `npm run build` produced
**156 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of the git
object at `a190b0b8` and never from a remembered number — a file that does not exist
there counts 0 (which is how the five new files report honestly) and a file that does
not exist now counts 0 (which is how the five deleted files report). Two independent
implementations — PowerShell with .NET file IO, and Node with `git show` + `fs` — agree
on **every row, both subtotals and the total** (36 lines each, normalized: 0 differing).

**Group 1, the 21 files this slice touched: 5,620 → 6,749 (+1,129). Group 2, the eleven
files it did not: 4,706 → 4,706 (0).**

| file | before | after | delta |
|---|---|---|---|
| `components/v2/fleet/agent-mind-panel.tsx` *(new)* | 0 | 719 | +719 |
| `components/v2/fleet/agent-mind-memory.tsx` *(new)* | 0 | 132 | +132 |
| `components/v2/fleet/agent-mind-skills.tsx` *(new)* | 0 | 138 | +138 |
| `components/v2/fleet/agent-mind-files.tsx` *(new)* | 0 | 116 | +116 |
| `components/v2/fleet/agent-mind-loadmore.tsx` *(new)* | 0 | 54 | +54 |
| `components/v2/fleet/agent-detail.tsx` | 633 | 651 | +18 |
| `components/ui/v2/rows.tsx` | 42 | 45 | +3 |
| `features/…/AgentDetail.tsx` | 213 | 194 | **−19** |
| `features/…/agentdetail/shared.tsx` | 332 | 159 | **−173** |
| `features/…/agentdetail/MindTab.tsx` *(deleted)* | 234 | 0 | **−234** |
| `features/…/agentdetail/MemoryTab.tsx` *(deleted)* | 112 | 0 | **−112** |
| `features/…/agentdetail/SkillsTab.tsx` *(deleted)* | 101 | 0 | **−101** |
| `features/…/agentdetail/FilesTab.tsx` *(deleted)* | 103 | 0 | **−103** |
| `features/…/agentdetail/tasks.tsx` *(deleted)* | 260 | 0 | **−260** |
| `components/v2/fleet/agent-mind-panel.test.tsx` *(new)* | 0 | 529 | +529 |
| `components/v2/fleet/agent-mind-memory.test.tsx` *(new)* | 0 | 145 | +145 |
| `components/v2/fleet/agent-mind-skills.test.tsx` *(new)* | 0 | 132 | +132 |
| `components/v2/fleet/agent-mind-files.test.tsx` *(new)* | 0 | 80 | +80 |
| `src/v2agentdetail.test.tsx` | 792 | 841 | +49 |
| `features/…/AgentDetail.test.tsx` | 2,388 | 2,399 | +11 |
| `src/ds.v2.test.ts` | 410 | 415 | +5 |
| **group 1** | **5,620** | **6,749** | **+1,129** |
| the model panel, the overview panel, `use-agent-detail.ts`, `trigger-chip.tsx`, `v2/tabs.tsx`, `AgentPage.tsx`, `Roster.tsx`, `DiagTab.tsx`, `CapabilityPanel.tsx`, `comms.tsx`, `AgentActivity.tsx` (11 files) | 4,706 | 4,706 | **0** |
| **TOTAL over the 32 measured files** | **10,326** | **11,455** | **+1,129** |

**Split by what it is: production code +178, tests +951.** Production is five new files
(719 + 132 + 138 + 116 + 54), two files that grew (18 + 3) and four that shrank — five
legacy files deleted (−234 −112 −101 −103 −260) and two that lost what moved
(−19 −173). Tests are the four new files (529 + 145 + 132 + 80) and the three that grew
(49 + 11 + 5).

**The 32-file window is this slice's own, so its TOTAL is not a trend line against 7d's
11,258 → 12,127** — the two windows do not contain the same files. What is comparable
between the two slices is the base side: both read a git object, and 7d's *after* is this
slice's *before* for the files they share.

**The eleven untouched files are a measured zero**, which is what "the other three panels
and the shared row did not move in this slice" means as a number rather than as a promise.

### 5.6 The e2e gate

`scripts/webui-e2e.ps1` boots the real daemon with the `go:embed`-ded SPA and drives
it in headless Chromium — 24 specs, 134 `test()` calls. **One local run of the artifact
this slice commits: `1 skipped`, `133 passed`, `WEBUI-E2E PASS`, exit 0.**

The one skip is not a failure and it is not this test: the trust-level dialog spec
(`v2-policy.spec.ts:119`) skips at **runtime** when the demo daemon governs no
capability ("there is no level to change"), so a run may print `1 skipped` and run 133
tests, or print nothing and run 134. The set is the same either way.

**This is the first green e2e run of the series, and it is the run that settles 7d's
red.** 7d ran the same script four times on one artifact and got 3 red / 1 green, every
red at `v2-council.spec.ts:229-231` — press `Escape`, then
`await expect(picker).toHaveCount(0)` — the shared model picker not closing inside the
seat editor. Here that exact spec, `v2-council.spec.ts:199` ("the shared seat editor
round-trips a membership and reports the daemon's own answer"), **passed**, on an
artifact that contains this slice's changes and no change to the picker or the council
surface. 7c's conclusion — a flake from two Radix layer stacks plus cmdk's own key
handling — is what this run supports, and it supports it from the green side: the same
lines, the same daemon, the other answer.

The local number is reported as it is; **CI, on Linux with its own retries, is the
authority for this gate**, and it is the one gate of the ten whose local result is not
repeatable by design.

## 6. What did not change

- **The other three panels did not move.** Activity, wiring and diag are the next
  three slices (7f … 7h), and §5.5 measures them as the size they were.
- **`nav.tsx` is untouched** — the IA question from V2-3e-4 is still open.
- **`agentdetailrules.test.ts` is unchanged.** This slice moved no rule into
  `lib`: `TASK_BADGE_TONE` is panel-local and the one rule it reads
  (`skillStatusTone`) was already in `lib/skills.ts`. The one-home ledger's
  `@pin` paths are therefore the ones it had.
- **No CHANGELOG entry** — V2 slices have none in the current practice.
- **No legacy primitive is imported by the V2 layer**, and
  `components/ui/feedback` remains the single exception the strangler allows.

### Documentation rows corrected here, and why they are in this slice

Nine edits in `architecture/11-frontend-console.md`, each asserted to match
exactly once (a script that silently matches nothing reports a documentation
update that did not happen). Five rows described files this slice **deletes**,
one row adds the panel that replaces them, one describes the file whose widgets
moved out, and the last two are paragraphs that count what is left:

| row | was | now |
|---|---|---|
| `agentdetail/MindTab.tsx` | "Soul, standing instructions, tasklist, owned memory/skills/files (inner tab row)." | kept, marked **DELETED in V2-3e-7e** |
| `v2/fleet/agent-mind-panel.tsx` | — (the file did not exist) | **added**: the four facets, the board, the contract, the picker, the policies, the overrides, the fact rows, the five hand-offs, and why its four widgets are local |
| `agentdetail/MemoryTab.tsx` · `SkillsTab.tsx` · `FilesTab.tsx` | the three list rows | kept, marked deleted, each naming the file that replaced it — and the skills row says **why**: the old one coloured a status with the RUN-status rule |
| `agentdetail/tasks.tsx` | "`AgentTaskList`, `ToolPolicyBox`. `OperationalTaskList` was deleted in V2-3e-7d …" | **DELETED in V2-3e-7e**, with both widgets' new home named |
| `agentdetail/shared.tsx` | seven widgets | four, and the three that left are named with the reason each left |
| the adapter paragraph | "`OpenPanelTab = Exclude<DetailTab, "model" \| "overview">` (four tabs left)" | the third slot closed — **three tabs left** |
| the surface map row | "… could finally name `button`." | **V2-3e-7e** closed the third, and the native-select debt is 5, not 6 |

**No code changed for any of this.** A documentation table that lists five deleted
files as live, and attributes a moved widget to the file it left, is a second and
wrong map of the tree; leaving it because "the slice that broke it already merged"
is how a map stops being worth reading. `docs/CONSOLE-V2-PLAN.md` and
`architecture/NEXT.md` are updated in the same commit, §5's numbers and no
others.

## 7. What comes next

**V2-3e-7f … 7h — the three panels left.** Each closes one `renderPanel` slot in
the adapter; when the last one closes, `features/agents/components/AgentDetail.tsx`
goes with it and the surface is V2 end to end. The shell already hands every panel
its data through `AgentDetailPanelContext`, so a panel slice is a presentation
change and not a data change.

Both items 7a filed **against a panel** are now paid — the nested controls in
`Overview.tsx` in V2-3e-7d and the native `<select>` in `MindTab.tsx` here.
Two things stay open and neither is a panel's: the borrowed `lifecycle`
intervention slot (a decision surface and a destructive surface still do not ride
one slice), and the IA question in `nav.tsx`.