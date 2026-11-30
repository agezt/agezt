# V2-3c-1 — Automate, part one: the Schedules table and the shared derivations

> The first slice of the Automate section. The legacy Schedules view was a
> stack of cards, each carrying twelve badges; it is now a **table**, and the
> derivations both surfaces depend on moved **up** out of `features/` so the V2
> layer can reach them without importing a feature.
>
> Evidence for [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md) §4.2
> (C6) and §7 (O9). Sibling: [374-v2-3b2-…](374-v2-3b2-the-runs-table-and-the-run-s-own-address-evidence.md).
>
> **AMENDMENT (V2-3c-2).** Two predictions in this document did not come true, and
> this note says so rather than letting the document lie about them. §2.3 and §7
> said the legacy `features/schedules/components/page.tsx` would be **deleted** in
> V2-3c-2, and that the `ds.v2.test.ts` ledger entry for that file would be paid
> **by the deletion**. It was **not** deleted: the decision changed (C7). The
> legacy page is a *surface*, not a form — and it now **opens the same V2 form**
> the V2 table opens, so there is one implementation of the create/edit rules
> instead of two that could drift. The hand-rolled dialog is gone all the same,
> so the ledger entry was **still paid** in V2-3c-2: the page simply has no
> `role="dialog"` left. See
> [376-v2-3c2-…](376-v2-3c2-the-schedule-form-one-form-for-both-consoles-evidence.md).

---

## 1. What was there

The Automate section is the largest in the console: Workflows (1,471 nb), the
Schedules page (1,462 nb), Standing (1,030 nb) and Autonomy (833 nb) — about
**5,960 nb** of legacy surface. That is more than one reviewable PR, so it is
cut by surface (O9).

This slice is the **Schedules list**. What was there, measured the same way
everywhere in this repo (nonblank lines, the baseline produced by the same
method):

| File | nb | What it was |
|---|---|---|
| `features/schedules/components/page.tsx` | 1,462 | the page, the form, the modal, the card list |
| `features/schedules/lib/shared.ts` | 574 | 22 pure derivations — counts, labels, health passports, attention reasons |

The page's **list** was a stack of cards. Each card carried twelve badges of
its own — the cadence, the source, the target, the agent, the workflow, the
tool, the model, the assure count, the last status, the frequency warning, the
target health, the countdown — plus an inline disclosure of the raw fields.

A card that carries twelve badges is not a row. It is a paragraph with a
border around it, and the operator cannot compare two schedules without
reading both of them end to end. "Which one fires soonest? Which two are
blocked? Which ones did the agent arm for itself?" are questions a **column**
answers and a card does not.

Two more things were true of that surface, and both are facts about the
**legacy** page, not about the console:

- its filter was a hand-rolled segmented control (two `aria-pressed` groups),
  and its create/edit form lived in a hand-rolled `role="dialog"` modal — the
  one entry `ds.v2.test.ts`'s ledger still carries for this file;
- **the derivations lived under `features/`**. The V2 layer may not import a
  feature (`src/boundaries.test.ts`, R2), so a V2 Schedules surface could not
  have reached `features/schedules/lib/shared.ts` for its arithmetic. It would
  have had to re-implement it — and two copies of "which schedules need
  attention" drift apart the moment one of them is fixed.

## 2. The decisions this slice carried

### 2.1 O9 — the section is six slices, and the Workflows canvas rides last

The section is cut by surface: the Schedules list, the Schedules form,
Standing, Autonomy, the Workflows list, and the Workflows **canvas**.

The canvas is last because it is the most interactive surface in the section —
the node editor's `toFlow`/`fromFlow` round trip, drag and connect, the node
panel. A canvas failure and a list failure are different failures, and a slice
that carries both cannot be reviewed for either.

The Schedules **list and form are separate slices** because a form is not a
field on a list: the legacy form is 596 lines with its own hand-rolled
dialog, its own pickers, four inputs and three textareas. Putting it in the
same PR as the table would make the PR's diff unreadable, and it would make
the table's correctness unverifiable — the form's failure and the table's
failure would arrive together.

### 2.2 C6 — the Schedules row becomes a table, and the derivations move up

- The **row** is a table: status · schedule · cadence · target · next fire ·
  last · actions.
