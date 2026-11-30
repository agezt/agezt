# V2-3c-2 — Automate, part two: the schedule form, one form for both consoles

> The second slice of the Automate section. The legacy 596-line form with its
> hand-rolled `role="dialog"` modal became a **V2 form** on the Radix primitives —
> and the **legacy console page opens that same form**, so there is one
> implementation of the create/edit rules instead of two that could drift.
>
> Evidence for [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md) §4.2 (C7)
> and §7 (O9). Siblings: [375-v2-3c1-…](375-v2-3c1-the-schedules-table-and-the-shared-derivations-evidence.md),
> [374-v2-3b2-…](374-v2-3b2-the-runs-table-and-the-run-s-own-address-evidence.md).

---

## 1. What was there

V2-3c-1 landed the Schedules **list** as a table. What it could not do was
**create** or **edit** a schedule: the create/edit form was a field on the old
surface, and it was the old surface's own.

The form, measured the same way everywhere in this repo (nonblank lines):

| Piece | nb | What it was |
|---|---|---|
| `NewScheduleForm` (in `features/schedules/components/page.tsx`) | 596 | the whole form: 14 `initial*` props, 19 state variables, 5 effects |
| `ScheduleModal` | 30 | a hand-rolled `role="dialog"` div with its own Escape handler and overlay |
| `ScheduleChoicePicker` | 44 | a group of buttons with its own `aria-pressed` bookkeeping |
| `ScheduleUnitPicker` | 28 | the same trick for minutes vs hours |
| the "when" strip | 20 | five buttons, no radio semantics |

The form's **rules** were spread across the file: the intent hint, the payload
contract, the cadence phrase, the five time conversions, the agent-state
labels. Each was a local function in `features/schedules/components/page.tsx`.

Two things were true of it, and both are facts about the **legacy** page:

- the modal was a hand-rolled dialog — the one entry `ds.v2.test.ts`'s ledger
  still carried for that file;
- the form was **only** in the legacy page. The V2 table had no way to create a
  schedule at all, and the only way to write the V2 form was to write it
  **twice**.

## 2. The decision this slice carried

### C7 — the form is written ONCE, and the legacy console opens it too

The obvious move — copy the form into the V2 layer — is the wrong one. Two
implementations of the same rules drift the moment one of them is fixed: the
payload contract in one, the refusals in the other, and the operator gets two
different answers to "what will this schedule do?".

So the form **moved** to `components/v2/automate/schedule-form.tsx`, written on
the V2 primitives:

- the modal is a **Radix Dialog** (focus trap, Escape, scroll lock, focus
  restore) instead of a div with `role="dialog"`;
- the pickers are a **Radix Select** — a real listbox with typeahead, and
  `disabled` on the items, which is how a managed sub-agent stops being
  choosable;
- the target and the cadence are a **Radix ToggleGroup** — a real radio group,
  not a grid of styled buttons;
- every input is a **`Field`**: the label is the control's label, the
  description and the error are wired with `aria-describedby`, and an invalid
  field carries `aria-invalid`.

And the **legacy page opens that same form**. The legacy page is not deleted:
it is a *surface*, and the legacy console still has its own Schedules row. The
strangler retires a surface when every surface that uses it has migrated
(V2-4).

### What the ledger says about that

`ds.v2.test.ts` carried one entry for
`features/schedules/components/page.tsx: 1` — one hand-rolled dialog. The rule
the ledger states is "when a surface migrates, its entry is removed HERE — in
the same slice that migrated it", and the second tooth of the ratchet fails on a
**stale** entry.

The entry is **paid in this slice** — but by the **dialog**, not by the file.
The page no longer hand-rolls a `role="dialog"`, so its count is zero and the
entry has to go; keeping it would make the ledger a lie about the code, and
deleting the page to keep it would have deleted the legacy console's only way
to create a schedule.

### The derivations moved up too

The form's rules — the intent hint, the payload contract, the cadence phrase,
the five time conversions, the agent-state labels — moved **up** into
`lib/schedules.ts`, with the rest of the shared derivations. A feature and a
V2 surface must both reach them, and neither may import the other
(`src/boundaries.test.ts`, R2).

## 3. What this slice built

### 3.1 The form — `components/v2/automate/schedule-form.tsx` (866 nb)

| Piece | What it is |
|---|---|
| `ScheduleFormDialog` | the Radix dialog: header, body, footer. The caller owns the open state, because the open state belongs to the button that opens it |
| `ScheduleForm` | the form itself: every field, the cadence it will post, and the validation that decides whether the schedule may be saved |
| `FieldSelect` | a Radix Select that takes the `Field`'s wiring — the `Field` contract hands its child an `id` and an `aria-describedby`, but a Radix Select's **control** is its trigger, not its root |

