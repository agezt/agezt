# V2-3c-4 — Automate, part four: the autonomy row, a table and one pulse console

> The fourth slice of the Automate section. The legacy 833-line Autonomy page — a
> stack of glass cards, the whole proactive-heartbeat console, and a hand-rolled
> `role="dialog"` modal around each of its three forms — became a **V2 table** on the
> Radix primitives, with **one pulse console** that the legacy console page renders too.
>
> Evidence for [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md) §4.2 (C9)
> and §7 (O9). Siblings: [377-v2-3c3-…](377-v2-3c3-the-standing-orders-a-table-and-one-form-evidence.md),
> [376-v2-3c2-…](376-v2-3c2-the-schedule-form-one-form-for-both-consoles-evidence.md).

---

## 1. What was there

V2-3c-3 landed the Schedules **list**, the Schedules **form** and the Standing orders
**row**. What it left standing was the last Automate row that is a **list**: the
**Autonomy** view — the daemon's own diary.

The legacy page was **833 nonblank lines** in one file, and it held two different things:

| Piece | What it was |
|---|---|
| the feed | a stack of glass **cards**, one per self-directed event, each with its own category icon, its own category badge, its own inline detail line and its own timestamp |
| `PulseControl` | the whole proactive-heartbeat console: the dial, the cadence, the observer set, the three forms, and the pause/resume master switch |
| `PulseModal` | a hand-rolled `role="dialog"` div with its own overlay and its own close button, wrapped around **each** of the three forms |
| `PulseFormBlock` | a `Disclosure` wrapper around each form's sections |
| `catMeta` | the icon + tone of every category — a local map, exported from the page |
| the derivations | `DIALS`, `CADENCE_PRESETS`, `cadenceLabel`, the `PulseStatus` type, the category counts — all local to the page |

Two things were true of it:

- the modal was a hand-rolled dialog — the one entry `ds.v2.test.ts`'s ledger still
  carried for that file;
- the **feed was a card list**. A card per event is fine when there are three events a
  day. It stops being fine when a batch of sixteen skills is promoted at boot: the wall
  of identical cards buries the one singleton event the operator actually wanted.

## 2. The decision this slice carried

### C9 — the row becomes a table, and the pulse console is written ONCE

So this slice did what V2-3c-1, -2 and -3 did, with the same discipline:

- the **feed became a TABLE** — category · event · detail · when · lineage · actions —
  with the **counts on the filter chips**, and the legacy **burst folding** kept exactly
  (a run of identical consecutive events is one row with a ×N badge);
- the **pulse console became one component**
  (`components/v2/automate/pulse.tsx`), written on the V2 primitives: three Radix
  `Dialog`s for the forms, Radix `ToggleGroup`s for the dial and the cadence, and a
  `Field` for every input;
- the **legacy console page renders that same console** — one implementation, two
  surfaces.

### What the ledger says about that

`ds.v2.test.ts` carried one entry for `features/autonomy/components/Autonomy.tsx: 1` —
one hand-rolled dialog. The rule the ledger states is "when a surface migrates, its
entry is removed HERE — in the same slice that migrated it", and the second tooth of the
ratchet fails on a **stale** entry.

The entry is **paid in this slice** — by the **dialog**, not by the file. The page no
longer hand-rolls a `role="dialog"`, so its count is zero and the entry had to go.

### The derivations moved up too

The category icons and tones, the counts, the dial's fallback, the cadence label, the
quiet window and the observer verdicts moved **up** into `lib/autonomy.ts`, with the rest
of the shared derivations. A feature and a V2 surface must both reach them, and neither
may import the other (`src/boundaries.test.ts`, R2).

A **tone is a key, not a colour**: `lib/autonomy.ts` says "this category is `warn`", and
each console maps the key to its own vocabulary — the legacy flat tokens
(`text-warn`) and the V2 semantic scale (`text-status-warn`). A category that reads
"warn" in one console must read "warn" in the other, and the key is what makes that
possible.

### What did NOT change

A migration that changes rules is a different slice. The rules are the legacy ones:

- the same daemon bodies and the same endpoints — `/api/pulse/{pause,resume,beat,cadence,dial,flush,watch,probe,quiet,unwatch}`;
- the same clamps — a watch needs a path, a probe needs a name **and** a command, quiet
  hours need a window;
- the **runtime-only** nature of the cadence and the dial (they reset to the configured
  default on restart);
