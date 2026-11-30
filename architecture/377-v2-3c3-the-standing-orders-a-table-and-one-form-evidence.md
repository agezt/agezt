# V2-3c-3 — Automate, part three: the standing orders, a table and one form

> The third slice of the Automate section. The legacy 1,030-line Standing page
> — a stack of cards, two forms, and a hand-rolled `role="dialog"` modal around
> each — became a **V2 table** on the Radix primitives, with **one form** that
> the legacy console page opens too.
>
> Evidence for [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md) §4.2 (C8)
> and §7 (O9). Siblings: [376-v2-3c2-…](376-v2-3c2-the-schedule-form-one-form-for-both-consoles-evidence.md),
> [375-v2-3c1-…](375-v2-3c1-the-schedules-table-and-the-shared-derivations-evidence.md).

---

## 1. What was there

V2-3c-2 landed the Schedules **list** and the Schedules **form**. What it left
standing — in both senses — was the next Automate row: the **Standing orders**.

The legacy page was **1,030 nonblank lines** in one file, and it held:

| Piece | What it was |
|---|---|
| the card list | one card per wake rule, each carrying eight badges of its own: the state, the initiative mode, the assure count, the cooldown, the frequency warning, one chip per wake rule, the bound agent, and the agent's readiness |
| `NewOrderForm` | the create form: name, trigger kind, trigger value, plan, mode, agent, cooldown — plus the mailbox presets |
| `EditOrderForm` | the edit form: name, plan, mode, agent, assure, cooldown — posting a **different body to a different endpoint** |
| `StandingModal` | a hand-rolled `role="dialog"` div with its own Escape handler and overlay, around each form |
| `StandingFormBlock`, `InitiativeModePicker` | the section header and the autonomy picker — a grid of buttons with `aria-pressed` |
| the derivations | `standingResumeIssue`, `standingAttentionReasons`, `standingNeedsAttention`, `standingAttentionCount`, `standingFrequencyIssue`, `initiativeEnforcement`, `parseStandingJSON` — all local functions in the page, exported from it |

Two things were true of it:

- the modal was a hand-rolled dialog — the one entry `ds.v2.test.ts`'s ledger
  still carried for that file;
- there were **two forms for one order**, and two forms is two places for the
  rules to drift. The create posts `/api/standing/add` with a fresh order and
  one wake rule; the edit posts `/api/standing/edit` with the **full** editable
  state, where an empty value **clears** the field, and does not touch the
  triggers at all.

## 2. The decision this slice carried

### C8 — the row becomes a table, and the form is written ONCE

The obvious move — copy the page into the V2 layer — is the wrong one. Two
implementations of the same rules drift the moment one of them is fixed: the
resume refusal in one, the frequency guard in the other, and the operator gets
two different answers to "why is this order flagged?".

So this slice did what V2-3c-1 and V2-3c-2 did, with the same discipline:

- the **card list became a TABLE** — status · order · wake rule · autonomy ·
  runs as · attention · actions — with the **counts on the filter chips**, so
  "Attention 3" is visible before the operator opens the bucket;
- the **two forms became one** (`components/v2/automate/standing-form.tsx`),
  written on the V2 primitives: a Radix `Dialog`, Radix `ToggleGroup`s for the
  trigger kind and the autonomy mode, a Radix `Select` for the roster agent,
  and a `Field` for every input;
- the **legacy console page opens that same form** — one implementation, two
  surfaces.

### What the ledger says about that

`ds.v2.test.ts` carried one entry for
`features/standing/components/page.tsx: 1` — one hand-rolled dialog. The rule
the ledger states is "when a surface migrates, its entry is removed HERE — in
the same slice that migrated it", and the second tooth of the ratchet fails on a
**stale** entry.

The entry is **paid in this slice** — by the **dialog**, not by the file. The
page no longer hand-rolls a `role="dialog"`, so its count is zero and the entry
had to go; deleting the page to keep it would have deleted the legacy console's
only way to create a wake rule.

