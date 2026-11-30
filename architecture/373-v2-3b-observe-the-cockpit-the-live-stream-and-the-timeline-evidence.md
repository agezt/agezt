# V2-3b — Observe: the cockpit, the Live Stream and the Timeline

> **Status:** shipped. **Date:** 2026-11-30. **Slice:** the Observe section of
> the console redesign planned in
> [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md).
> **Base:** `main` at `e7230e49` (PR #1040, the V2-3a Talk surfaces).
>
> **What this slice is:** the strangler moves the **Monitor row** of the
> Observe section — the Mission Control cockpit and the Live Stream — onto the
> V2 tokens and the V2 primitives, and the section gains a **new surface**:
> the **Timeline**, a second reading of the same events, read as a story.
>
> **What it is not:** the Runs row, and the deletion of the legacy Observe
> surfaces — they keep serving until V2-4. **0 view ids changed, 36 ids
> intact, 1 added** (`timeline`). Without `?v2=1` the console still shows the
> legacy Mission Control and the legacy Live Stream.

---

## 1. What was there

| Measured | Where | What it was |
|---|---|---|
| **2** rows in the Observe section | `src/nav.tsx` (Observe) | `overview` (Mission Control · Live Stream) and `runs` |
| **289** lines | `features/observe/components/MissionControl.tsx` | the cockpit: four tiles, an attention list, a live-stream strip, a system rail — on the legacy tokens and the legacy widgets |
| **190** lines | `components/EventFeed.tsx` | the Live Stream: a flat firehose, filtered by **category prefix** (`lib/eventmeta`), searching kind/subject/actor/correlation |
| **11** categories | `lib/eventmeta.ts` | `task` · `llm` · `tool` · `policy` · `budget` · `steer` · `provider` · `context` · `knowledge` · `system` · `other` — chosen by the event's **name** |
| **1** missing surface | — | nothing anywhere answered *"what happened to THAT run?"* |

The Live Stream is the console's **diagnostic** and it does its job: it shows
every event, unfiltered, with the payload one click away. What it cannot do is
tell a **story**. A run's events are scattered through the firehose,
interleaved with every other run's, and the row says only what the event is
*called* — `approval.requested`, `tool.invoked`, `task.completed`.

The Runs list is the other half: one row per run, with a status, and the
detail behind a click. It answers *"show me the history"*, not *"show me what
the agent actually did"*.

And the categorisation itself had a blind spot the V2 taxonomy does not: the
categories are chosen by the kind's **prefix**, so `approval.requested` (a
human is in the loop **right now**) and `approval.granted` (the decision
**landed**) land in the same bucket. They are different phases of a run.

---

## 2. The decisions this slice carried

### 2.1 O4 — the Timeline sits BESIDE the Live Stream (decided by the owner)

The Live Stream keeps its own row, its own `feed` id, every event and every
payload. It stays raw, because raw is what a diagnostic is for.

The Timeline is a **second reading of the same events**: grouped into runs,
named after what each run was for, and read in the order they happened.

- *What raw thing did the daemon just do?* → **Live Stream**
- *What happened to that run?* → **Timeline**

### 2.2 O5 — the address is `timeline`

A fresh id for a fresh surface. The retired `activity` keeps its own meaning
(it stays an alias for `runs`), so nothing that used to mean "the activity log"
changes meaning because a new surface took the word "timeline".

### 2.3 The slice was split in two — and why

The plan's table says *"V2-3b — Observe — Monitor, Runs, Timeline"*. It ships
as **two** slices:

| Slice | What moves | Why |
|---|---|---|
| **V2-3b** (this one) | the **Monitor row** (Mission Control + Live Stream) and the new **Timeline row** | two new V2 surfaces and the taxonomy they share — the new work |
| **V2-3b2** | the **Runs row** and its run detail | `components/RunDetail.tsx` is **878 lines** — the largest single surface in this section — and rewriting it is a project of its own, not a line in a diff |

One slice, one PR, `main` green between them — the rule the whole programme
runs on.

---

## 3. What this slice built

### 3.1 The taxonomy — `components/v2/observe/kinds.ts` (439 lines)

Every journal event is folded into three things, and the module is **pure**
(no React, no clock, no network), so it is unit-tested directly and the
surfaces that use it cannot drift apart:

1. a **PHASE** — where the event sits in a run's arc: `wake` (why it started),
   `plan` (what it decided), `act` (what it did), `guard` (what challenged it
   or asked for a human), `outcome` (how it ended), `other` (everything else,
   including the daemon's own life);
2. a **TONE** — `muted` · `accent` · `good` · `warn` · `bad`;
3. a **SUMMARY** — one line assembled from the payload the event actually
   carries: *"completed — done"*, *"file.write needs approval — outside the
   workspace"*, *"spent $0.0042"*.

The phase is a **reading**, not a namespace: `approval.requested` is a `guard`
and `approval.granted` is an `outcome`, even though they share a prefix.

### 3.2 The surfaces

| File | Lines | What it is |
|---|---|---|
| `components/v2/observe/monitor.tsx` | 347 | the V2 **Mission Control**: four tiles (events/sec, runs in flight, awaiting you, spend today), the attention queue, the runs in flight, the system rail and **where to look next** |
| `components/v2/observe/live-stream.tsx` | 181 | the V2 **Live Stream**: every event the browser has seen, the phase chips, a search that reads the **summary**, a correlation filter, a pause, and a payload pane |
| `components/v2/observe/timeline.tsx` | 303 | the **Timeline**: the events grouped into runs, each run named after its intent, each event saying what it means |
| `components/v2/observe/groups.ts` | 70 | the grouping: consecutive events, ordered by journal sequence |
| `components/v2/observe/filters.tsx` | 211 | the shared filter bar and its state |
| `components/v2/observe/poll.ts` | 76 | the polled read that **keeps the last value** when a poll fails |

### 3.3 The primitives

| File | Lines | What it is |
|---|---|---|
| `components/ui/v2/tiles.tsx` | 144 | `StatTile` / `StatGrid` / `StatRow` — one metric widget in the console's semantic tones (the legacy `metric-widget.tsx` stays for the legacy console) |
| `components/ui/v2/json.tsx` | 123 | `JsonView` — a payload printed as a tree of rows, the V2 answer to the legacy `JsonView` |

### 3.4 The Timeline's history — the honest part

The browser's SSE buffer holds the last **300** events. That is a **window**,
not a history: a run that finished an hour ago is gone from it.

So when the operator **focuses** a run, the Timeline reads that run's arc from
the **journal** (`/api/journal?correlation_id=…`) and merges the live events
into it (`lib/rundetail.mergeEvents`, de-duplicated by journal sequence). The
focused run is therefore complete however long ago it happened.

The global view is the live window, and the header says so: *"the last 300
events"* until a run is focused, *"this run's full history"* after.

**Known gap, not fixed here:** `/api/journal` over HTTP exposes only
`correlation_id`, `kind` and `limit` — and its grep walks the journal from the
**oldest** event, so a global "recent events" read is not available over HTTP
today. The `journal_tail` operation exists in the kernel but is not in the
HTTP route table. That is a daemon-side gap, not a console one; the Timeline
works around it by reading a run's arc per run.

### 3.5 The nav

The Timeline is a **new row** in the Observe section, with a permanent id.
It is marked **V2-only**:

- the legacy nav does not draw the row (a nav entry that opens something else
  is a lie — `src/components/AppNav.tsx`);
- the legacy ⌘K does not offer it;
- a legacy `#timeline` lands on **Mission Control** (`resolveActiveView` in
  `src/App.tsx`) rather than on a blank page — the hash keeps saying
  `timeline`, so the same bookmark lands on the right thing in the V2 console.

---

## 4. The gates

### 4.1 The Observe contract — `src/v2observe.test.tsx` (27 tests)

The taxonomy (six), the grouping (two), the shared filters (three), the nav
row (three), the cockpit (three), the Live Stream (four) and the Timeline
(four).

### 4.2 The browser — `frontend/e2e/v2-observe.spec.ts` (5 tests)

The Timeline row in the V2 nav, `#/timeline` addressable, **O4** (the Live
Stream keeps its own tab beside the Timeline), the V2 cockpit on the Monitor
row, and **the legacy console without a Timeline** (no row, and `#timeline`
lands on Mission Control).

### 4.3 The primitive gate grew a tooth — `src/ds.v2.test.ts`

The "no hand-rolled interactive role" rule now covers **every migrated
surface**, not only Talk: `components/v2/talk/` **and** `components/v2/observe/`.
A `role="menu"`, `role="listbox"`, `role="switch"` or `role="combobox"` in
either is a listbox that owns its own focus management — exactly the debt the
migration is paying.

### 4.4 The documented-surface ratchet moved — and it moved the docs

The Timeline is a row and a view, so the console's surface grew: **27 rows →
28**, **36 views →37**. Four gates notice a surface that changes without the
docs following:

| Gate | What it holds | What it forced |
|---|---|---|
| `src/nav-docs.test.ts` | every surface count in `README.md`, `docs/CONSOLE-IA.md` and `docs/CONSOLE.md` equals what `nav.tsx` ships | the three counts updated (28 rows / 37 views) |
| `src/consoledoc.test.ts` | `docs/CONSOLE.md` names every section, row and view | the Timeline added to the Observe map, marked as V2-only |
| `src/app/help/help.test.ts` | every nav view id has a help topic | a **`timeline` topic** written, and the `mission` and `feed` topics rewritten for the V2 surfaces |
| `src/nav.test.ts` | a view is findable by a word that is not in its label | the Timeline's keywords |

**The help topics are not decoration here.** They are the console's manual,
and the Monitor and Live Stream had just changed shape — the topics that
described *"category chips"* and *"the last 60 seconds"* were describing
surfaces that no longer existed in the V2 shell.

---

## 5. The proof

### 5.1 The mutation harness — 20 mutations, all caught, the harness run twice and agreeing

`.temp_files/v2_3b_mutate.ps1`:

| Mutation | Gate | Expected | Got |
|---|---|---|---|
| the guard lane collapses into outcome | `v2observe.test.tsx` | CAUGHT | CAUGHT |
| a run no longer starts with a wake | `v2observe.test.tsx` | CAUGHT | CAUGHT |
| a failure stops being a failure | `v2observe.test.tsx` | CAUGHT | CAUGHT |
| the summary stops reading the payload | `v2observe.test.tsx` | CAUGHT | CAUGHT |
| the approval summary loses the reason | `v2observe.test.tsx` | CAUGHT | CAUGHT |
| the timeline stops splitting runs | `v2observe.test.tsx` | CAUGHT | CAUGHT |
| the timeline stops ordering by sequence | `v2observe.test.tsx` | CAUGHT | CAUGHT |
| the search stops reading the summary | `v2observe.test.tsx` | CAUGHT | CAUGHT |
| the run filter stops filtering | `v2observe.test.tsx` | CAUGHT | CAUGHT |
| the timeline stops being V2-only | `v2observe.test.tsx` | CAUGHT | CAUGHT |
| the timeline row loses its address | `v2observe.test.tsx` | CAUGHT | CAUGHT |
| the live stream stops filtering | `v2observe.test.tsx` | CAUGHT | CAUGHT |
| a row stops opening its payload | `v2observe.test.tsx` | CAUGHT | CAUGHT |
| the timeline stops reading the journal | `v2observe.test.tsx` | CAUGHT | CAUGHT |
| the run header stops naming the run | `v2observe.test.tsx` | CAUGHT | CAUGHT |
| the spend tile prints microcents | `v2observe.test.tsx` | CAUGHT | CAUGHT |
| an observe surface uses a legacy flat colour | `tokens.v2.test.ts` | CAUGHT | CAUGHT |
| the V2 layer borrows a legacy primitive | `ds.v2.test.ts` | CAUGHT | CAUGHT |
| an observe surface hand-rolls a listbox | `ds.v2.test.ts` | CAUGHT | CAUGHT |
| the V2 layer reaches into a feature | `boundaries.test.ts` | CAUGHT | CAUGHT |

### 5.2 What the harness found

**A mutation that did not mutate.** The first version of *"a failure stops
being a problem"* changed `k === "task.failed"` in the tone function. It
changed the file — and changed **nothing**: the same condition also matched
`k.endsWith(".failed")`, so `task.failed` was still a `bad` event and every
test still passed. The harness reported it as **PASSED**, not as a catch,
which is the whole point of the classification: a mutation that does not
change the behaviour is not evidence. The mutation was rewritten to change
the **return** (`"bad"` → `"warn"`), and that one is caught.

**A freeze that was one event behind.** The Live Stream's pause kept the
frozen snapshot in a **ref**, filled by an effect — which runs *after* the
render that reads it. The list therefore showed the previous event set, and
the first paint showed an empty stream. The snapshot is **state** now.

**A JSON printer that never folded.** The V2 `JsonView` guarded its recursion
with `depth >= 4 || (isObject && !isArray)` — so a plain object always took
the *raw JSON* branch and never printed as a tree. The guard is now the depth
alone.

### 5.3 The tree

| Check | Command | Result |
|---|---|---|
| frontend suite | `npx vitest run --maxWorkers=4` | **1,535 passed / 1,535** (168 files, 98.7 s) |
| e2e (real daemon, headless Chromium) | `npx playwright test` | **20 passed / 20** (40.7 s) — the 15 legacy specs plus the 5 new V2 Observe ones |
| typecheck + build | `npm run build` | ✅ |
| dead code | `npm run deadcode` | `{"issues":[]}` |
| docs index | `go run ./tools/docsindex` | OK |
| structure | `go run ./tools/structure-md -check` | OK |
| staticcheck | `staticcheck ./...` | clean (no findings) |

### 5.4 The bundle

The three surfaces are **lazy chunks** — the V2 console is behind a flag and
the legacy console keeps serving the old ones, so none of them belongs in the
initial bundle:

| chunk | size |
|---|---|
| `monitor-*.js` | 9.05 kB |
| `live-stream-*.js` | 5.65 kB |
| `timeline-*.js` | 5.51 kB |
| `filters-*.js` (shared by all three) | 10.55 kB |
| `poll-*.js` | 0.55 kB |

The **initial** chunk did grow, and the growth is accounted for:

| | before (`e7230e49`) | after | delta |
|---|---|---|---|
| raw bytes | 196,391 | 200,792 | **+4,401 B (+2.2%)** |
| gzip | 61.96 kB | 63.33 kB | **+1.37 kB** |

Measured, not guessed: the help-file revert below splits it in two.

| part | bytes | what it is |
|---|---|---|
| the nav entry, the app wiring and the filter bar | **+1,738 B** | code |
| the help topics (the `timeline` topic + the rewritten `mission` and `feed`) | **+2,663 B** | prose |

Measured by reverting the help file, rebuilding and reading the chunk again —
the split is not an estimate. The lesson is worth keeping: **the console's
manual lives in the initial chunk** (the help drawer is imported eagerly), so
writing a help topic is a bundle decision, not only a writing decision. A
later slice that lazy-loads the manual would take that cost off the initial
bundle for good.

---

## 6. What did not change

- **36 view ids**, all still addressable. One id added (`timeline`).
- **0 default-install behaviour.** Without `?v2=1` the legacy nav still shows
  the legacy Mission Control and the legacy Live Stream, and the legacy ⌘K
  still does not offer a Timeline.
- **The legacy Observe surfaces** — `MissionControl.tsx` (289 L) and
  `EventFeed.tsx` (190 L) are untouched and still serving; they are deleted in
  V2-4, not here.
- **The Runs row** — still the legacy surface, until V2-3b2.
- **The data layer** — no endpoint, no type, no client change. The Timeline
  reads `/api/runs` and `/api/journal`, both of which the console already
  read.
- **The boundary rules** — R1 and R2 were NOT widened. The V2 Observe
  surfaces import `app/` and `lib/`, never `features/`.
- **The legacy `lib/eventmeta.ts`** — untouched. The V2 taxonomy is a new
  vocabulary, not a rewrite of the old one; the Live Stream's legacy
  categorisation still serves the legacy console.

---

## 7. What comes next

**V2-3b2 — Observe, part two: the Runs row.** The Runs list and the run
detail (`components/RunDetail.tsx`, 878 lines) move to the V2 layer: the
bucket tabs, the filter, the live phase per running run, the stop action, and
the run detail — phase steps, tool calls with their policy verdicts, the
steer controls, the rollback drawer.

The strangler rule is the same as everywhere else: the legacy Runs keeps
serving until the V2 one is ready, and the legacy console is byte-for-byte
unchanged until then.
