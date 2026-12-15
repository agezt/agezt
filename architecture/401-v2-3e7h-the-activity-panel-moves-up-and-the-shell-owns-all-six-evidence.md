# V2-3e-7h — Fleet, part sixteen: the last panel moves, and the shell owns all six

V2-3e-7b cut `AgentDetail` into a shell that owns the data and six panels that
arrive one per slice. **V2-3e-7c** moved the Model panel, **V2-3e-7d** the
Overview panel, **V2-3e-7e** the Mind panel, **V2-3e-7f** the Wiring panel and
**V2-3e-7g** the Diagnostics panel. This slice moves the **sixth and LAST**:
the Activity tab — the summary band (operational state, live pulse, run count,
spend, last activity), the three views (the journal-derived activity timeline,
the agent's own runs with inline run detail, and the live raw-log tail), and
the focused-run panel.

This one arrives as **one** legacy file: `features/agents/components/AgentActivity.tsx`
(**282 nonblank**, 300 lines) and its test
(`features/agents/components/AgentActivity.test.tsx`, **81 nonblank**, 1 test).
**Both are deleted.** The port is
`components/v2/fleet/agent-activity-panel.tsx` (399 nonblank) and its own test
`agent-activity-panel.test.tsx` (757 nonblank, **30 tests**). With this slice
`OpenPanelTab` has no member and the shell's `renderPanel` slot is gone: all
six panels are the shell's own imports.

The legacy file was measured from `git show HEAD:` at the 7g merge
(`e03e129f`): 282 nonblank. The "602 nonblank" quoted in 7f's and 7g's
next-slice notes was a mis-measurement; the historical evidence 400 is not
rewritten, and this slice's base side and the NEXT block use the measured 282.

## 1. What was there

`AgentActivity.tsx` lived beside the Roster page rather than under
`agentdetail/`, because M953 extracted it out of Roster so the Roster inline
drill-in and the Command Center share one copy. It was the whole Activity tab,
one file, no writes.

| legacy file | nonblank | legacy primitives it borrowed | the writes it owned |
|---|---|---|---|
| `features/agents/components/AgentActivity.tsx` | 282 | `ui/skeleton` (`SkeletonList`), `ui/badge` (`Badge` + `statusVariant`), `components/JsonView` (`ErrorText`), the app's `useEvents` feed; plus the root-shared `RunDetailLoader` (`components/RunDetail.tsx`) and `IncidentBadges` (`components/IncidentBadges.tsx`) | — (read-only: `/api/agents/activity`, `/api/runs`) |

Two facts decided the shape of this slice:

1. **It has TWO callers, and they are the whole surface.** The shell mounts it
   as the `activity` tab; the legacy Roster page (`features/agents/components/Roster.tsx`)
   renders it inline under a row when `activityFor === p.slug`. Since R2
   (`boundaries.test.ts`) forbids shared → feature and not feature → shared, a
   feature importing a component from `components/v2/` is the allowed
   direction. A file with two callers does not get a feature-local copy; it
   moves to one shared home and both callers import that one file.
2. **It was built from the legacy primitive layer**, which a `components/v2/**`
   surface may not import (`ds.v2.test.ts`'s allowance holds exactly one entry,
   `components/ui/feedback`). So it could not have moved as it stood.

The live feed itself is not a file: `useEvents` is an app context, and the
rules that fold the event stream already lived in `lib/agentactivity.ts`
(V2-3e-4), with `incidentEventSummary` / `incidentBadgeItem` /
`isIncidentFamilyEvent` in `lib/incidentevents.ts`.

## 2. The decisions this slice carried

### D1 — the panel moves whole; there is no second copy

The legacy file and its test are deleted and the panel moves to
`components/v2/fleet/agent-activity-panel.tsx` (export `AgentActivityPanel`).
The shell imports it directly; the legacy Roster page imports the same file
from the V2 layer. The gate that holds this proves
`features/agents/components/AgentActivity.tsx` and its test do not exist, and
that Roster imports `@/components/v2/fleet/agent-activity-panel` and no longer
names the feature path.

### D2 — the feed is borrowed, not moved

7f left this slice one question: the panel shares the Roster surface's live
feed, so does the feed move or is it borrowed? `useEvents` is an app context,
not a file, and its folding rules already sit in the shared layer, so nothing
moves but the panel: it reads the same context the legacy file read, and its
own test drives the context's `subscribe` and `events` directly.

### D3 — `RunDetailLoader` and `IncidentBadges` do not move

Both are root-shared components with other callers, so the panel imports them
from `components/RunDetail.tsx` and `components/IncidentBadges.tsx` — the same
division 7g made for `AgentRepair`.

### D4 — the slot closes, and the shell owns all six

`OpenPanelTab` and the `renderPanel` prop are deleted. The shell's panel table
is now complete instead of partial:

```ts
const MOVED_PANELS: Record<
  DetailTab,
  (ctx: AgentDetailPanelContext, slots: AgentDetailPanelSlots) => ReactNode
> = {
  activity: (c) => (
    <AgentActivityPanel
      slug={c.slug}
      initialOpenRun={c.activityFocusRun}
      initialTab="activity"
    />
  ),
  // …the five panels that moved in 7c…7g
};
```

The render is `{MOVED_PANELS[id](ctx, slots)}` — there is no `moved ? … :
renderPanel(…)` branch any more, and a `DetailTab` that lost its panel would
be a compile error. The legacy adapter
(`features/agents/components/AgentDetail.tsx`) loses the `activity` case, the
`AgentActivity` import and the `OpenPanelTab` type; it remains only as the
mount point for the one fold a caller still draws (`renderLifecycle` →
`LifecycleInterventionPanel`, `agentdetail/LifecyclePanel.tsx`, which the
Overview panel still borrows). When that fold's slice lands, the adapter file
goes with it and the strangler retires the surface in V2-4.

### D5 — the debt this tab carried is paid, and the wire did not move

- The hand-rolled strip of three `<button>`s is ONE Radix `ViewTabs` root
  (`label="Activity views"`, three `ViewTabPanel`s): trigger and panel are
  paired, an inactive view is not in the DOM, arrow keys move the selection,
  and the tab badge is drawn only for a positive count (`undefined` is "not
  loaded yet" and zero is "nothing to show").
- A clickable row is a real `<button type="button" aria-expanded={focused || open}>`
  instead of a `<div>` with `onClick`; a row with no correlation id is not a
  control and prints the same body as a plain `div`.
- The states and primitives are the V2 ones: `LoadingState`, `EmptyState`,
  `ErrorState` and `Badge`. `activityTone` maps the rule's `"muted"` to the V2
  `neutral`; `runStatusTone` spells out the four status answers locally
  (`completed` → good, `failed`/`abandoned` → bad, `running` → accent, the
  rest neutral) because a V2 panel may not import the legacy `statusVariant`.
- Two small behaviour changes came with the states and are pinned by tests:
  the load effect clears the previous error at its start (`setErr(null)`) and
  `ErrorState` carries a retry (`onRetry` bumps the reload counter), where the
  legacy `ErrorText` had no retry; and clicking the focused run's own row
  closes the focus without then opening it inline.
- What did NOT change is the wire and the rules: `/api/agents/activity` with
  `{ ref: slug, limit: "60" }` and `/api/runs` fetched in parallel, the filter
  that keeps only `x.agent === slug`, the 700 ms debounce over matching
  events, `filterAgentLogEvents`, `agentActivityPulse`,
  `agentActivityOperationalState`, the focus/inline contract (a focused run
  stays in ONE top panel and is never duplicated inline) and every label,
  sentence and `title` are the legacy ones verbatim.

### D6 — one discovery run, a corrected table, and a fresh pair

Run A (123 rows, 1,569 s) was the discovery run: **116 CAUGHT, 4 ESCAPED,
2 UNKNOWN, 1 BUILDERR**. Seven rows were wrong, not the code:

- three lines could not change any test's answer — a state initialiser the
  mount effect immediately overwrites, a `clearTimeout` over a line that React's
  render batching makes unobservable, and an `|| e.subject` fallback that
  `incidentEventSummary` already returns (it trims and returns the subject for
  non-incident events). They were dropped from the table.
- two replacements swapped a `Set` for `[]` while the callee calls `.has`,
  which crashed the test (`UNKNOWN` — a crash is never a catch). They became
  `new Set<string>()`.
- `money(totalSpent + 1)` adds one microcent, which `toFixed(4)` rounds away;
  it became `+ 1_000_000_000`.
- a `Partial<Record<…>>` type edit was written with one closing `>`, so the
  module failed to parse (`BUILDERR`); it is now spelled over multiple lines
  with both brackets.

The four corrected rows (m025, m033, m052, m117) were probed alone: **4/4
CAUGHT in 48 s**. The final table has **120 rows**.

The first full B/C pair was rejected instead of reported. Its B read
`E7C6FD37…A857F6` and its C read `3DD191AC…491A27`; the one differing line was
m010's `Hits` column, where C listed the debounced-burst test and B did not.
The cause was the test file: the `subscribe` mock's unsubscribe did not remove
its callback from the mock's listener array, so a listener from an earlier
mount could fire again and start a second timer — a race in the test harness,
not in the panel. The mock now splices its callback out on unsubscribe; the
whole suite was re-run (220 files / 2,603 tests), the residue baseline was
captured again, and a fresh pair B and C ran on the final tree. The fresh pair
is the one reported in §5.

## 3. What this slice built

### 3.1 `components/v2/fleet/agent-activity-panel.tsx` (new, 399 nonblank)

`AgentActivityPanel({ slug, initialOpenRun, initialTab = "activity" })`:
`DrillTab = "activity" | "runs" | "logs"`. It reads `useEvents`, keeps the
tab, the two feeds (`items` and `runs`), the error, the focused run, the
inline run and the reload counter; the load effect fetches both endpoints,
resets the error, stores the activity list and the filtered runs, and ignores
a late answer after unmount. An event matching this agent
(`agentActivityEventMatches`) bumps the counter after 700 ms, and a new slug,
subscription or run-correlation set re-subscribes. `filterAgentLogEvents`
folds the rolling SSE buffer into the log view; `agentActivityPulse` and
`agentActivityOperationalState` produce the two summary badges. The layout is
the summary band (two badges with the detail in `title`, run count, spend,
last active, and the truncated detail line only when a doctor, delegation or
mailbox signal is present), the optional `ErrorState` (title *"This agent's
activity could not be read"*, message, retry), the optional focused-run panel
(`focused run` + correlation + a ghost close button, `RunDetailLoader
status="running"`), and the `ViewTabs` strip: Activity (kind tag, summary,
focused badge, time; correlated rows are `<button aria-expanded>`; the focused
row closes the focus, another row opens/closes its inline `RunDetailLoader`),
Runs (status badge from `runStatusTone`, intent or correlation or `"run"`,
`spent · time`, focused badge; the inline loader takes the row's own
`status={r.status}`), Logs (kind tag, `IncidentBadges` on incident-family
events, `incidentEventSummary(e) || e.subject || ""`, time).

### 3.2 The shell, the adapter, the deletions

- `components/v2/fleet/agent-detail.tsx` — 699 → 697 (−2): the import, the
  `activity` entry first in `MOVED_PANELS`, the complete `Record<DetailTab,
  …>` type, `OpenPanelTab` deleted, the `renderPanel` prop and its branch
  deleted, and the render is `{MOVED_PANELS[id](ctx, slots)}`.
- `features/agents/components/AgentDetail.tsx` — 126 → 102 (−24): the
  `AgentActivity` import, the `OpenPanelTab` import, the `renderPanel` prop
  and the whole `renderPanel` switch are gone; `renderLifecycle` stays.
- `features/agents/components/Roster.tsx` — 1,097 → 1,097 (0): line 18 imports
  `AgentActivityPanel` from `@/components/v2/fleet/agent-activity-panel`, and
  the call under the row became `<AgentActivityPanel …/>` with the same props.
  The nonblank count is a measured zero because both replaced lines kept their
  length.
- `components/v2/fleet/roster.tsx` — 879 → 880 (+1): comment-only, saying where
  the panel moved and both callers.
- Deleted: `features/agents/components/AgentActivity.tsx` (282) and
  `features/agents/components/AgentActivity.test.tsx` (81).

### 3.3 The tests

- `components/v2/fleet/agent-activity-panel.test.tsx` (new, 757): **30 tests**
  — the summary band (awake with the live run and its numbers, quiet and
  sleeping, the three detail-bearing signals doctor / delegation / mailbox, an
  incident-only signal folded into the tooltip), the strip (three real tabs
  with their panels paired, click navigation with an inactive view not in the
  DOM, arrow keys, the initial tab, the positive-only count badge and its
  absence while loading, at zero and when every list is empty), the Activity
  timeline (a row's kind/summary/time, only a correlated row is a control,
  inline open and second-click close, the focused run kept in one top panel,
  the empty state, the focused header and its close control, a new
  `initialOpenRun` clearing the inline run and switching view, the focused
  row's own click closing the focus), the Runs view (rows with the status
  badge and the spend · time, all four status tones plus the correlation and
  `"run"` fallbacks, inline detail with the row's own status, the empty
  state), the Logs view (live tail with incident badges, an event with no
  summary, the empty state), the live feed (one debounced re-read after a
  burst, no re-read for another agent's event, re-subscribe on a new agent and
  stop on unmount), and the failed read naming itself and retrying on demand.
- `src/v2agentdetail.test.tsx` — 914 → 939 (+25, 55 tests): the new test
  "draws the Activity panel itself, and never asks the caller for that slot";
  the fold and write probes now ride the last borrowed slot
  (`renderLifecycle`) instead of the deleted `renderPanel`, as does the new
  `outerTab` helper; the hand-off assertions step onto the real Activity
  panel's inner tablist; the source-reading test proves the adapter has no
  `renderPanel`, `OpenPanelTab` or `AgentActivity`, the shell's table is a
  complete `Record<` drawing `<AgentActivityPanel`, the new panel is in the
  token-discipline file list, the two legacy files do not exist and Roster
  imports the V2 panel.
- `AgentDetail.test.tsx`, `Roster.test.tsx`, `boundaries.test.ts`,
  `ds.v2.test.ts` and `tokens.v2.test.ts` are untouched gates: the first two
  drive the same surface through its integration paths and stayed green; the
  two R2 gates' allowances are unchanged.

## 4. The gates

| gate | result |
|---|---|
| `tsc --noEmit` | exit 0 |
| `knip --reporter json` | `{"issues":[]}` |
| the whole vitest suite | **220 files / 2,603 tests passed** |
| the 7-file gate set (the one every mutation was asked of) | green (7 files / 210 tests) |
| the 14 Go gates (`v2_3e7b_go_gates.ps1`) | 0 findings on every one: gofmt · vet · build · test openapi · staticcheck · structure-md · archcheck · bodydoor · deadcodecheck · depscheck · sdkgen · changelog-lint · docclaimscheck · docsindex |
| `go test -count=1 ./...` | exit 0 |
| gitleaks, frontend (`--no-git`) | `no leaks found` (7.58 MB), exit 0 |
| gitleaks, repo with baseline | `no leaks found` (480.76 MB / 3,083 commits), exit 0 |
| `npm run build` + a second build | 156 files, **0 byte-differing, 0 disappeared** |
| `webui-e2e.ps1` | **134 passed**, `WEBUI-E2E PASS`, exit 0 (first local run, 2.3 m) |

The 7 gates are
`agent-activity-panel.test.tsx` · `v2agentdetail.test.tsx` ·
`AgentDetail.test.tsx` · `Roster.test.tsx` · `boundaries.test.ts` ·
`ds.v2.test.ts` · `tokens.v2.test.ts`.

**The local set is not a subset of what CI runs.** CI runs the whole suite, the
Go gates and the bundle check on Linux; the local set here is a superset of the
files this slice touches, and the whole suite ran too.

## 5. The proof

### 5.1 The mutation table

**120 mutations over 4 files**, asked of the **same 7 gates for every mutation**
— narrowing the set per mutation would let a mutation "pass" by being run
against the wrong tests. Classes are separated because a harness that cannot
tell its own failure from a catch reports a green run over a red tree:
`CAUGHT` (an assertion failed **and** the failing test is the one whose name
carries this rule), `ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND`,
`UNKNOWN`. A crash is never a catch.

| range | file | what it breaks |
|---|---|---|
| m001–m113 | `agent-activity-panel.tsx` | the two tone maps (muted→neutral and the four run-status answers), the initial tab and default, the `initialOpenRun` effect (its guard, the focus set, the inline clear, the tab set, both deps), the load effect (`setErr(null)`, both endpoints and the limit, the ref, the items and the filtered runs, the catch, both deps), the live subscription (`runCorrs` Set, the match guard and its negation, the 700 ms timer, the unsubscribe, the deps), the log filter and its correlation set, pulse and operational state, both counts, the positive-only tab badge and its +1, the three view labels, the re-read gate and its three empty sentences and loading labels, the three row kinds/summaries/times, the focused and inline flags, the correlated-row gates, the focused-row `aria-expanded` and click branch, the inline open/close payloads and both `RunDetailLoader` props, the run status badge (fallback and tone), the intent fallback order, the spend·time, the two summary badge swaps and value/title fallbacks, the detail line's OR and print, the error title/message/retry, the focused panel gate/title/close/status, the `ViewTabs` value/onValueChange/label, the three panel values, the empty sentences, the log kind, the incident-badge gate and the event summary |
| m114–m117 | `agent-detail.tsx` | the activity entry's `initialOpenRun`, its `initialTab`, the render drawing every panel (drawn as overview only), and the complete `Record` type (back to `Partial`) |
| m118 | `features/agents/components/AgentDetail.tsx` | the `renderLifecycle` prop passed undefined |
| m119–m120 | `features/agents/components/Roster.tsx` | the inline panel's `initialOpenRun`/`initialTab` and its `slug` |

Six rows carry a count beside them, and the report says so: **114 rows are
single-occurrence; six carry `2/1` or `2/2`** — m082, m084 and m085 are the
three two-row patterns at their first occurrence and m099, m101 and m102 the
same three at their second (the focused badge, `aria-expanded`, and the
`if (focused)` branch appear once in the Activity timeline and once in the
Runs view). The chosen index travels with the row, because mutating the wrong
occurrence would report a catch for a surface no test looks at.

### 5.2 Runs B and C

**120 mutations, all caught with the expected assertion, run twice, and the two
reports are byte-identical** — SHA-256
`E7C6FD37AD5A7538DCD0C716E533A1591497AF9C0B2F538E8822A57B30A857F6`, **63,841
bytes each, 0 lines differing of 120**. Both reports carry `CAUGHT=120` and no
other class, and all 120 ids appear exactly once. The reports carry no timing,
so the only thing that may differ between two identical runs is nothing at all.
Run B took 1,407 s and run C 1,489 s.

Run A is the discovery run described in §2 D6 — it is **not** the reported
proof (it had 123 rows and seven wrong ones, and the first full pair before
the test-mock fix was rejected). The recorded pair is the fresh B and C on the
final tree, after the test mock and the residue baseline were fixed.

**The failure mode 7b found is absent here, and it was looked for.** In 7b a
gate was RED for the whole run, so its failure appeared in the `Hits` column of
**every** row. Here the `Hits` column was read across all 120 rows: **397 hit
entries, 85 distinct failing tests, the most frequent appearing in 19 rows,
none in all 120**, and **no row with an empty `Hits` column**. A green verdict
over a set that contains a permanently red gate would have shown up as one test
in every row.

### 5.3 The residue scans

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence, so the **tree** is asked: the four mutated files
compared **byte for byte** against a baseline captured **before** the pair, the
file set under `frontend` compared against the set captured at the same moment,
the 7 gates, and the whole frontend typecheck.

Two scans ran on the reported tree — **after run B** and **after run C** — and
both printed `compared 4 file(s) against the baseline`, `frontend file set: 9
line(s) before, 9 now`, `NO RESIDUE — the tree is the tree the gates were asked
about`, and exited 0. A third ran by hand on the finished tree, after the
documentation edits and before the commit, with the same output.

The nine lines in the file set (five modified, two deleted, two untracked) are
exactly this slice's, so no file appeared or vanished under the runs.

### 5.4 The bundle

`kernel/webui/dist` is committed and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

**156 → 156 files, 2,947,098 → 2,947,220 bytes (+122).** No file appeared and
none vanished. Chunks are paired by **prefix**, because Vite renames a chunk
whose content changed: **153 prefixes, 151 identical in size, 2 changed, 80
paths hash-renamed.**

| prefix | before | after | delta |
|---|---|---|---|
| `assets/Roster.js` | 33,590 | 33,798 | **+208** |
| `assets/AgentDetail.js` | 141,218 | 141,132 | **−86** |

Three prefixes carry more than one chunk and all three are unchanged in total
(`assets/oversight.js` 16,502, `assets/sandbox.js` 13,049, `assets/skills.js`
23,589 — two files each before and after).

The slice's own words resolve in one file and no second one, which is the
measurement that says this bundle is this panel: `Activity views`, `Close
focused run` and `This agent's activity could not be read` each appear in
**exactly one** file under `dist/assets`, `Roster-B8Bp7YeT.js` (the chunk the
panel is shared into, since both the shell and the legacy Roster page import
it).

**The rebuild reproduces the bundle byte for byte**: a second `npm run build`
produced **156 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of
the git object at `HEAD` (`e03e129f`) and never from a remembered number — a
file that does not exist there counts 0 (which is how the two new files report)
and a file that does not exist now counts 0 (which is how the two deleted files
report). Two independent implementations — PowerShell with .NET file IO, and
Node with `git show` + `fs` — agree on **every row, all three subtotals and the
total** (24 lines each, normalized: 0 differing).

**Group 1, the 9 files this slice touched: 3,083 → 3,175 production (+92) and
995 → 1,696 tests (+701). Group 2, the fifteen files it did not: 5,492 →
5,492 (0).**

| file | before | after | delta |
|---|---|---|---|
| `components/v2/fleet/agent-activity-panel.tsx` *(new)* | 0 | 399 | +399 |
| `features/…/AgentActivity.tsx` *(deleted)* | 282 | 0 | **−282** |
| `components/v2/fleet/agent-detail.tsx` | 699 | 697 | **−2** |
| `features/…/AgentDetail.tsx` | 126 | 102 | **−24** |
| `features/…/Roster.tsx` | 1,097 | 1,097 | 0 |
| `components/v2/fleet/roster.tsx` | 879 | 880 | +1 |
| `components/v2/fleet/agent-activity-panel.test.tsx` *(new)* | 0 | 757 | +757 |
| `features/…/AgentActivity.test.tsx` *(deleted)* | 81 | 0 | **−81** |
| `src/v2agentdetail.test.tsx` | 914 | 939 | +25 |
| **group 1, production (6 files)** | **3,083** | **3,175** | **+92** |
| **group 1, tests (3 files)** | **995** | **1,696** | **+701** |
| the five mind-panel files, the model, overview, wiring (panel, comms, probes) and diag (panel, capability) panels, `use-agent-detail.ts`, `trigger-chip.tsx` and `LifecyclePanel.tsx` (15 files) | 5,492 | 5,492 | **0** |
| **TOTAL over the 24 measured files** | **9,570** | **10,363** | **+793** |

**Split by what it is: production +92, tests +701.** Production is one new
file (399) against the deleted legacy file (−282), the shell (−2), the adapter
(−24), the legacy Roster page (0, a two-line swap of equal length) and the V2
roster comment (+1): 399 − 282 − 2 − 24 + 0 + 1 = 92. Tests are the new
file (757), the deleted legacy test (−81) and the one grown file (+25).

**The 24-file window is this slice's own, so its TOTAL is not a trend line
against 7g's 23-file window (10,417)** — the two windows do not contain the
same files.

**The fifteen untouched files are a measured zero**, which is what "the five
panels that already moved, their helpers, the shell's data machine, the shared
chip and the one fold the adapter still mounts did not move in this slice"
means as a number rather than as a promise.

### 5.6 The e2e gate

`scripts/webui-e2e.ps1` boots the real daemon with the `go:embed`-ded SPA and
drives it in headless Chromium — 24 specs, 134 `test()` calls. **A local run of
the artifact this slice commits: `134 passed` (2.3 m), `WEBUI-E2E PASS`, exit
0** — on the first attempt, so there is no earlier local run to record this
time (7g's four-run record is in evidence 400, §5.6). CI, on Linux with its
own retries (`retries: 2` in `playwright.config.ts`), remains the authority
for this gate.

## 6. What did not change

- **The daemon.** No Go file, no route, no schema, no payload: this is a
  frontend move plus the panel it moved to.
- **The shell's read set.** `use-agent-detail.ts` and the fold are untouched.
- **`lib/agentactivity.ts` and `lib/incidentevents.ts`.** The rules the panel
  calls are untouched; their own tests are untouched.
- **`components/RunDetail.tsx` and `components/IncidentBadges.tsx`.** Untouched:
  root-shared, other callers, imported not moved.
- **The two R2 gates.** `boundaries.test.ts`'s `ALLOWED` is still empty, and
  `ds.v2.test.ts`'s allowance is still the single `components/ui/feedback` entry.
- **`agentdetail/LifecyclePanel.tsx`.** Untouched: the adapter's `renderLifecycle`
  slot still borrows it for the Overview panel.
- **`components/v2/fleet/roster.tsx`.** Comment only.
- **No CHANGELOG entry** — V2 slices have none in the current practice.

### Documentation rows corrected here, and why they are in this slice

Four edits in `architecture/11-frontend-console.md`, each asserted to match
exactly once (a script that silently matches nothing reports a documentation
update that did not happen), plus the two living documents in the same commit:

| row | was | now |
|---|---|---|
| the surface map row | "…`OpenPanelTab` is down to one (`activity`)." | **V2-3e-7h** closed the sixth and LAST: the panel is `components/v2/fleet/agent-activity-panel.tsx`, `features/agents/components/AgentActivity.tsx` is DELETED, and `OpenPanelTab` and the shell's `renderPanel` slot are both GONE — all six panels are the shell's own imports, and the adapter is a mount point for `renderLifecycle` |
| the adapter paragraph | ended "…where it is still shared with the incident page). |" | **V2-3e-7h** appended: the `activity` case, its import, `OpenPanelTab` and `renderPanel` are gone; the shell draws all six from its own `MOVED_PANELS: Record<DetailTab, …>`; the adapter borrows only `renderLifecycle` → `LifecycleInterventionPanel` |
| `components/AgentActivity.tsx` row | "Agent's own runs + spend/last-active + filtered live log (`/api/agents/activity`, `/api/runs`). |" | kept, marked **DELETED in V2-3e-7h**, naming the new panel and its two callers, and saying the feed is borrowed from `useEvents` rather than moved |
| `components/v2/fleet/agent-activity-panel.tsx` | — (the file did not exist) | **added**: what the panel is (the summary band, the three views as ONE Radix `ViewTabs` root, the focused run and inline detail, the log tail), the two endpoints, the 700 ms debounce, two callers and one implementation |

`architecture/NEXT.md` (the landed 7h block and "the next slice is not another
panel") and `docs/CONSOLE-V2-PLAN.md` (the V2-3e row: 7h SHIPPED) are updated
in the same commit, §5's numbers and no others. **No code changed for any of
this.** A documentation table that lists a deleted file as live, or says the
shell still asks the caller for a panel it draws itself, is a second and wrong
map of the tree.

## 7. What comes next

**No panel is left.** V2-3e's six panels are all shipped:

- `OpenPanelTab` has no member and the shell's `renderPanel` slot is gone.
- The legacy adapter (`features/agents/components/AgentDetail.tsx`) is a mount
  point, not a surface: its only remaining piece is `renderLifecycle` →
  `LifecycleInterventionPanel` (`agentdetail/LifecyclePanel.tsx`), the one fold
  the Overview panel still borrows. When that fold's slice lands, the adapter
  file goes with it and the strangler retires the surface in V2-4.
- The next surface is **V2-3f** (Knowledge); the open IA question in `nav.tsx`
  is still open and is not a panel's.