### The derivations moved up too

The derivations — the resume refusal, the attention reasons, the frequency
guard, the counts, the import normaliser, the agent's verdict — moved **up**
into `lib/standing.ts`, with the rest of the shared derivations. A feature and
a V2 surface must both reach them, and neither may import the other
(`src/boundaries.test.ts`, R2).

### What did NOT change

A migration that changes rules is a different slice. Two legacy behaviours were
kept **exactly**:

- a **managed sub-agent can still be bound** to an order. The legacy form
  allowed it, and the order then says why it cannot fire. The V2 form **warns**
  in the field — "agent child is a managed sub-agent" — and lets the operator
  decide. It does not refuse.
- the **wake rule is not editable in an edit**. The V2 form shows it, read-only,
  and says so: "remove and recreate the order to change it".

One spelling was **normalised**, and it is worth naming: the initiative mode had
three spellings for the default — absent, `""`, and `inform_only`. The form now
holds `inform` (Radix refuses an empty item value) and posts the daemon's empty
mode for it, which is what the legacy create already posted.

## 3. What this slice built

### 3.1 The table — `components/v2/automate/standing.tsx`

| Piece | What it is |
|---|---|
| `StandingV2` | the page: the counts in the description, the filter chips, the table, the row actions, the import/export, and the two dialogs |
| `StandingDetail` | the row expansion: the order's **life story** (the journal events) and its **stored fields** (the raw id, triggers, mode, agent, assure, cooldown, plan, target status/error, frequency warning) |

The card's two folds — the history and the "details" — became **one** expansion,
because a table row has one place to open.

The row actions are the legacy ones, unchanged: run now, pause/resume, edit,
remove. The resume button is **disabled** when the roster says the bound agent
cannot be woken, and its tooltip says why.

### 3.2 The form — `components/v2/automate/standing-form.tsx`

| Piece | What it is |
|---|---|
| `StandingFormDialog` | the Radix dialog: header, body, footer. The caller owns the open state, because the open state belongs to the button that opens it |
| `StandingForm` | the form itself: every field, the body it will post, and the validation that decides whether the order may be saved |
| `FieldSelect` | a Radix Select that takes the `Field`'s wiring — the `Field` contract hands its child an `id` and an `aria-describedby`, but a Radix Select's **control** is its trigger, not its root |

The two modes are one body: the mode decides which fields are editable (the
triggers are not editable in an edit), which endpoint the body goes to, and
which body shape it is.

The rules it keeps are the legacy ones, word for word where they were words:

- the same daemon bodies — `{name, triggers:[trigger], plan?, agent?,
  initiative?:{mode}, cooldown_sec?}` for a create, `{id, name, plan, agent,
  mode, assure, cooldown_sec}` for an edit;
- the same **mailbox presets** (`board.dm.<slug>` / `board.help.<slug>` with
  their preset plan text);
- the same **clamps** — a negative assure is 0, a negative cooldown is 0, and an
  empty value in an edit **clears** the field rather than leaving it alone.

One thing the form does **differently**, and it is a harness finding, not a
preference: the form opts out of the browser's native validation
(`noValidate`). The legacy form's buttons were `type="button"`, so the app
validated and the browser never did; a `<form>` with `type="submit"` changes
that, and the native validation would **block** the legacy contract that a
negative assure is clamped to 0 rather than refused. The console's forms
validate themselves and report through the `Field` contract; a native bubble
would be a second, inconsistent error channel.

### 3.3 The primitive change — `components/ui/v2/table.tsx`

The row expansion is one cell that crosses the whole table, and the table
primitive had no way to say so: a `<td>` without `colSpan` sits in the first
column's width only, and the life story would be squeezed into 96 pixels.

`TableCell` gained a `colSpan` prop. It is an **additive** change to a shared
primitive — no existing call site changes — and it comes with a gate: the
expansion cell's `colspan` is asserted to be the table's column count, and the
harness's 28th mutation removes it.

### 3.4 The legacy page