- The **counts** move onto the filter chips, so "Attention 3" is visible
  before the operator opens the bucket.
- The **attention reasons** are shown in words, not as a colour.
- The **derivations** move to `lib/schedules.ts`, where both the legacy view
  and the V2 surface reach the same copy.

### 2.3 The legacy page stays where it is

The legacy `features/schedules/components/page.tsx` **stays**, and it stays
**1,462 nb** — this slice does not shrink it by a line.

That is deliberate, and it is the one number in this document that moved the
wrong way if you read it quickly. The legacy page holds the list **and** the
form, and the form is V2-3c-2. Deleting the legacy page before the V2 form
exists would delete the only way to create a schedule. So:

- the legacy ledger entry (`ds.v2.test.ts` → `features/schedules/components/page.tsx: 1`)
  **stays**, and it stays true — the file still has one hand-rolled dialog;
- the legacy page now shares its derivations with the V2 surface instead of
  owning them, which is the part of the migration that *can* happen first.

The ledger entry is paid in **V2-3c-2**, in the same slice that deletes the
file that carries it. That is the rule the ledger itself states: "When a
surface migrates, its entry is removed HERE — in the same slice that migrated
it."

## 3. What this slice built

### 3.1 The surface — `components/v2/automate/schedules.tsx` (642 nb)

- The **table** (`components/ui/v2/table.tsx`), one row per schedule, with a
  caption and scoped column headers.
- The **filter chips** with their counts — over the **whole** list the daemon
  returned, not over the rows the browser happens to hold.
- The **attention badge** and the **reasons in words** next to it.
- The **fire history** in its own table, cursor-paginated by
  `useScheduleFiresPager`.
- The actions that need **no form**: run now, pause/resume, remove — and
  **pause attention**, the one-click answer to "these jobs are firing into a
  wall". Remove and pause-attention are confirmed; run-now is not, because the
  operator asked for exactly that.

**New schedule and Edit are not here.** They are V2-3c-2. A form is not a
field on a list.

### 3.2 The primitive — `components/ui/v2/filter-chips.tsx` (84 nb)

The Runs row already had the honest filter — a pressed/unpressed button per
bucket with the count beside the label — written out inline. The Schedules
row needs the same thing, so it became a **primitive** rather than a second
copy, and `components/v2/observe/runs.tsx` was moved onto it in this slice.

That is a scope note, stated plainly: the Runs row was touched so that the
filter markup exists **once**. The markup is byte-for-byte the same
(`role="group"` with an accessible name, one `<button>` per filter with
`aria-pressed`, the count in a `tabular-nums` span), so the Runs behaviour
did not change — and the Runs contract test (25 tests) proves it.

### 3.3 The shared derivations — `lib/schedules.ts` (535 nb)

`features/schedules/lib/shared.ts` **moved** to `lib/schedules.ts`
(`git mv`, so the history follows it), and its five wire types were rewritten
as **narrowings of the generated daemon catalog**:

```ts
export type Sched = Partial<ScheduleListResponseSchedulesItem> & { id: string };
export type ScheduleFire = Partial<ScheduleFiresResponseFiresItem>;
export type ScheduleAgent = Partial<AgentListResponseProfilesItem> & { slug: string };
export type ScheduleWorkflow = Partial<WorkflowListResponseWorkflowsItem> & { name: string };
export type ScheduleTool = Partial<ToolListResponseToolsItem> & { name: string };
export type ScheduleSystemTaskInfo = Partial<ScheduleSystemTasksResponseSystemTaskInfoItem> & { name: string };
```

They were **hand-written copies** of the daemon's shapes — 28 fields written
out by hand for `Sched` alone. Now a renamed daemon field is a **compile
error** instead of a column that silently goes blank, and `Partial` keeps the
"may be absent" semantics the console has always had.

The move is why the file is **535 nb** and not 574: 28 hand-written fields
became 6 narrowings.

The ratchet that pinned the old path moved with it
(`payloadtypes.ratchet.test.ts`: `@own features/schedules/lib/shared.ts:ScheduleTargetCounts`
→ `@own lib/schedules.ts:ScheduleTargetCounts`).

### 3.4 The wiring — `App.tsx`