The rules it keeps are the legacy ones, word for word where they were words:

- the same daemon arguments — `interval_sec`, `cooldown_sec`, `at_minutes` +
  `days`, `window_start`/`window_end`/`interval_sec`/`days`, `once_at_unix`;
- the same refusals, **before** the post: a managed sub-agent, a retired or
  paused one, a tool the agent's policy denies, a payload that does not parse;
- the same "an edit does not rewrite the cadence unless the timing controls
  were touched" rule — renaming a job never reschedules it;
- the same system-task preset buttons, and the same "the daemon's recommended
  cadence is adopted until you touch the timing" behaviour.

### 3.2 The two surfaces that open it

- the **V2 table** (`components/v2/automate/schedules.tsx`, 642 → 744 nb) grew
  a **New schedule** action in its header and an **Edit** action on every row,
  and it renders the dialog twice — once for a new schedule, once for the row
  being edited;
- the **legacy page** (`features/schedules/components/page.tsx`, 1,462 → 687 nb)
  renders the same dialog instead of its own modal, and its own list is
  untouched.

The legacy page's line count is the number that moved the most, and it moved
**down**: 775 lines left it with the form. What stayed is the list.

### 3.3 What was deleted

`features/schedules/components/types.ts` (6 nb) — a file that held one type,
`ScheduleTarget`. The type moved to `lib/schedules.ts` with the other shared
vocabulary, and the barrel re-exports it from there. The barrel
(`features/schedules/components/Schedules.tsx`) keeps its public surface: the
`Schedules` view and the four helpers the legacy tests read.

### 3.4 The primitive fix — `components/ui/v2/dialog.tsx`

The form is the first V2 surface to open a **modal** Radix dialog on top of
the legacy console, and the browser e2e found a defect in the primitive
underneath it: the **panel** carried no z-index while the **overlay** is
`fixed inset-0 z-50`, so the overlay painted on top and swallowed every click
inside the panel. One class fixes it (`z-50` on the panel, the arrangement
Radix itself uses), and it fixes the Combobox too.

The fix is in the **shared primitive**, not in this slice's surface, so it is
called out rather than buried: it changes the Talk and Observe surfaces as
well — they get a clickable modal dialog, which is what they always meant to
have. §5.3 has the whole story, and `ds.v2.test.ts` now holds the rule.

## 4. The gates

### 4.1 The form's contract — `src/v2scheduleform.test.tsx` (635 nb, 31 tests)

The legacy form's own tests moved with the form, rewritten against the V2
markup, and they keep the same contract:

- Create is disabled until an agent task is entered;
- the interval, the cycle, the daily minute, the window bounds and the
  one-shot second are posted as the daemon expects;
- the selected roster agent is posted as structured metadata;
- **managed sub-agents are in the list but not choosable** (`aria-disabled`);
- a system task needs no instructions, and its **recommended** cadence is
  adopted until the timing is edited;
- the daemon's cron presets apply as typed system-task schedules;
- a workflow, a tool and their payloads are posted as structured JSON;
- the run-as-agent binding, the agent's tool policy and the payload JSON are
  all **refused before the post**, in words;
- the invalid payload contract shows while typing and clears when it parses;
- an edit posts to `/api/schedule/edit` **with the id**, and does **not**
  rewrite the cadence it was not asked about;
- the form is a **real dialog** with the target as a **real radio group**.

The last test in the file is the one that matters most: the **legacy console
page** opens **this** form when the operator edits a schedule — a copy would be
a second implementation of the same rules, and the two would drift.

### 4.2 The table's contract — `src/v2schedules.test.tsx` (329 → 379 nb, 16 tests)

Three tests were added: the table's **New schedule** opens the form in a
dialog, the table's row **Edit** opens the **same** form prefilled with that
schedule, and saving it posts the edit **with the schedule's id**.

### 4.3 The browser — `frontend/e2e/v2-schedules.spec.ts` (97 → 140 nb, 7 tests)

Against a **real daemon**: the form opens in a real dialog with the target as a
radio group; filling it and pressing Create leaves a schedule the table then
prints; and the **legacy console opens the same form**.

The whole Playwright suite is **32/32 green** (29 before this slice, 3 new),
re-run against the final tree — after the residue repair of §5.1.1.