`features/standing/components/page.tsx` (1,030 → 524 nb) keeps its **card
list** — the legacy console still has its own Standing orders row, and the
strangler retires a surface in V2-4. What it lost is the forms, the modal, the
pickers and the local derivations: it opens the V2 form, and it reads the shared
derivations from `lib/standing.ts`.

## 4. The gates

### 4.1 The form's contract — `src/v2standing.test.tsx` (26 tests)

The legacy form's own tests moved with the form, rewritten against the V2
markup, and they keep the same contract:

- Create is disabled until a name and a wake rule are entered;
- a cron order is posted with its plan and its initiative mode, and the
  **default** mode is left out of the body entirely;
- an event order is posted with a **subject**, not a schedule;
- the mailbox preset builds the wake rule, the name and the plan;
- the edit prefills the mutable fields, posts the **full** editable state with
  the id, clamps a negative assure to 0, and clears the mode when it is set
  back to the default;
- the wake rule is **shown** in an edit and **not offered**;
- the refusals: a managed sub-agent is warned about, not refused.

The last two tests in the file are the ones that matter most: the **legacy
console page opens THIS form** — for an edit and for a new order. A copy would
be a second implementation of the same rules, and the two would drift.

### 4.2 The table's contract — the same file

The table's own tests: it opens the form for a new order and for a row, it
counts the orders and the buckets on the chips, it filters to the orders that
need attention, it fires an order on demand, it pauses **only** the enabled
orders that need attention, it shows the life story under its row, and the
expansion spans the whole table.

### 4.3 The browser — `frontend/e2e/v2-standing.spec.ts` (6 tests)

Against a **real daemon**: the Standing orders row is a real table with a
caption and column headers; the counts are on the chips; the form opens in a
real dialog with the trigger kind as a radio group; filling it and pressing
Create leaves an order the table then prints; and the **legacy console opens
the same form**.

The whole Playwright suite is **38/38 green** (32 before this slice, 6 new).

The harness seeds a standing order now (`agt standing add --name "e2e
standing" --cron "0 8 * * *"`), in both `scripts/webui-e2e.sh` and
`scripts/webui-e2e.ps1` — a cron wake rule needs no roster agent, so it seeds
on a bare daemon.

### 4.4 The gates that already held

| Gate | Result |
|---|---|
| `npm run typecheck` | clean |
| `npm run build` | clean (the committed `kernel/webui/dist` is regenerated by it) |
| `npm run deadcode` (knip) | `{"issues":[]}` |
| `npm test` (the whole suite) | **172 files / 1,595 tests, all green** (the baseline was 171 / 1,579 — this slice adds 1 file and 16 tests) |
| `go run ./tools/docsindex` | OK |
| `go run ./tools/structure-md -check` | exit 0 |
| `staticcheck ./...` (2026.2.1, GOTOOLCHAIN=go1.26.4) | exit 0 |
| `ds.v2.test.ts` | green — the ledger entry for the legacy Standing page is **gone** |
| `tokens.v2.test.ts` | green — no legacy flat colour in the V2 layer |
| `boundaries.test.ts` | green — the V2 layer reaches no feature |

## 5. The proof

### 5.1 The mutation harness — 29 mutations, all caught, run twice

`.temp_files/v2_3c3_mutate.ps1` mutates the five files this slice owns and runs
the gate that is supposed to catch it. The verdicts are separated the way this
repo separates them: **BUILDERR** (the runner could not start) and **NO-TESTS**
are never catches, and a mutation that did not change the tree is a
**BAD-COMMAND**.

**29 mutations, 29 CAUGHT, every one with the expected assertion text.** The
harness ran **twice** and the two runs agree, mutation for mutation.

What the mutations cover:

- the trigger kind, the autonomy mode and the roster agent stop choosing;
- the create posts to the edit endpoint; the edit forgets the order's id;
- the create drops the cooldown; the assure is not clamped;
- the default initiative mode is sent as if it were a choice; the edit clears
  the mode instead of setting it;