The V2 surface is a **lazy chunk** (`components/v2/automate/schedules.tsx`),
chosen in the app layer where the shell flag lives. The legacy console is
byte-for-byte unchanged: `?v2=1` decides, and without the flag the old page
serves.

### 3.5 The browser's rows are NARROWINGS of the daemon's rows

```ts
type ScheduleRow = Pick<Sched, "id" | "intent" | "model" | "agent" | "target" | … >;
```

The row the table prints is a window on the daemon's own schedule row, not a
second contract for it.

## 4. The gates

### 4.1 The Schedules contract — `src/v2schedules.test.tsx` (329 nb, 13 tests)

- the table is a real table — a caption, scoped column headers, one row per
  schedule;
- the row carries the cadence, the **named** target and the last outcome;
- a paused schedule says so;
- the chips count the **whole** list, and the attention bucket counts the
  broken ones;
- picking a bucket **narrows** the table;
- the attention reasons are shown **in words**;
- run-now, pause and resume post what they claim to post;
- remove asks first, and posts nothing until it is confirmed;
- "pause attention" pauses the enabled ones that need attention, after a
  confirmation;
- the fire history is a table of its own.

### 4.2 The browser — `frontend/e2e/v2-schedules.spec.ts` (97 nb, 4 tests)

Against a **real daemon** (`scripts/webui-e2e.sh`): the Schedules row is a
table with a caption and six column headers; the chips carry the counts; the
Triggers row is still a row and still lands on the Schedules view; and the
**legacy console keeps its own page** (its "New schedule" button included).

The harness now seeds a schedule (`agt schedule add --system-task catalog_sync
--every 24h`) so the table has a row to render — in `scripts/webui-e2e.sh`,
in `scripts/webui-e2e.ps1`, and in the local runner.

### 4.3 The gates that already held

| Gate | Result |
|---|---|
| `npm run typecheck` | clean |
| `npm run build` | clean (the committed `kernel/webui/dist` is regenerated by it) |
| `npm run deadcode` (knip) | `{"issues":[]}` |
| `npm test` (the whole suite) | **170 files / 1,573 tests, all green** (the baseline was 169 / 1,560 — this slice adds 1 file and 13 tests) |
| `go run ./tools/docsindex` | OK — the documentation index agrees with the `docs/` tree |
| `go run ./tools/structure-md -check` | exit 0 |
| `staticcheck ./...` (2026.2.1, GOTOOLCHAIN=go1.26.4) | exit 0 |
| `ds.v2.test.ts` | green — `MIGRATED` now holds `components/v2/automate/` |
| `tokens.v2.test.ts` | green — no legacy flat colour in the V2 layer |
| `boundaries.test.ts` | green — the V2 layer reaches no feature |
| `payloadtypes.ratchet.test.ts` | green — the `@own` path moved with the file |

## 5. The proof

### 5.1 The mutation harness — 22 mutations, all caught, run three times

`.temp_files/v2_3c1_mutate.ps1` mutates the four files this slice owns and
runs the gate that is supposed to catch it. The verdicts are separated the
way this repo separates them: **BUILDERR** (the runner could not start) and
**NO-TESTS** are never catches, and a mutation that did not change the tree is
a **BAD-COMMAND**.

**22 mutations, 22 CAUGHT, every one with the expected assertion text.**

The harness ran three times. The **first** run is not valid: its 22nd mutation
had an anchor that did not exist in the file, so `Apply-Mutation` refused it
as a BAD-COMMAND and the script stopped. The anchor was corrected and the
harness was re-run; the second and the third runs agree, mutation for
mutation.

The second run also taught the harness something it now does by itself: the
tree is restored in a `finally`, because a harness that leaves a mutated file
behind has destroyed the very tree it was measuring. (It had not: the
mutation before the crash was already restored, and the four files were
verified clean afterwards.)

### 5.2 What the harness found

Nothing escaped — but the harness did find two things about **itself**, which
is what it is for:

- the 22nd mutation's anchor did not exist (`import { SchedulesV2 }` is in
  `App.tsx`, not in the surface file). A harness that had guessed the anchor
  would have reported a catch it did not earn;
- the script had no `finally` around the restore.