- **"Beat now" works even while the pulse is paused** — an explicit one-off override;
- the **legacy feed list stays**: the strangler retires a surface in V2-4, when every
  surface that uses it has migrated. What left the legacy page is the console.

## 3. What this slice built

### 3.1 The table — `components/v2/automate/autonomy.tsx`

| Piece | What it is |
|---|---|
| `AutonomyV2` | the page: the pulse console, the category chips, the repair incident trees, and the table |
| the row | the category (icon + badge), the event title, the ×N burst badge, the detail, the time, the lineage, and the "open incident" action for the doctor rows |

The "Repair incident trees" panel is the **shared** `components/DoctorIncidentTrees` —
not a legacy *primitive* (`components/ui/**`), so the `ds.v2` gate does not forbid it,
and re-implementing an incident tree would be a second implementation of the same
lineage rules.

### 3.2 The pulse console — `components/v2/automate/pulse.tsx`

| Piece | What it is |
|---|---|
| `PulseControlV2` | the console: the state badge, the beats/observers line, the dial, the cadence, the digest flush, "Beat now", the pause/resume switch, the observer set, and the two watch buttons + the quiet-hours button |
| `PulseWatchDiskDialog` | the disk watch form, in a Radix `Dialog` |
| `PulseWatchCommandDialog` | the command-probe watch form, in a Radix `Dialog` |
| `PulseQuietHoursDialog` | the quiet-hours form, in a Radix `Dialog` |

The dial and the cadence are **Radix `ToggleGroup`s** — real radio groups with
`aria-checked`, not rows of buttons with `aria-pressed`. The three forms are **Radix
`Dialog`s** — the focus trap, the Escape handling, the scroll lock, the focus restore and
the `aria-modal` come from the primitive instead of from a div.

One thing the console does **differently**, and it is not a preference: the inputs are
`Field`s, so the **label** is the accessible name. The legacy inputs carried an
`aria-label` ("Watch disk path", "Watch min percent free") because they had no `<label>`
element at all; the V2 ones have a visible label that a screen reader and a click both
find.

### 3.3 The legacy page

`features/autonomy/components/Autonomy.tsx` (833 → 216 nb) keeps its **card list** — the
legacy console still has its own Autonomy row. What it lost is the pulse console, the
three forms, the hand-rolled modal, the form blocks and the local derivations: it
renders the shared V2 console and reads the shared derivations from `lib/autonomy.ts`.

## 4. The gates

### 4.1 The pulse console's contract — `src/v2autonomy.test.tsx` (25 tests)

The legacy pulse console's own tests moved with the console, rewritten against the V2
markup, and they keep the same contract:

- the daemon bodies: pause, resume, beat, cadence, dial, flush, watch, probe, quiet,
  unwatch — the same endpoints, the same argument names;
- the clamps: a watch posts the path and the threshold, a probe posts the name and the
  command, quiet hours post the window;
- the guards: only the observers the daemon calls **removable** offer a remove control;
  the flush button appears only when the digest holds something; a cadence that is not
  a preset is shown but not offered;
- the dial's fallback: an absent dial reads as `balanced`;
- **"Beat now" works while paused** — the explicit override.

The last test in the file is the one that matters most: the **legacy console page
renders THIS pulse console**, not a copy of it. A copy would be a second implementation
of the same rules, and the two would drift.

### 4.2 The table's contract — the same file

The table's own tests: it renders as a real table with its columns and its caption, the
counts are on the chips, the filter filters, a burst folds into one row with a ×N badge,
the repair incident trees are there for the doctor rows, and the empty state says so.

### 4.2.1 The shared derivations' contract — `src/lib/autonomy.test.ts` (+8 tests)

The derivations that moved UP came with their tests: the cadence label, the dial's
fallback, the cadence in seconds, the quiet window, the digest count, the removable
guard, the category tones and the category counts. They are the **shared** layer's
tests, because the derivations are the shared layer's now.

### 4.3 The browser — `frontend/e2e/v2-autonomy.spec.ts` (5 tests)

Against a **real daemon**: the Autonomy row is a real table with a caption and column
headers; the counts are on the chips; the pulse console's dial is a real radio group;
the disk watch opens in a **real dialog** with a labelled field; and the **legacy console
shows the same console** — same labels, same dialog.

The whole Playwright suite is **43/43 green** (38 before this slice, 5 new).

The harness seeds a standing order (`agt standing add --name "e2e standing" --cron "0 8
* * *"`), and creating it is a self-directed event, so the feed has a row to render.