- the wake rule is posted as a schedule instead of a subject; the mailbox preset
  does not set the wake rule;
- the paused-agent refusal, the managed sub-agent refusal and the frequency
  guard are dropped;
- the attention count counts every order; the attention filter does not filter;
- the wake rule prints as nothing; the counts count the paused orders as active;
- the table's "New order" and the row Edit stop opening the form;
- the run-now action fires the wrong door; "Pause attention" pauses the healthy
  orders too;
- the legacy page stops opening the form — for an edit **and** for a new order;
- the legacy page hand-rolls a dialog again (the ledger entry is gone, so this
  now fails the gate);
- the V2 layer borrows a legacy primitive; the V2 surface reaches up into a
  feature; a V2 surface uses a legacy flat colour;
- the row expansion loses its **colspan**.

### 5.1.1 What the harness found about itself

Two of the mutations did not behave, and both times the harness was right and
the **test** was wrong:

- the first version of the "the counts count the paused orders as active"
  mutation **PASSED** — the gate only asserted that the header said "2 wake
  rules", and "2 wake rules · 2 active · 0 paused" satisfies that just as well
  as "2 wake rules · 1 active · 1 paused". A count that cannot tell "2 active"
  from "3 active" is not a count, so the gate now asserts the **whole** header
  line, over a roster that holds both an active and a paused order.
- the 23rd mutation pointed at the legacy page's **create** dialog while the
  assertion was about the **edit** dialog — so the mutation was caught by
  nothing, and the gate reported `UNKNOWN`. The mutation now points at the
  edit dialog, and a **second** mutation covers the create dialog.

The lesson is the one this repo keeps learning: a gate that cannot fail is not
a gate, and a gate that fails for the wrong reason is worse — it looks like it
works.

### 5.1.2 The residue scan

The harness restores the tree from a backup taken at the **start** of the run.
If a previous run left a mutated file behind, that mutated file is what the
backup captures, and every restore faithfully puts the residue back — so a
harness can measure a dirty tree forever and never say so.

`.temp_files/v2_3c3_residue_scan.ps1` is the **inverse** of the harness: for
every mutation it asks what the mutation **adds** and what it **removes**, and
there are three kinds and three rules:

- **REPLACE** (it adds one text and removes another) — residue ⇔ the added
  text is present **and** the removed text is gone;
- **REMOVE** (it only removes) — residue ⇔ the removed text is gone;
- **ADD** (it only adds) — residue ⇔ the added text is present.

The pair matters: a plain "the mutated text is present" test false-positives
(`return "";` and `if (false) {` are already in the file), and a plain "the
original text is gone" test false-negatives an additive mutation (which keeps
the original). The scan is wired into the harness as a **pre-flight** (a dirty
tree fails the run before it starts) and a **post-flight** (the tree the
harness leaves behind is *checked*, not assumed).

### 5.2 The bundle

The baseline is **the same tree at `d9424e3a`** (the merge of V2-3c-2), measured
with the same script (`.temp_files/measure_bundle.ps1`: raw bytes and gzip,
over the whole `dist`). The baseline side was extracted from the commit in a
scratch worktree and measured with the same script; the current side was built
from scratch.

| | baseline (`d9424e3a`) | this slice | change |
|---|---|---|---|
| initial chunk (raw) | 205,732 B | 206,212 B | +480 B (+0.23 %) |
| initial chunk (gzip) | 64,599 B | 64,721 B | +122 B (+0.19 %) |
| CSS (raw) | 137,627 B | 137,450 B | −177 B |
| CSS (gzip) | 21,415 B | 21,400 B | −15 B |
| the legacy Standing chunk | 26,347 B | 13,020 B | **−13,327 B (−50.6 %)** |
| the V2 Standing chunk (new) | — | 12,870 B | +12,870 B |
| the V2 standing form chunk (new) | — | 11,282 B | +11,282 B |
| the whole `dist` | 2,758,812 B | 2,769,290 B | **+10,478 B (+0.38 %)** |
| files in `dist` | 128 | 130 | +2 |