And one thing about the **product**, which the unit test had already caught
before the harness ever ran: the very first draft of the Runs migration
dropped the count from the chips when it moved them into the primitive. The
Runs contract test ("counts the outcomes on the filter chips") failed with
`expected 'All' to contain '2'` — the count was simply not passed to the
primitive. The primitive's contract is now that the **caller** supplies the
count, and both callers do.

### 5.3 The tree

```
git status --short
 M architecture/11-frontend-console.md
 M architecture/NEXT.md
 M docs/CONSOLE-IA.md
 M docs/CONSOLE-V2-PLAN.md
 M docs/CONSOLE.md
 M frontend/src/App.tsx
 M frontend/src/app/api/payloadtypes.ratchet.test.ts
 M frontend/src/app/help/automation.ts
 M frontend/src/components/v2/observe/runs.tsx
 M frontend/src/ds.v2.test.ts
 M frontend/src/features/schedules/components/Schedules.test.tsx
 M frontend/src/features/schedules/components/page.tsx
 RM frontend/src/features/schedules/lib/shared.ts -> frontend/src/lib/schedules.ts
 M scripts/webui-e2e.ps1
 M scripts/webui-e2e.sh
?? frontend/e2e/v2-schedules.spec.ts
?? frontend/src/components/ui/v2/filter-chips.tsx
?? frontend/src/components/v2/automate/schedules.tsx
?? frontend/src/v2schedules.test.tsx
```

(`kernel/webui/dist` is the rebuilt bundle; it is committed because
`go:embed` needs it and CI proves it is in sync.)

### 5.4 The bundle

The baseline is **the same tree at `d315cd49`** (the merge of V2-3b2), built in
a separate worktree with the same command, and measured with the same method.

| | baseline (`d315cd49`) | this slice | change |
|---|---|---|---|
| initial chunk (raw) | 202,502 B | 204,787 B | **+2,285 B (+1.13 %)** |
| initial chunk (gzip) | 63,268 B | 63,833 B | **+565 B (+0.89 %)** |
| CSS (raw) | 137,829 B | 137,862 B | +33 B |
| the legacy Schedules chunk | 45,043 B | 34,763 B | **−10,280 B** |
| the whole `dist` | 2,742,335 B | 2,755,950 B | +13,615 B |
| files in `dist` | 124 | 127 | +3 |

The legacy Schedules chunk **shrank by 10,280 B** because the derivations
moved out of it into their own chunk — that is the cost of the move, and it
is paid once, not per surface.

Three chunks are new: the V2 surface (10,678 B), the shared derivations
(10,431 B — now loaded by both surfaces), and the table primitive (1,946 B,
shared by the Runs table and the Schedules table).

The initial chunk grew by 2,285 B: the lazy import of the new surface, the
`data-view` marker, and the wiring. It is under the V2-3b2 slice's +1,710 B
in absolute terms and comparable in percentage; the surface itself is a lazy
chunk and does not sit in the initial bundle.

## 6. What did not change

- **The legacy console.** Without `?v2=1` it is byte-for-byte the console it
  was — the legacy Schedules page still serves, with its own form.
- **The nav.** The Schedules view keeps its id (`schedules`), the Triggers row
  keeps its two views, and no surface was added or renamed. The nav surface
  count does not move.
- **The daemon's contract.** No endpoint changed shape; the browser reads the
  same ones it always read.
- **The other Automate surfaces.** Workflows, Standing and Autonomy keep their
  legacy implementations until their own slices.
- **The ledger.** `ds.v2.test.ts`'s ledger entry for
  `features/schedules/components/page.tsx` **stays** — the file is still
  there and still carries its hand-rolled dialog. It is paid in V2-3c-2, with
  the deletion.

## 7. What comes next

**V2-3c-2 — the Schedules form.** The legacy 596-line `NewScheduleForm` moves
onto the V2 primitives (the Radix `Dialog`, `Select`, `Combobox` and `Field`),
the legacy `features/schedules/components/page.tsx` is deleted with it, and
the `ds.v2.test.ts` ledger entry for that file is paid in the same slice.

**Then:** V2-3c-3 Standing · V2-3c-4 Autonomy · V2-3c-5 the Workflows list ·
V2-3c-6 the Workflows canvas.
