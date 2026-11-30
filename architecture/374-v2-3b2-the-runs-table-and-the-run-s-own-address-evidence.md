# V2-3b2 — Observe, part two: the Runs table and the run's own address

> **Status:** shipped. **Date:** 2026-11-30. **Slice:** the second half of the
> Observe section of the console redesign planned in
> [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md).
> **Base:** `main` at `002fab55` (PR #1041, the V2-3b Observe surfaces).
>
> **What this slice is:** the strangler moves the **Runs row** of the Observe
> section onto the V2 layer — and, in doing so, gives every run a **permanent
> address**. The Runs list becomes a **table**; the run's detail becomes **its
> own page**, addressed at `#runs/<correlation_id>`.
>
> **What it is not:** the deletion of the legacy Runs surfaces — they keep
> serving until V2-4. **0 view ids changed, 37 ids intact, 0 added.** Without
> `?v2=1` the console still shows the legacy Runs list, and a legacy
> `#runs/<id>` lands on that list rather than on nothing.

---

## 1. What was there

| Measured | Where | What it was |
|---|---|---|
| **424** lines | `features/runs/components/Runs.tsx` | the Runs view: a list of **expandable rows**, bucket filters, a live phase per running run, a cancel button per running row |
| **878** lines | `components/RunDetail.tsx` | the run detail — the **largest single surface** in this section: the summary, the phase timeline, the tool calls, the steer controls and the rollback drawer, all rendered **under the row** |
| **166** lines | `lib/rundetail.ts` | the run detail's fold: tool calls grouped by `call_id`, `mergeEvents`, `deriveDetail` |
| **42** lines | `lib/runfocus.ts` | the cross-view "open this run" signal — a module-level store, not an address |
| **1** missing thing | — | a run had **no address**. The detail was a **row state**, so "the run that failed at 14:02" could not be bookmarked, shared, or linked from the Timeline |

The legacy shape is not wrong — it is a list of expandable rows, which is a
reasonable thing to build. But it has three costs.

1. **The list stops being a list.** A row that grows to 800 pixels means the
   operator has lost their place in the history. There is no "back to the
   list" except collapsing the row again — and the collapse chevron is now 800
   pixels above.
2. **Only one run is inspectable at a time.** To compare the run that failed
   with the run that worked, the operator opens one, reads it, collapses it,
   scrolls, opens the other, and holds the first in their head.
3. **The detail has no address.** It is a row state, so it cannot be copied,
   bookmarked or sent to a colleague.

---

## 2. The decisions this slice carried

### 2.1 O8 — a run's address is a hash PREFIX, not a view id

The address is `#runs/<correlation_id>` — the same shape as `#agent/<slug>`
(`lib/agentnav.ts`) and `#incident/<id>` (`lib/incidentnav.ts`).

A run is a **thing** the operator looks at, not a **destination** they navigate
to. So the Runs row keeps its single `runs` view, the nav surface count does
not move (**28 rows / 37 views / 8 sections**, unchanged), and the ⌘K palette
does not grow an entry that needs a run id to mean anything. The address space
gains exactly one new shape.

The correlation id is the only identifier a run can be addressed by: the
`task.received` and `task.completed` events of one run share it, the runs list
keys on it, the approvals carry it, and the Timeline groups by it.

### 2.2 C5 — the Runs row becomes a table, and the detail becomes a page

The plan's §4 gained **C5** for this. The table is one row per run with the
columns an operator scans — status, intent, the live phase while it runs, the
duration, when it started — and the row's intent is a **link** to the run's
address. A link, not a button: the address can be copied, bookmarked and
opened in a new tab, which is the whole reason the detail is a page and not an
expanded row.

### 2.3 The legacy surfaces stay where they are

The strangler rule, unchanged: the legacy Runs view and the legacy
`components/RunDetail.tsx` are **untouched** and still serving. They are deleted
in V2-4, not here.

---

## 3. What this slice built

### 3.1 The surfaces

| File | Lines (nonblank) | What it is |
|---|---|---|
| `components/v2/observe/runs.tsx` | 388 | the V2 **Runs table**: the filter chips with their counts, the search, the live phase, the confirmed stop, and a link per row to the run's own address |
| `components/v2/observe/run-detail.tsx` | 1,246 | the **run's own page**: the summary, the phases, the tool calls and their policy verdicts, the steer controls, the rollback, and the raw events |
| `lib/runnav.ts` | 60 | the addressing: `RUN_HASH_PREFIX`, `openRun(correlationId)`, `runIdFromHash(hash)` — pure, so it is unit-tested without a DOM |

### 3.2 The primitives

| File | Lines (nonblank) | What it is |
|---|---|---|
| `components/ui/v2/table.tsx` | 138 | the console's **one table**: `Table` (caption required), `TableHead`, `TableHeaderRow`, `TableHeaderCell` (`scope="col"`), `TableBody`, `TableRow`, `TableCell`. The plan's **G6** says it plainly: no native `<table>` outside the shared primitive |
| `components/ui/v2/button.tsx` | 132 (+33) | `ButtonLink` — a **link that looks like a button**. The V2 button renders a `<button>`, and a `<button>` that navigates is a control that lies about what it is: middle-click does nothing, "copy link address" does not exist, and a screen reader announces a button where a link belongs |

### 3.3 The address — `lib/runnav.ts`

```ts
export const RUN_HASH_PREFIX = "runs/";
export function openRun(correlationId: string): void;
export function runIdFromHash(hash?: string): string | null;
```

It is **pure** — the hash is an argument, not a global read — so it is
unit-tested without a DOM. It tolerates the optional leading `#`/`#/` the
router also strips, round-trips the percent-encoding `openRun` applied, treats
a blank id (`#runs/`) as no selection, and names a run **literally** rather
than crashing on a malformed `%`-escape.

### 3.4 The wiring

| Where | What |
|---|---|
| `nav.tsx` | `viewFromHash()` resolves `#runs/<id>` to **`runs`** — the Runs row stays the current destination |
| `App.tsx` | a `runId` state beside `agentSlug`/`incidentId`; the V2 console renders `RunDetailV2` when it is set, and the ⌘K palette's *"Open run …"* command calls `openRun` instead of the legacy expand-and-scroll signal |
| `components/v2/observe/timeline.tsx` | each run's header carries an **open-run link** to `#runs/<id>` — the address exists to be linked to |

### 3.5 The detail reads the JOURNAL

The browser's SSE buffer holds the last **300** events. That is a **window**,
not a history: a run that finished an hour ago is gone from it.

So the run's page reads that run's arc from the **journal**
(`/api/journal?correlation_id=…`) and folds the live events on top
(`lib/rundetail.mergeEvents`, de-duplicated by journal sequence). A run that
finished an hour ago still reads in full; a run that is still going keeps
moving.

### 3.6 The browser's rows are NARROWINGS of the daemon's rows

The V2 surfaces do not hand-write the daemon's field names. They **narrow** the
generated catalog:

| Browser type | Derived from |
|---|---|
| `RunRow` (the table's row) | `Pick<RunsListResponseRunsItem, "correlation_id" \| "status" \| "intent" \| "duration_ms" \| "started_unix_ms" \| "phase" \| "tool">` |
| `Step` (the page's phase) | `Pick<AutonomyFeedResponseItemsItem, "kind" \| "phase" \| "detail">` |
| `RemoteArtifact` (the page's peer artifact) | `Pick<ArtifactListResponseEntriesItem, "id" \| "ref" \| "name" \| "mime" \| "kind" \| "source" \| "size">` |

So a renamed daemon field is a **compile error** in the browser, not a column
that silently goes blank — and the payload-types ratchet (`app/api/payloadtypes.ratchet.test.ts`)
needs no new pin for any of them: a view whose fields are inherited from the
daemon's row names no daemon field **by hand**.

---

## 4. The gates

### 4.1 The Runs contract — `src/v2runs.test.tsx` (25 tests)

The address (five), the nav (two), the table (six), the list (five), the run's
own page (nine), and the derived facts (three).

### 4.2 The browser — `frontend/e2e/v2-runs.spec.ts` (5 tests)

The Runs row is a real table, every run has a link to its own address, that
address opens the run's own page, the Runs row stays the destination (and the
browser's back button works), and the legacy console lands on the list.

### 4.3 The gates that already held

No gate was widened and no allowance was added. The slice is held by the
gates that were already in place:

| Gate | What it held here |
|---|---|
| `src/ds.v2.test.ts` | the V2 layers borrow **no** legacy primitive (the one allowance is `components/ui/feedback`, the toast provider), and no migrated surface hand-rolls an interactive role — `components/v2/observe/` has been in that rule since V2-3b |
| `src/tokens.v2.test.ts` | no V2 surface names a legacy flat colour — every class is a semantic token |
| `src/boundaries.test.ts` | the V2 layers import `app/` and `lib/`, never `features/` |
| `src/app/api/payloadtypes.ratchet.test.ts` | the browser's payload views are pinned to the daemon's catalog — satisfied by the **narrowings** above |
| `src/nav-docs.test.ts`, `src/consoledoc.test.ts`, `src/app/help/help.test.ts` | the documented surface matches the shipped surface — the counts did not move, but the **`runs` help topic** was rewritten for the new shape and the `timeline` topic gained the open-run link |

---

## 5. The proof

### 5.1 The mutation harness — 21 mutations, all caught, the harness run twice and agreeing

`.temp_files/v2_3b2_mutate.ps1`:

| Mutation | Gate | Expected | Got |
|---|---|---|---|
| the address stops being recognised | `v2runs.test.tsx` | CAUGHT | CAUGHT |
| the address stops being written | `v2runs.test.tsx` | CAUGHT | CAUGHT |
| the run's address stops resolving to the Runs row | `v2runs.test.tsx` | CAUGHT | CAUGHT |
| the Runs row loses its view id | `v2runs.test.tsx` | CAUGHT | CAUGHT |
| the table loses its caption | `v2runs.test.tsx` | CAUGHT | CAUGHT |
| the header cell loses its scope | `v2runs.test.tsx` | CAUGHT | CAUGHT |
| a run's row stops linking to its own address | `v2runs.test.tsx` | CAUGHT | CAUGHT |
| the outcome filter stops filtering | `v2runs.test.tsx` | CAUGHT | CAUGHT |
| the "All" chip stops counting the total | `v2runs.test.tsx` | CAUGHT | CAUGHT |
| the search stops filtering | `v2runs.test.tsx` | CAUGHT | CAUGHT |
| the live phase stops being shown | `v2runs.test.tsx` | CAUGHT | CAUGHT |
| the stop stops being confirmed | `v2runs.test.tsx` | CAUGHT | CAUGHT |
| the run's page stops reading the journal | `v2runs.test.tsx` | CAUGHT | CAUGHT |
| the phases stop being derived | `v2runs.test.tsx` | CAUGHT | CAUGHT |
| a refused call reads as allowed | `v2runs.test.tsx` | CAUGHT | CAUGHT |
| a finished run still offers the steer controls | `v2runs.test.tsx` | CAUGHT | CAUGHT |
| the cancel stops arming | `v2runs.test.tsx` | CAUGHT | CAUGHT |
| a run surface uses a legacy flat colour | `tokens.v2.test.ts` | CAUGHT | CAUGHT |
| the V2 layer borrows a legacy primitive | `ds.v2.test.ts` | CAUGHT | CAUGHT |
| a run surface hand-rolls a listbox | `ds.v2.test.ts` | CAUGHT | CAUGHT |
| the V2 layer reaches into a feature | `boundaries.test.ts` | CAUGHT | CAUGHT |

### 5.2 What the harness found

**A chip that counted the wrong thing.** The **"All"** chip is the TOTAL of the
loaded rows — but the first implementation counted the runs whose status the
console had no chip for, which is the empty set. The table read *"All 0"* with
two rows on screen. The unit test caught it; the mutation *"the 'All' chip
stops counting the total"* now pins it.

**A mutation that did not mutate.** The first version of *"the stop stops being
confirmed"* removed `if (!ok) return;` — the **cancel** path. The test
confirms the run, so that guard was never reached: the file changed and the
behaviour did not, and the harness reported **PASSED**. The mutation was
rewritten to remove the **wait** (`const ok = await ui.confirm({…}` →
`const ok = true; void ui.confirm({…}`), which is the behaviour that actually
matters — the stop cannot happen until the operator says yes.

### 5.3 The tree

| Check | Command | Result |
|---|---|---|
| frontend suite | `npx vitest run --maxWorkers=4` | **1,560 passed / 1,560** (169 files) |
| e2e (real daemon, headless Chromium) | `npx playwright test` | **25 passed / 25** — the 20 legacy specs plus the 5 new V2 Runs ones |
| typecheck + build | `npm run build` | ✅ |
| dead code | `npm run deadcode` | `{"issues":[]}` |
| docs index | `go run ./tools/docsindex` | OK |
| structure | `go run ./tools/structure-md -check` | OK |
| staticcheck | `staticcheck ./...` | clean (no findings) |

### 5.4 The bundle

The two new surfaces are **lazy chunks** — the V2 console is behind a flag and
the legacy console keeps serving the old Runs view, so neither belongs in the
initial bundle:

| chunk | size |
|---|---|
| `runs-*.js` (the table) | 8,242 B |
| `run-detail-*.js` (the run's own page) | 25,355 B |

The **initial** chunk grew, and the growth is accounted for:

| | before (`002fab55`) | after | delta |
|---|---|---|---|
| raw bytes | 200,792 | 202,502 | **+1,710 B (+0.85%)** |
| gzip | 63,335 B | 63,812 B | **+477 B** |
| the stylesheet | 137,666 B | 137,829 B | **+163 B** |

Both ends were measured the same way — the base blob read out of git, the new
one read off disk, and the gzip taken with the same compressor on each — so
the delta is a measurement and not an estimate. It is small because the two
surfaces are lazy: only the nav wiring, the router line and the address
parsing are in the initial chunk.

---

## 6. What did not change

- **37 view ids**, all still addressable. **0 added**, **0 removed** — the
  address space gained one *shape* (`#runs/<id>`), not a view.
- **28 rows / 8 sections** — unchanged. The Runs row is still one row.
- **0 default-install behaviour.** Without `?v2=1` the legacy nav still shows
  the legacy Runs view, the legacy ⌘K still expands a row rather than opening
  a page, and a legacy `#runs/<id>` lands on the Runs list.
- **The legacy Runs surfaces** — `features/runs/components/Runs.tsx` (424 L) and
  `components/RunDetail.tsx` (878 L) are untouched and still serving; they are
  deleted in V2-4, not here.
- **The data layer** — no endpoint, no type, no client change. The run's page
  reads `/api/journal` and `/api/runs`, both of which the console already read.
- **The boundary rules** — R1 and R2 were NOT widened. The V2 Run surfaces
  import `app/` and `lib/`, never `features/`.
- **The legacy `lib/rundetail.ts`** — untouched. The V2 page imports the pure
  parts of it (`mergeEvents`, `num`, the `ToolCall` type) and re-derives its
  own fold, so importing the legacy *module* would not pull the legacy
  widgets into the V2 chunk.

---

## 7. What comes next

**V2-3c — Automate.** Workflows (a 1,537-line page), Triggers (Schedules ·
Standing orders — a 1,514-line page) and Autonomy move to the V2 layer.

The strangler rule is the same as everywhere else: the legacy surfaces keep
serving until the V2 ones are ready, and the legacy console is byte-for-byte
unchanged until then.