The **legacy Standing chunk halved**: the two forms and the modal left it, and
what stayed is the list. The V2 row and the V2 form are chunks of their own.

The whole bundle grew by 10,478 B (+0.38 %) for a **table** that did not exist
before — and the price of the second surface is a quarter of that: the legacy
chunk gave 13,327 B back, so the V2 pair costs 24,152 B and the whole console
paid 10,478 B for it.

### 5.3 The tree

```
git status --short
 M architecture/11-frontend-console.md
 M architecture/NEXT.md
 M docs/CONSOLE-IA.md
 M docs/CONSOLE-V2-PLAN.md
 M docs/CONSOLE.md
 M frontend/src/App.tsx
 M frontend/src/app/help/automation.ts
 M frontend/src/components/ui/v2/button.tsx
 M frontend/src/components/ui/v2/table.tsx
 M frontend/src/ds.v2.test.ts
 M frontend/src/features/standing/components/Standing.test.tsx
 M frontend/src/features/standing/components/Standing.tsx
 M frontend/src/features/standing/components/page.tsx
 M scripts/webui-e2e.ps1
 M scripts/webui-e2e.sh
?? architecture/377-v2-3c3-…-evidence.md
?? frontend/e2e/v2-standing.spec.ts
?? frontend/src/components/v2/automate/standing-form.tsx
?? frontend/src/components/v2/automate/standing.tsx
?? frontend/src/lib/standing.ts
?? frontend/src/v2standing.test.tsx
```

The tracked source diff, without the rebuilt bundle: **15 files changed, 253
insertions, 814 deletions** — the legacy page gave 506 of the deletions and the
legacy test file another 127. Six files are new.

(`kernel/webui/dist` is the rebuilt bundle; it is committed because
`go:embed` needs it and CI proves it is in sync.)

### 5.4 The sizes, measured the same way

Nonblank lines, measured the same way for every file.

| File | before | after | change |
|---|---|---|---|
| `lib/standing.ts` | — | 303 | new |
| `components/v2/automate/standing.tsx` | — | 693 | new |
| `components/v2/automate/standing-form.tsx` | — | 511 | new |
| `features/standing/components/page.tsx` | 1,030 | 524 | **−506** |
| `features/standing/components/Standing.tsx` | 17 | 37 | +20 |
| `features/standing/components/Standing.test.tsx` | 450 | 323 | −127 |
| `src/v2standing.test.tsx` | — | 433 | new |
| `e2e/v2-standing.spec.ts` | — | 121 | new |
| `components/ui/v2/table.tsx` | 138 | 148 | +10 |
| `components/ui/v2/button.tsx` | 132 | 141 | +9 |

The legacy Standing **feature** — the page, the barrel and the test file — went
from 1,497 nb to 884 nb. The list stayed; the forms left.

## 6. What did not change

- **The legacy console.** Without `?v2=1` it is the console it was — the
  legacy Standing page still serves, with its own card list. What it opens for
  create and edit is now the V2 form, which is the point.
- **The nav.** The Standing view keeps its id (`standing`), the Triggers row
  keeps its two views, and no surface was added or renamed. The nav surface
  count does not move.
- **The daemon's contract.** No endpoint changed shape; the browser posts the
  same bodies it always posted, to the same two endpoints.
- **The rules.** The refusals, the clamps, the mailbox presets and the
  read-only wake rule are the legacy ones.
- **The other Automate surfaces.** Workflows and Autonomy keep their legacy
  implementations until their own slices.

## 7. What comes next

**V2-3c-4 — Autonomy.** The legacy Autonomy view (833 lines) is the daemon's
own diary: what it did on its own, and the Pulse control that decides how much
of that happens without a prompt. It is the last surface in the section that
is a LIST rather than a canvas, and the canvas — the React Flow workflow
editor — is deliberately **last** (V2-3c-6), because it is the most
interactive surface in the section and the one most likely to need a second
attempt.