The legacy smoke spec (`webui.spec.ts`) was updated with it — the legacy modal's
`Close schedule modal` button and its `aria-pressed` choice buttons are gone,
and the spec now asserts the Radix close button and the radio group's
`aria-checked`.

**The first e2e run failed**, and it failed on a defect that had nothing to do
with the form: the V2 dialog's panel sat **under its own overlay**, and the
overlay swallowed every click inside it. §5.3 has the whole story.

### 4.4 The gates that already held

| Gate | Result |
|---|---|
| `npm run typecheck` | clean |
| `npm run build` | clean (the committed `kernel/webui/dist` is regenerated by it) |
| `npm run deadcode` (knip) | `{"issues":[]}` |
| `npm test` (the whole suite) | **171 files / 1,579 tests, all green** (the baseline was 170 / 1,573 — this slice adds 1 file, moves 29 tests into it and adds 6) |
| `go run ./tools/docsindex` | OK — the documentation index agrees with the `docs/` tree |
| `go run ./tools/structure-md -check` | exit 0 |
| `staticcheck ./...` (2026.2.1, GOTOOLCHAIN=go1.26.4) | exit 0 |
| `ds.v2.test.ts` | green — the ledger entry for the legacy Schedules page is **gone**, and the file no longer hand-rolls a dialog |
| `tokens.v2.test.ts` | green — no legacy flat colour in the V2 layer |
| `boundaries.test.ts` | green — the V2 layer reaches no feature |

## 5. The proof

### 5.1 The mutation harness — 24 mutations, all caught, run twice

`.temp_files/v2_3c2_mutate.ps1` mutates the five files this slice owns and runs
the gate that is supposed to catch it. The verdicts are separated the way this
repo separates them: **BUILDERR** (the runner could not start) and **NO-TESTS**
are never catches, and a mutation that did not change the tree is a
**BAD-COMMAND**.

**24 mutations, 24 CAUGHT, every one with the expected assertion text.** The
harness ran **twice** and the two runs agree, mutation for mutation.

The harness found three things about **itself**, which is what it is for:

- the first run's 17th mutation closed the **create** dialog of the legacy
  page, and the gate (the legacy test file) **passed** — because the legacy
  test that clicks *Edit* exercises the **edit** dialog. The mutation was
  pointed at the wrong dialog; it now closes the edit dialog, which is what
  the assertion is about. A harness that had guessed would have reported a
  catch it did not earn;
- the fifth mutation swapped the create endpoint for the edit endpoint, and it
  **was** caught — but by a **different assertion** than the harness predicted:
  the create still posts (to the wrong endpoint), so the assertion that fires
  is the *edit* one. The expected text was corrected to the assertion that
  actually carries the contract;
- the 24th mutation — the one that removes the dialog panel's z-index — **was
  not caught** by the gate that was written for it, and it took **two** tries
  to make that gate real. The first version read the z-index out of a
  1,500-character window and found another component's `z-`; the second read
  only the panel's own block and found the `z-50` **in the comment that
  explains the rule**. The gate now reads only the class **strings** of the
  component's own block — prose is prose — and the mutation is caught. A gate
  that cannot fail is not a gate, and a gate that fails for the wrong reason
  is worse: it looks like it works.

The tree is restored in a `finally`, because a harness that leaves a mutated
file behind has destroyed the very tree it was measuring — and the four files
were verified clean afterwards.

And one more lesson, paid the hard way: the `finally` restores the tree when
the script **throws**. It does not restore it when the script is **killed** —
and a harness that is killed mid-run leaves the tree exactly as mutated as it
was at that moment. One run was cancelled to save time here, and the next run
found the residue: its own 14th mutation reported a BAD-COMMAND because the
file it wanted to mutate was already mutated. The residue was found, repaired
and the whole set re-run from a clean tree. **A harness that is killed must be
treated as a harness that broke the tree.**

#### 5.1.1 The restore was restoring the residue

The repair was not enough, and the next two runs said so — the harness kept
reporting BAD-COMMAND on a mutation whose file was *already* in the mutated
shape. The cause is a second-order effect of the restore itself:

> the backup is taken **at the start of the run**, and the restore copies the
> backup back. If the tree was already dirty when the run started, the backup
> **captures the dirt**, and every restore faithfully puts it back.

So the harness was not failing to clean the tree — it was *re-applying* the
dirt, once per mutation, and then reporting the mutation as ineffective. A
harness that restores faithfully can still measure a dirty tree forever.