### 4.4 The gates that already held

| Gate | Result |
|---|---|
| `npm run typecheck` | clean |
| `npm run build` | clean (the committed `kernel/webui/dist` is regenerated by it) |
| `npm run deadcode` (knip) | `{"issues":[]}` |
| `npm test` (the whole suite) | **173 files / 1,610 tests, all green** (the baseline was 172 / 1,595 — this slice adds 1 file and 15 tests) |
| Playwright (a real daemon) | **43/43 green** (38 before this slice, 5 new) |
| `go run ./tools/docsindex` | OK |
| `go run ./tools/structure-md -check` | exit 0 |
| `staticcheck ./...` (2026.2.1, GOTOOLCHAIN=go1.26.4) | exit 0 |
| `ds.v2.test.ts` | green — the ledger entry for the legacy Autonomy page is **gone** |
| `tokens.v2.test.ts` | green — no legacy flat colour in the V2 layer |
| `boundaries.test.ts` | green — the V2 layer reaches no feature |

## 5. The proof

### 5.1 The mutation harness — 30 mutations, all caught, run twice

`.temp_files/v2_3c4_mutate.ps1` mutates the four files this slice owns and runs the gate
that is supposed to catch it. The verdicts are separated the way this repo separates
them: **BUILDERR** (the runner could not start) and **NO-TESTS** are never catches, and
a mutation that did not change the tree is a **BAD-COMMAND**.

**30 mutations, 30 CAUGHT, every one with the expected assertion text.** The harness ran
**twice** and the two runs agree, mutation for mutation.

What the mutations cover:

- the dial and the cadence stop changing;
- pause posts to the resume door; "Beat now" fires the flush door; the digest flush
  fires the beat door;
- the disk watch posts no path, or the default threshold instead of the operator's; the
  command probe posts no command; quiet hours post an empty window; the unwatch names
  no observer;
- the flush button is always offered; every observer offers a remove control; "Beat
  now" is disabled while the pulse is paused; a cadence that is not a preset is no
  longer shown;
- the dial's fallback is dropped; the quiet window prints in the wrong shape;
- every category counts as one; the category filter does not filter; the burst is not
  folded;
- the table loses its caption; a column header is renamed away;
- the legacy page stops rendering the shared console; the V2 surface stops rendering it;
- the legacy page hand-rolls a dialog again (the ledger entry is gone, so this now fails
  the gate); the repair incident trees disappear;
- the V2 layer borrows a legacy primitive; the V2 surface reaches up into a feature; a
  V2 surface uses a legacy flat colour.

### 5.1.1 The residue scan

The harness restores the tree from a backup taken at the **start** of the run. If a
previous run left a mutated file behind, that mutated file is what the backup captures,
and every restore faithfully puts the residue back — so a harness can measure a dirty
tree forever and never say so.

`.temp_files/v2_3c4_residue_scan.ps1` is the **inverse** of the harness: for every
mutation it asks what the mutation **adds** and what it **removes** — and there are
three kinds and three rules:

- **REPLACE** (it adds one text and removes another) — residue ⇔ the added text is
  present **and** the removed text is gone;
- **REMOVE** (it only removes) — residue ⇔ the removed text is gone;
- **ADD** (it only adds) — residue ⇔ the added text is present.

The scan is wired into the harness as a **pre-flight** (a dirty tree fails the run before
it starts) and a **post-flight** (the tree the harness leaves behind is *checked*, not
assumed). Both runs of this slice: **pre-flight clean, post-flight clean, residue
0/30**.

The scan found two things about **itself** in this slice, and both were fixed before the
first run:

- the check for "a hand-rolled dialog is back" searched for `role="dialog"` — which the
  legacy page **mentions in a comment**. The gate itself strips comments before
  counting; the scan did not. The check now looks for the mutation's own text.
- the check for "quiet hours post an empty window" searched for `hours: spec,` — which
  is not the text in the file (`hours: spec }`). A check that never matches is a check
  that never fires; it now matches the source.

### 5.2 The bundle

The baseline is **the same tree at `bfe39207`** (the merge of V2-3c-3), measured with the
same script (`.temp_files/measure_bundle_3c4.ps1`: raw bytes and gzip, over the whole
`dist`). The baseline side was extracted from the commit in a scratch worktree and
measured with the same script; the current side was built from scratch.