The fix is a **residue scan**: the inverse of the harness. For every mutation
it asks whether the **mutated** form is present in the current file, and
answers with counts rather than a presence test, because several replacements
are substrings of the text they replace — `setMode("interval")` is legitimate
code in `applySystemTaskPreset`, and `"Create schedule"` is inside the
`editing ? "Save changes" : "Create schedule"` ternary. The rule is therefore:

- for an **additive** mutation, residue ⇔ the mutated form occurs **more
  often** than the original form;
- for a **removal** mutation, residue ⇔ the original form is **gone**.

The scan found exactly one real residue — the payload contract in
`lib/schedules.ts` — and three false positives that the count rule removes.
It is now wired into the harness as a **pre-flight** (a dirty tree fails the
run before it starts, instead of producing a meaningless one) and a
**post-flight** (the tree the harness leaves behind is *checked*, not assumed).

Both clean runs agree mutation for mutation: **24 CAUGHT, 24 CAUGHT**, every
one with the expected assertion text, pre-flight clean and post-flight clean.

### 5.2 What the mutations cover

- the **target** radio group stops choosing; the **cadence** mode stops
  changing; the **unit** toggle stops changing; the interval is computed in
  the wrong unit;
- the create posts to the edit endpoint; the edit forgets the schedule's id;
- an edit rewrites the cadence it was not asked about; the edit form is no
  longer an edit (the button says "Create schedule");
- the managed sub-agents become choosable; the agent refusal is dropped; the
  tool-policy refusal is dropped; the payload is posted unparsed;
- the intent field stops saying what it means; the payload contract stops
  saying the JSON does not parse; the cadence phrase stops being a phrase; the
  recommended cadence is not adopted;
- the legacy page stops opening the form; the V2 table stops opening the form;
  the row Edit stops opening the form;
- the legacy page hand-rolls a dialog **again** (the ledger entry is gone, so
  this now fails the gate);
- the V2 layer borrows a legacy primitive; the V2 surface reaches up into a
  feature; a V2 surface uses a legacy flat colour;
- the **dialog panel sits under its own overlay** — the defect §5.3 is about.

### 5.3 The defect the browser e2e found

The first e2e run failed, and it failed for a reason that had nothing to do
with the form: **the V2 dialog's panel was under its own overlay.**

`components/ui/v2/dialog.tsx` gives the **overlay** `fixed inset-0 z-50` and the
**panel** no z-index at all. The overlay therefore painted on top of the panel
and swallowed every click inside it — the panel was a picture the operator could
look at and not touch. The form's first click (a cron preset) never landed.

jsdom cannot see this: it has no layout and no hit testing, so every unit test
passed and every unit test would keep passing. Only a real browser draws the
stack. The fix is one class — the panel joins the overlay's layer (`z-50`), the
same arrangement Radix uses — and it is in the **shared primitive**, so the
Combobox (which opens in a dialog too) is fixed by the same change.

Because the defect was found by the e2e and cannot be seen by jsdom, it also
got a **gate**: `ds.v2.test.ts` now holds the rule that a modal panel must not
sit under its own overlay, read from the source, and the harness's 24th
mutation removes the z-index to prove the rule bites.

This is a change **outside** this slice's own surface — it is in the primitive
layer, and it changes the Talk and Observe surfaces too (they get a clickable
dialog, which is what they always meant to have). It is called out here
because a slice that quietly fixes a shared primitive is a slice nobody can
review.

### 5.4 The bundle

The baseline is **the same tree at `2f37adc7`** (the merge of V2-3c-1), measured
with the same script (`.temp_files/measure_bundle.ps1`: raw bytes and gzip, over
the whole `dist`).

Both sides were re-measured on the **final, clean** tree — the current side
after a fresh `npm run build`, the baseline side by extracting
`kernel/webui/dist` from the commit in a scratch worktree and measuring it
with the same script. The baseline reproduces the numbers below exactly.

| | baseline (`2f37adc7`) | this slice | change |
|---|---|---|---|
| initial chunk (raw) | 204,787 B | 205,732 B | **+945 B (+0.46 %)** |
| initial chunk (gzip) | 64,370 B | 64,599 B | **+229 B (+0.36 %)** |
| CSS (raw) | 137,862 B | 137,627 B | −235 B |
| CSS (gzip) | 21,477 B | 21,415 B | −62 B |
| the legacy Schedules chunk | 34,763 B | 16,448 B | **−18,315 B (−52.7 %)** |
| the V2 Schedules chunk | 10,431 B | 12,139 B | +1,708 B |
| the shared derivations chunk | 10,678 B | — | merged into the form chunk |
| the V2 form chunk (new) | — | 29,107 B | +29,107 B |
| the whole `dist` | 2,755,950 B | 2,758,812 B | **+2,862 B (+0.10 %)** |
| files in `dist` | 127 | 128 | +1 |

The baseline had **two** lower-case `schedules-*.js` chunks — the V2 table
(10,431 B) and the shared derivations (10,678 B) — and this slice has **one**
(the V2 table, 12,139 B) plus the new form chunk. The build is deterministic:
the current side was rebuilt from scratch and produced the same asset hashes
and the same byte counts.

The legacy Schedules chunk **halved**: the form left it, and what stayed is the
list. The form is now a chunk of its own, **29,107 B**, and it carries the
shared derivations with it — because both surfaces import `lib/schedules.ts`
through the form, the derivations no longer need a chunk to themselves. The
whole bundle grew by 2,862 B (+0.10 %) for a form that two surfaces now share,
where the legacy form cost the legacy chunk 18,315 B on its own.

The initial chunk grew by 945 B: the lazy import of the form and the wiring.
The CSS **shrank** by 235 B — the legacy form's own classes left with it.

### 5.5 The tree

```
git status --short
 M architecture/11-frontend-console.md
 M architecture/375-v2-3c1-…-evidence.md
 M architecture/NEXT.md
 M docs/CONSOLE-IA.md
 M docs/CONSOLE-V2-PLAN.md
 M docs/CONSOLE.md
 M frontend/e2e/v2-schedules.spec.ts
 M frontend/e2e/webui.spec.ts
 M frontend/src/app/help/automation.ts
 M frontend/src/components/ui/v2/dialog.tsx
 M frontend/src/components/v2/automate/schedules.tsx
 M frontend/src/ds.v2.test.ts
 M frontend/src/features/schedules/components/Schedules.test.tsx
 M frontend/src/features/schedules/components/Schedules.tsx
 M frontend/src/features/schedules/components/page.tsx
 D frontend/src/features/schedules/components/types.ts
 M frontend/src/lib/schedules.ts
 M frontend/src/v2schedules.test.tsx
?? architecture/376-v2-3c2-…-evidence.md
?? frontend/src/components/v2/automate/schedule-form.tsx
?? frontend/src/v2scheduleform.test.tsx
```

The source diff, without the rebuilt bundle: **580 insertions, 1,450 deletions**
across 17 files — the legacy page gave 949 of the deletions, and the legacy
test file another 525.

(`kernel/webui/dist` is the rebuilt bundle; it is committed because
`go:embed` needs it and CI proves it is in sync.)

### 5.6 The sizes, measured the same way

| File | before | after | change |
|---|---|---|---|
| `components/v2/automate/schedule-form.tsx` | — | 866 | new |
| `components/v2/automate/schedules.tsx` | 642 | 744 | +102 |
| `lib/schedules.ts` | 535 | 673 | +138 |
| `features/schedules/components/page.tsx` | 1,462 | 687 | **−775** |
| `features/schedules/components/Schedules.tsx` | 16 | 19 | +3 |
| `features/schedules/components/types.ts` | 6 | — | **deleted** |
| `features/schedules/components/Schedules.test.tsx` | 1,141 | 656 | −485 |
| `src/v2schedules.test.tsx` | 329 | 379 | +50 |
| `src/v2scheduleform.test.tsx` | — | 635 | new |
| `e2e/v2-schedules.spec.ts` | 97 | 140 | +43 |

The legacy Schedules **feature** — the page, the barrel and the types file —
went from 1,484 nb to 706 nb. The list stayed; the form left.

## 6. What did not change

- **The legacy console.** Without `?v2=1` it is the console it was — the
  legacy Schedules page still serves, with its own list. What it opens for
  create and edit is now the V2 form, which is the point.
- **The nav.** The Schedules view keeps its id (`schedules`), the Triggers row
  keeps its two views, and no surface was added or renamed. The nav surface
  count does not move.
- **The daemon's contract.** No endpoint changed shape; the browser posts the
  same bodies it always posted, to the same two endpoints.
- **The other Automate surfaces.** Workflows, Standing and Autonomy keep their
  legacy implementations until their own slices.

## 7. What comes next

**V2-3c-3 — Standing.** The legacy Standing page (1,030 nb) becomes a V2
surface: its orders are a list of recurring wake rules with a cadence, a
subject and a state, and its create/edit form is the next one to move onto the
V2 primitives — the same way, written once and shared.

**Then:** V2-3c-4 Autonomy · V2-3c-5 the Workflows list · V2-3c-6 the
Workflows canvas.