| | baseline (`bfe39207`) | this slice | change |
|---|---|---|---|
| initial chunk (raw) | 206,212 B | 204,857 B | −1,355 B (−0.66 %) |
| initial chunk (gzip) | 64,721 B | 64,399 B | −322 B |
| CSS (raw) | 137,450 B | 137,406 B | −44 B |
| CSS (gzip) | 21,400 B | 21,393 B | −7 B |
| the legacy Autonomy chunk | 17,621 B | 3,799 B | **−13,822 B (−78.4 %)** |
| the V2 Autonomy chunk (new) | — | 4,370 B | +4,370 B |
| the V2 pulse chunk (new) | — | 12,511 B | +12,511 B |
| the Radix `controls` chunk (new) | — | 4,467 B | +4,467 B |
| the Radix `dialog` chunk (new) | — | 2,391 B | +2,391 B |
| the whole `dist` | 2,769,290 B | 2,775,015 B | **+5,725 B (+0.21 %)** |
| files in `dist` | 130 | 134 | +4 |

The **legacy Autonomy chunk lost 78 % of itself**: the pulse console and the three
forms left it, and what stayed is the list. The whole bundle grew by **5,725 B
(+0.21 %)** for a table that did not exist before, and the price of the second surface
is a fraction of that — the legacy chunk gave 13,822 B back.

The initial chunk **shrank**: the Autonomy surface is a lazy chunk in both trees, and
the console's own code left the entry point for a chunk of its own.

### 5.3 The tree

```
git status --short
 M architecture/11-frontend-console.md
 M architecture/NEXT.md
 M docs/CONSOLE-IA.md
 M docs/CONSOLE-V2-PLAN.md
 M docs/CONSOLE.md
 M frontend/src/App.tsx
 M frontend/src/app/help/monitor.ts
 M frontend/src/ds.v2.test.ts
 M frontend/src/features/autonomy/components/Autonomy.test.tsx
 M frontend/src/features/autonomy/components/Autonomy.tsx
 M frontend/src/lib/autonomy.test.ts
 M frontend/src/lib/autonomy.ts
?? frontend/e2e/v2-autonomy.spec.ts
?? frontend/src/components/v2/automate/autonomy.tsx
?? frontend/src/components/v2/automate/pulse.tsx
?? frontend/src/v2autonomy.test.tsx
```

The tracked source diff, without the rebuilt bundle: **12 files changed, 417
insertions, 1,025 deletions** — the legacy page gave 617 of the deletions and the
legacy test file another 293. Four files are new.

(`kernel/webui/dist` is the rebuilt bundle; it is committed because `go:embed` needs it
and CI proves it is in sync.)

### 5.4 The sizes, measured the same way

Nonblank lines, measured the same way for every file.

| File | before | after | change |
|---|---|---|---|
| `lib/autonomy.ts` | 421 | 579 | +158 |
| `lib/autonomy.test.ts` | 393 | 468 | +75 |
| `components/v2/automate/autonomy.tsx` | — | 247 | new |
| `components/v2/automate/pulse.tsx` | — | 693 | new |
| `features/autonomy/components/Autonomy.tsx` | 833 | 216 | **−617** |
| `features/autonomy/components/Autonomy.test.tsx` | 436 | 143 | −293 |
| `src/v2autonomy.test.tsx` | — | 425 | new |
| `e2e/v2-autonomy.spec.ts` | — | 123 | new |

The legacy Autonomy **feature** — the page and its test file — went from 1,269 nb to
359 nb. The list stayed; the console left. What replaced it is larger, because a table
and a Radix console are bigger than a card list and a hand-rolled modal.

## 6. What did not change

- **The legacy console.** Without `?v2=1` it is the console it was — the legacy Autonomy
  page still serves, with its own card list. What it renders for the heartbeat is now
  the shared V2 console, which is the point.
- **The nav.** The Autonomy view keeps its id (`autonomy`), the Automate row keeps its
  place, and no surface was added or renamed. The `#incident/<id>` addressing still
  resolves to the Autonomy row.
- **The daemon's contract.** No endpoint changed shape; the browser posts the same
  bodies it always posted, to the same endpoints.
- **The rules.** The refusals, the clamps, the presets and the runtime-only cadence and
  dial are the legacy ones.

## 7. What comes next

**V2-3c-5 — the Workflows list.** The legacy Workflows view (1,471 lines) holds the
workflow list and the React Flow **canvas**. The list is the slice; the canvas
(V2-3c-6) is deliberately **last**, because it is the most interactive surface in the
section and the one most likely to need a second attempt.
